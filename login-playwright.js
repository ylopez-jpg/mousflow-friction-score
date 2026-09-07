import { chromium } from 'playwright';
import { writeFileSync, existsSync, readFileSync } from 'fs';
import dotenv from 'dotenv';
import readline from 'readline';

dotenv.config();

const COOKIES_FILE = 'mouseflow_cookies.json';
const EMAIL = process.env.MOUSEFLOW_EMAIL || '';

async function main() {
  console.log('============================================================');
  console.log('Asistente de Inicio de Sesión Interactivo de Mouseflow');
  console.log('============================================================\n');
  console.log('Se abrirá una ventana de Chrome sin marcas de automatización.');
  console.log('Inicia sesión normalmente en la ventana del navegador.');
  console.log('El script detectará automáticamente cuando hayas entrado y guardará tu sesión.\n');

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: false,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-sandbox',
      '--start-maximized'
    ],
    ignoreDefaultArgs: ['--enable-automation']
  });

  const context = await browser.newContext({
    viewport: null
  });

  // Intentar cargar cookies previas si existen
  if (existsSync(COOKIES_FILE)) {
    try {
      const cookies = JSON.parse(readFileSync(COOKIES_FILE, 'utf8'));
      await context.addCookies(cookies);
      console.log('[Auth] Se cargaron cookies previas para intentar restaurar sesión...');
    } catch (err) {
      console.log('[Auth] No se pudieron cargar cookies previas:', err.message);
    }
  }

  const page = await context.newPage();
  console.log('Navegando a Mouseflow...');
  await page.goto('https://us.mouseflow.com/sign-in?redirect=%2Fwebsites', {
    waitUntil: 'domcontentloaded',
    timeout: 60000
  });

  // Pre-llenar correo si está disponible y en campo de login
  try {
    const emailField = page.locator('#email, input[type="email"]');
    if (EMAIL && await emailField.isVisible({ timeout: 4000 }).catch(() => false)) {
      await emailField.fill(EMAIL);
      console.log(`[Auth] Correo ${EMAIL} colocado automáticamente.`);
    }
  } catch (e) {
    // Ignorar si no está visible de inmediato
  }

  console.log('\n--> INSTRUCCIONES:');
  console.log('1. Completa tu inicio de sesión en la ventana del navegador.');
  console.log('2. Al detectar que entraste exitosamente, el script guardará las cookies y finalizará solo.');
  console.log('------------------------------------------------------------');

  let finished = false;

  const saveAndExit = async (source) => {
    if (finished) return;
    finished = true;
    try {
      const cookies = await context.cookies();
      writeFileSync(COOKIES_FILE, JSON.stringify(cookies, null, 2));
      console.log(`\n[OK] ¡Sesión guardada con éxito (${source}) en '${COOKIES_FILE}'!`);
      console.log(`Total de cookies guardadas: ${cookies.length}`);
    } catch (err) {
      console.error('\n[ERROR] No se pudieron guardar las cookies:', err.message);
    } finally {
      try { await browser.close(); } catch (e) {}
      process.exit(0);
    }
  };

  // Monitor continuo de URL y estado de autenticación
  const monitorInterval = setInterval(async () => {
    try {
      const currentUrl = page.url();
      const cookies = await context.cookies();
      const hasAuthCookie = cookies.some(c => c.name.includes('mf_') || c.name.includes('session') || c.name.includes('auth') || c.name.includes('token'));

      const isInside = !currentUrl.includes('/sign-in') && 
                       !currentUrl.includes('/login') && 
                       (currentUrl.includes('/websites') || currentUrl.includes('/recordings') || currentUrl.includes('/dashboard') || currentUrl.includes('mouseflow.com/projects'));

      if (isInside && hasAuthCookie) {
        clearInterval(monitorInterval);
        console.log(`\n[Auth] ¡Detectada entrada exitosa a: ${currentUrl}!`);
        await page.waitForTimeout(2000); // Esperar 2s para asegurar cookies completas
        await saveAndExit('Detección automática');
      }
    } catch (err) {
      // Si la ventana fue cerrada por el usuario
      if (err.message.includes('closed') || err.message.includes('Target page, context or browser has been closed')) {
        clearInterval(monitorInterval);
        await saveAndExit('Ventana cerrada por el usuario');
      }
    }
  }, 1500);

  // También permitir que el usuario presione ENTER en consola si lo desea
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.question('O presiona [ENTER] aquí en cualquier momento para forzar el guardado de cookies...\n', async () => {
    clearInterval(monitorInterval);
    rl.close();
    await saveAndExit('Forzado por usuario');
  });
}

main().catch(err => {
  console.error('Error fatal:', err.message);
  process.exit(1);
});
