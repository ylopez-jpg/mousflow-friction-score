import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://127.0.0.1:9222';
const EMAIL = 'ylopez@tiprotec.com';
const PASSWORD = 'Yasaloac123*';
const COOKIES_FILE = 'mouseflow_cookies.json';

async function main() {
  console.log('=== STEPS LOGIN MOUSEFLOW (SECURE REDIRECT) ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  
  // Cerrar todas las páginas abiertas para limpiar el estado
  const pages = context.pages();
  console.log(`Cerrando ${pages.length} pestañas abiertas...`);
  for (const p of pages) {
    await p.close().catch(() => {});
  }

  // Crear una nueva página limpia
  const page = await context.newPage();

  console.log('Navegando a grabaciones para provocar la redirección de login...');
  await page.goto('https://us.mouseflow.com/websites/24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19/recordings/', {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });

  console.log('Esperando a que cargue la redirección...');
  await page.waitForTimeout(5000);
  console.log('URL actual:', page.url());

  // Paso 1: Rellenar email
  console.log('Esperando campo de email...');
  await page.waitForSelector('input[type="email"], input[name="email"], #email', { timeout: 15000 });
  console.log('Rellenando email...');
  await page.fill('input[type="email"], input[name="email"], #email', EMAIL);

  console.log('Haciendo clic en Next...');
  await page.click('button[type="submit"], button:has-text("Next"), input[type="submit"]');
  await page.waitForTimeout(3000);

  // Paso 2: Rellenar contraseña
  console.log('Esperando campo de contraseña...');
  await page.waitForSelector('input[type="password"]', { timeout: 15000 });
  console.log('Rellenando contraseña...');
  await page.fill('input[type="password"]', PASSWORD);

  console.log('Haciendo clic en iniciar sesión...');
  await page.click('button[type="submit"], button:has-text("Next"), button:has-text("Sign in")');

  console.log('Esperando redirección final al dashboard...');
  await page.waitForTimeout(10000);

  console.log('URL final:', page.url());

  // Tomar captura de éxito
  const screenshot = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/stepped_login_result.png', screenshot);
  console.log('Captura final guardada: capturas/stepped_login_result.png');

  // Guardar cookies
  const cookies = await context.cookies('https://app.mouseflow.com');
  if (cookies.length > 0) {
    writeFileSync(COOKIES_FILE, JSON.stringify(cookies, null, 2));
    console.log(`[Auth] ${cookies.length} cookies guardadas en ${COOKIES_FILE}`);
  }

  await browser.close();
  console.log('Desconectado.');
}

main().catch(console.error);
