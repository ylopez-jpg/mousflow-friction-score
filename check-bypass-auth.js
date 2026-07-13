import { chromium } from 'playwright';
import { readFileSync, writeFileSync, existsSync } from 'fs';

const CDP_URL = 'http://127.0.0.1:9222';
const COOKIES_FILE = 'mouseflow_cookies.json';

async function main() {
  console.log('=== CHECK BYPASS AUTH ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  
  // Cerrar todas las páginas abiertas para limpiar el estado visual
  const pages = context.pages();
  console.log(`Cerrando ${pages.length} pestañas abiertas...`);
  for (const p of pages) {
    await p.close().catch(() => {});
  }

  // Crear una nueva página limpia
  const page = await context.newPage();

  // Intentar cargar cookies si existen
  if (existsSync(COOKIES_FILE)) {
    const cookies = JSON.parse(readFileSync(COOKIES_FILE, 'utf8'));
    console.log(`Cargando ${cookies.length} cookies...`);
    await context.addCookies(cookies);
  } else {
    console.log('No se encontraron cookies persistidas.');
  }

  console.log('Navegando directamente a grabaciones...');
  await page.goto('https://us.mouseflow.com/websites/24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19/recordings/', {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });

  await page.waitForTimeout(6000);
  console.log('URL actual:', page.url());

  const screenshot = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/check_bypass_result.png', screenshot);
  console.log('Captura guardada en capturas/check_bypass_result.png');

  await browser.close();
}

main().catch(console.error);
