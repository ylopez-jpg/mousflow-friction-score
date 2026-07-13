import { chromium } from 'playwright';

const CDP_URL = 'http://127.0.0.1:9222';
const EMAIL = 'ylopez@tiprotec.com';
const PASSWORD = 'Yasaloac123*';

async function main() {
  console.log('=== LOGIN AUTOMÁTICO MOUSEFLOW ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('Navegando a login...');
  await page.goto('https://us.mouseflow.com/login', {
    waitUntil: 'domcontentloaded',
    timeout: 60000
  });

  console.log('URL:', page.url());

  // Esperar campos
  console.log('Esperando campos de login...');
  try {
    await page.waitForSelector('input[type="email"], input[name="email"], #email', { timeout: 15000 });
    console.log('Campo email encontrado.');
  } catch {
    console.log('No se encontró campo email por selector estándar. Intentando screenshot...');
    const screenshot = await page.screenshot({ type: 'png' });
    const fs = await import('fs');
    fs.writeFileSync('capturas/step2_login_error.png', screenshot);
    console.log('Screenshot guardado: capturas/step2_login_error.png');
    console.log('Parece que Mouseflow bloqueó la automatización. Por favor logueate manualmente.');
    await browser.close();
    return;
  }

  // Llenar credenciales
  console.log('Llenando credenciales...');
  await page.fill('input[type="email"], input[name="email"], #email', EMAIL);
  await page.fill('input[type="password"], input[name="password"], #password', PASSWORD);

  // Hacer clic en login
  console.log('Haciendo clic en botón de login...');
  await page.click('button[type="submit"], button:has-text("Log in"), input[type="submit"]');

  console.log('Esperando redirección...');
  await page.waitForTimeout(5000);

  const currentUrl = page.url();
  console.log('URL después de login:', currentUrl);

  if (currentUrl.includes('/login')) {
    console.log('Parece que el login falló o quedó en la misma página.');
    const screenshot = await page.screenshot({ type: 'png' });
    const fs = await import('fs');
    fs.writeFileSync('capturas/step2_login_failed.png', screenshot);
    console.log('Screenshot: capturas/step2_login_failed.png');
  } else {
    console.log('Login exitoso. Redirigido a:', currentUrl);
    const screenshot = await page.screenshot({ type: 'png' });
    const fs = await import('fs');
    fs.writeFileSync('capturas/step2_login_success.png', screenshot);
    console.log('Screenshot: capturas/step2_login_success.png');
  }

  await browser.disconnect();
}

main().catch(err => {
  console.error('Error:', err.message);
});
