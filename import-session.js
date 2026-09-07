import { chromium } from 'playwright';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve } from 'path';

const SESSION_SRC = resolve('C:/Users/DianaCruzRosales/Downloads/mouseflow_session.json');
const COOKIES_FILE = 'mouseflow_cookies.json';
const TEST_URL = 'https://us.mouseflow.com/websites/24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19/recordings';

async function main() {
  console.log('=== IMPORTANDO SESIÓN DE MOUSEFLOW ===\n');

  if (!existsSync(SESSION_SRC)) {
    console.error(`Error: No se encontró el archivo en ${SESSION_SRC}`);
    process.exit(1);
  }

  const rawData = readFileSync(SESSION_SRC, 'utf8');
  const sessionData = JSON.parse(rawData);

  const rawCookieStr = sessionData.cookie || '';
  const cookiePairs = rawCookieStr.split(';').map(s => s.trim()).filter(Boolean);

  const cookies = cookiePairs.map(pair => {
    const eqIdx = pair.indexOf('=');
    const name = eqIdx > -1 ? pair.substring(0, eqIdx).trim() : pair;
    const value = eqIdx > -1 ? pair.substring(eqIdx + 1).trim() : '';
    return {
      name,
      value,
      domain: '.mouseflow.com',
      path: '/',
      expires: Math.floor(Date.now() / 1000) + 86400 * 365,
      httpOnly: false,
      secure: true,
      sameSite: 'Lax'
    };
  });

  writeFileSync(COOKIES_FILE, JSON.stringify(cookies, null, 2));
  console.log(`[OK] Guardadas ${cookies.length} cookies en '${COOKIES_FILE}'.`);

  console.log('\n[Playwright] Verificando acceso autenticado con navegador autónomo...');
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-blink-features=AutomationControlled']
  });

  const context = await browser.newContext();
  await context.addCookies(cookies);

  // Inyectar localStorage
  const storage = sessionData.localStorage || {};
  await context.addInitScript((storageData) => {
    for (const [k, v] of Object.entries(storageData)) {
      try { localStorage.setItem(k, v); } catch (e) {}
    }
  }, storage);

  const page = await context.newPage();
  console.log(`[Playwright] Navegando a: ${TEST_URL}`);
  
  await page.goto(TEST_URL, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(6000);

  const finalUrl = page.url();
  console.log(`[Playwright] URL alcanzada: ${finalUrl}`);

  const isAuth = !finalUrl.includes('sign-in') && !finalUrl.includes('login');

  if (isAuth) {
    console.log('\n🎉 ¡SESIÓN VÁLIDA Y AUTENTICADA CORRECTAMENTE!');
    console.log('El navegador ya puede acceder a las grabaciones sin pedir login.');
  } else {
    console.log('\n❌ Redirigió a pantalla de login.');
  }

  await page.screenshot({ path: 'capturas/test_imported_auth.png' });
  console.log('Screenshot de prueba guardado en: capturas/test_imported_auth.png');

  await browser.close();
  process.exit(isAuth ? 0 : 1);
}

main().catch(err => {
  console.error('Error fatal:', err.message);
  process.exit(1);
});
