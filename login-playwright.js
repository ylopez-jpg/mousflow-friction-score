import { chromium } from 'playwright';
import { writeFileSync, existsSync, readFileSync } from 'fs';
import dotenv from 'dotenv';
import readline from 'readline';

dotenv.config();

const COOKIES_FILE = 'mouseflow_cookies.json';
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID;

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

async function main() {
  console.log('============================================================');
  console.log('Asistente de Inicio de Sesión Interactivo de Mouseflow');
  console.log('============================================================\n');
  console.log('Este script abrirá una ventana de Chrome controlada por Playwright.');
  console.log('Inicia sesión en Mouseflow manualmente en esa ventana para que podamos guardar');
  console.log('tus cookies de sesión y automatizar las capturas de pantalla futuras.\n');

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }
  });

  // Intentar cargar cookies previas si existen
  if (existsSync(COOKIES_FILE)) {
    try {
      const cookies = JSON.parse(readFileSync(COOKIES_FILE, 'utf8'));
      await context.addCookies(cookies);
      console.log('[Auth] Se cargaron cookies previas.');
    } catch (err) {
      console.log('[Auth] No se pudieron cargar cookies previas:', err.message);
    }
  }

  const page = await context.newPage();
  console.log('Navegando a Mouseflow...');
  await page.goto('https://us.mouseflow.com/login');

  console.log('\n--> INSTRUCCIONES:');
  console.log('1. Inicia sesión en Mouseflow en la ventana del navegador que se acaba de abrir.');
  console.log('2. Asegúrate de estar dentro del panel de grabaciones de Mouseflow.');
  console.log('3. Regresa a esta consola y presiona ENTER para guardar tu sesión.');
  console.log('------------------------------------------------------------');

  rl.question('Presiona [ENTER] una vez que hayas iniciado sesión para guardar las cookies...', async () => {
    try {
      const cookies = await context.cookies();
      writeFileSync(COOKIES_FILE, JSON.stringify(cookies, null, 2));
      console.log(`\n[OK] ¡Sesión guardada con éxito en '${COOKIES_FILE}'!`);
      console.log('Ya puedes cerrar la ventana del navegador.');
    } catch (err) {
      console.error('\n[ERROR] No se pudieron guardar las cookies:', err.message);
    } finally {
      await browser.close();
      rl.close();
      process.exit(0);
    }
  });
}

main().catch(err => {
  console.error('Error fatal:', err.message);
  process.exit(1);
});
