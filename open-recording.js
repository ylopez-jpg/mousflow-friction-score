import { chromium } from 'playwright';
import dotenv from 'dotenv';
import { readFileSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';

dotenv.config();

const MOUSEFLOW_EMAIL = process.env.MOUSEFLOW_EMAIL;
const MOUSEFLOW_PASSWORD = process.env.MOUSEFLOW_PASSWORD;

// Path a Chrome real en Windows
const CHROME_PATHS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  join(homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'Application', 'chrome.exe'),
];

function findChrome() {
  for (const p of CHROME_PATHS) {
    try {
      readFileSync(p);
      return p;
    } catch { /* no existe */ }
  }
  return null;
}

// Obtener la sesión con mayor friction score
function getTopSession() {
  const data = JSON.parse(readFileSync('mouseflow_sessions_raw.json', 'utf8'));
  const sessions = data.sessions || [];
  const sorted = sessions.sort((a, b) => (b.frictionScore || b.friction || 0) - (a.frictionScore || a.friction || 0));
  return sorted[0];
}

async function main() {
  const session = getTopSession();
  if (!session) {
    console.error('No se encontró ninguna sesión');
    process.exit(1);
  }

  const playbackUrl = session.recordingUrl || session.playbackUrl;
  console.log('Abriendo sesión con friction score más alto...');
  console.log('Session ID:', session.sessionId || session.id);
  console.log('Friction Score:', session.frictionScore ?? session.friction ?? 0);
  console.log('Tags:', JSON.stringify(session.tags));
  console.log('Playback URL:', playbackUrl);
  console.log('');

  const chromePath = findChrome();
  if (!chromePath) {
    console.log('Chrome no encontrado en paths estándar. Usando Chromium de Playwright...');
  } else {
    console.log('Usando Chrome real:', chromePath);
  }

  const launchOptions = {
    headless: false,
    args: ['--start-maximized', '--disable-blink-features=AutomationControlled'],
    ...(chromePath ? { executablePath: chromePath } : {}),
  };

  const browser = await chromium.launch(launchOptions);

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    locale: 'es-MX',
    timezoneId: 'America/Mexico_City',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36',
  });

  const page = await context.newPage();

  // Ocultar automation flags
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
    window.chrome = { runtime: {} };
  });

  // Navegar a Mouseflow
  console.log('Navegando a Mouseflow...');
  await page.goto('https://app.mouseflow.com', { waitUntil: 'networkidle', timeout: 30000 });

  // Esperar un poco para que cargue el formulario
  await page.waitForTimeout(3000);

  // Verificar si ya está logueado (redireccionó al dashboard)
  const url = page.url();
  if (url.includes('/dashboard') || url.includes('/websites')) {
    console.log('Ya estás logueado en Mouseflow. Redirigiendo a la grabación...');
    await page.goto(playbackUrl, { waitUntil: 'networkidle' });
  } else {
    console.log('Página de login detectada. Intentando login automático...');
    try {
      // Intentar encontrar campos de login
      const emailInput = await page.$('input[type="email"], input[name="email"], #email, [placeholder*="mail" i]');
      const passwordInput = await page.$('input[type="password"], input[name="password"], #password');
      const submitBtn = await page.$('button[type="submit"], input[type="submit"], button:has-text("Log")');

      if (emailInput && passwordInput) {
        console.log('Campos de login encontrados. Llenando credenciales...');
        await emailInput.fill(MOUSEFLOW_EMAIL);
        await passwordInput.fill(MOUSEFLOW_PASSWORD);
        await submitBtn?.click();
        await page.waitForTimeout(5000);

        // Verificar login exitoso
        const afterUrl = page.url();
        if (afterUrl.includes('/dashboard') || afterUrl.includes('/websites')) {
          console.log('Login exitoso. Redirigiendo a la grabación...');
          await page.goto(playbackUrl, { waitUntil: 'networkidle' });
        } else {
          console.log('No se detectó redirección post-login. Por favor loguea manualmente.');
          console.log('URL actual:', afterUrl);
        }
      } else {
        console.log('No se encontraron campos de login automáticos. Por favor loguea manualmente.');
        console.log('Email:', MOUSEFLOW_EMAIL);
      }
    } catch (err) {
      console.log('Error intentando login automático:', err.message);
      console.log('Por favor loguea manualmente.');
    }
  }

  console.log('\nNavegador abierto. Cuando termines de revisar la grabación, cierra el navegador.');
  console.log('Presiona Ctrl+C aquí para cerrar este script.');

  // Mantener proceso vivo
  await new Promise(() => {});
}

main().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
