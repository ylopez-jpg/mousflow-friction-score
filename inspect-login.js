import { chromium } from 'playwright';
import dotenv from 'dotenv';
import { writeFileSync } from 'fs';

dotenv.config();

const EMAIL = process.env.MOUSEFLOW_EMAIL;
const PASSWORD = process.env.MOUSEFLOW_PASSWORD;

async function main() {
  console.log('Probando login automatizado y analizando DOM...');
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: false,
    args: ['--disable-blink-features=AutomationControlled']
  });

  const context = await browser.newContext();
  const page = await context.newPage();

  console.log('1. Navegando a sign-in...');
  await page.goto('https://us.mouseflow.com/sign-in?redirect=%2Fwebsites', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  console.log('2. Buscando campos...');
  const inputs = await page.$$eval('input', els => els.map(i => ({ id: i.id, name: i.name, type: i.type, placeholder: i.placeholder, visible: i.offsetParent !== null })));
  const buttons = await page.$$eval('button', els => els.map(b => ({ text: b.innerText.trim(), type: b.type, dataTest: b.getAttribute('data-test'), visible: b.offsetParent !== null })));

  console.log('Inputs encontrados:', inputs);
  console.log('Buttons encontrados:', buttons);

  if (EMAIL) {
    console.log(`3. Escribiendo email (${EMAIL})...`);
    await page.fill('#email, input[type="email"]', EMAIL);
    await page.waitForTimeout(1000);

    // Buscar botón de continuar / show password
    const showPassBtn = page.locator('button[data-test="show-password"], button:has-text("Continue"), button:has-text("Continuar"), button[type="submit"]');
    if (await showPassBtn.isVisible().catch(() => false)) {
      console.log('Haciendo clic en botón Continuar/Password...');
      await showPassBtn.click();
      await page.waitForTimeout(2000);
    }

    // Esperar campo de contraseña
    console.log('4. Esperando campo de password...');
    const passInput = page.locator('input[type="password"]');
    await passInput.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});

    if (await passInput.isVisible().catch(() => false)) {
      console.log('Escribiendo contraseña...');
      await passInput.fill(PASSWORD);
      await page.waitForTimeout(1000);

      const submitBtn = page.locator('button[data-test="sign-in-button"], button[type="submit"], button:has-text("Sign in"), button:has-text("Iniciar")');
      if (await submitBtn.isVisible().catch(() => false)) {
        console.log('Haciendo clic en Sign in...');
        await submitBtn.click();
      }
    }
  }

  console.log('5. Esperando que termine "Let\'s continue... Loading"...');
  try {
    await page.locator('text=Let\'s continue').waitFor({ state: 'detached', timeout: 30000 });
    console.log('Spinner finalizado.');
  } catch (e) {
    console.log('Tiempo de espera del spinner:', e.message);
  }

  console.log('6. Esperando redirección al panel (hasta 30s)...');
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(2000);
    const url = page.url();
    console.log(`[${i+1}/20] URL actual: ${url}`);
    if (!url.includes('/sign-in') && !url.includes('/login')) {
      console.log('🎉 ¡LOGIN COMPLETADO EXITOSAMENTE!');
      await page.waitForTimeout(3000);
      const cookies = await context.cookies();
      writeFileSync('mouseflow_cookies.json', JSON.stringify(cookies, null, 2));
      console.log(`[OK] Guardadas ${cookies.length} cookies completas en mouseflow_cookies.json`);
      break;
    }
  }

  await page.screenshot({ path: 'capturas/inspect_login_result.png' });
  await browser.close();
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
