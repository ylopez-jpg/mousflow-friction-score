import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const COOKIES_FILE = 'mouseflow_cookies.json';
const MOUSEFLOW_URL = 'https://us.mouseflow.com/sign-in?redirect=%2Fwebsites';

async function main() {
  console.log('============================================================');
  console.log('Gestor de Sesión Mouseflow - Guardar Cookies (Branded Chrome)');
  console.log('============================================================\n');
  console.log('Iniciando Google Chrome oficial en tu pantalla...');

  const browser = await chromium.launch({
    headless: false,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--start-maximized']
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }
  });

  const page = await context.newPage();

  console.log(`Navegando a ${MOUSEFLOW_URL}...`);
  await page.goto(MOUSEFLOW_URL, { waitUntil: 'networkidle' });

  console.log('\n[INSTRUCCIONES]:');
  console.log('1. Inicia sesión manualmente en la ventana de Chrome que se abrió.');
  console.log('2. Cuando veas el dashboard de Mouseflow, presiona ENTER aquí en la terminal.');

  // Esperar a que el usuario presione Enter en la terminal
  await new Promise((resolve) => {
    process.stdin.once('data', () => {
      resolve();
    });
  });

  console.log('\n[Guardando Session] Obteniendo cookies de sesión...');
  const cookies = await context.cookies();
  
  if (cookies.length > 0) {
    writeFileSync(COOKIES_FILE, JSON.stringify(cookies, null, 2));
    console.log(`¡Éxito! Cookies guardadas en: ${COOKIES_FILE}`);
  } else {
    console.error('Error: No se detectaron cookies de sesión.');
  }

  await browser.close();
  process.exit(0);
}

main().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
