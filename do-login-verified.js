import { chromium } from 'playwright';
import dotenv from 'dotenv';
import { writeFileSync } from 'fs';

dotenv.config();

const EMAIL = process.env.MOUSEFLOW_EMAIL;
const PASSWORD = process.env.MOUSEFLOW_PASSWORD;

async function main() {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-blink-features=AutomationControlled']
  });

  const context = await browser.newContext();
  const page = await context.newPage();

  console.log('Paso 1: Abrir sign-in...');
  await page.goto('https://us.mouseflow.com/sign-in?redirect=%2Fwebsites', { waitUntil: 'networkidle' });
  await page.screenshot({ path: 'capturas/step1_initial.png' });

  console.log('Paso 2: Llenar email y dar clic en Next...');
  await page.fill('#email', EMAIL);
  await page.click('button[data-test="show-password"]');

  console.log('Paso 3: Esperar a que aparezca el campo de contraseña...');
  await page.waitForSelector('input[type="password"]', { state: 'visible', timeout: 15000 });
  await page.screenshot({ path: 'capturas/step2_password_visible.png' });

  console.log('Paso 4: Escribir contraseña y presionar Sign in...');
  await page.fill('input[type="password"]', PASSWORD);
  await page.waitForTimeout(500);
  
  // Localizar botón de login
  const submitBtn = page.locator('button[data-test="sign-in-button"], button[type="submit"]');
  await submitBtn.click();
  await page.screenshot({ path: 'capturas/step3_submitted.png' });

  console.log('Paso 5: Esperar navegación post-login...');
  await page.waitForURL(url => !url.toString().includes('/sign-in') && !url.toString().includes('/login'), { timeout: 30000 });
  await page.waitForTimeout(4000);
  
  const currentUrl = page.url();
  console.log('🎉 URL DESPUÉS DE LOGIN:', currentUrl);
  await page.screenshot({ path: 'capturas/step4_dashboard_success.png' });

  const cookies = await context.cookies();
  writeFileSync('mouseflow_cookies.json', JSON.stringify(cookies, null, 2));
  console.log(`✅ ¡ÉXITO TOTAL! ${cookies.length} cookies guardadas en mouseflow_cookies.json.`);

  await browser.close();
}

main().catch(async (err) => {
  console.error('Error durante el proceso:', err.message);
  process.exit(1);
});
