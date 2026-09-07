import { chromium } from 'playwright';
import { writeFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import dotenv from 'dotenv';

dotenv.config();

const PROFILE_DIR = resolve('./chrome-profile');
const COOKIES_FILE = 'mouseflow_cookies.json';
const EMAIL = process.env.MOUSEFLOW_EMAIL || 'ylopez@tiprotec.com';

async function main() {
  console.log('============================================================');
  console.log('🚀 Iniciando Chrome con Perfil Persistente para Mouseflow');
  console.log('============================================================\n');
  console.log(`Directorio de perfil: ${PROFILE_DIR}`);
  console.log('Este perfil guardará tu sesión permanentemente en tu equipo.\n');

  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'chrome',
    headless: false,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-sandbox',
      '--start-maximized'
    ],
    ignoreDefaultArgs: ['--enable-automation'],
    viewport: null
  });

  const page = context.pages()[0] || await context.newPage();

  console.log('Navegando a Mouseflow...');
  await page.goto('https://us.mouseflow.com/sign-in?redirect=%2Fwebsites', {
    waitUntil: 'domcontentloaded',
    timeout: 60000
  });

  try {
    const emailField = page.locator('#email, input[type="email"]');
    if (EMAIL && await emailField.isVisible({ timeout: 5000 }).catch(() => false)) {
      await emailField.fill(EMAIL);
      console.log(`[Auth] Correo ${EMAIL} pre-llenado.`);
    }
  } catch (e) {}

  console.log('\n--> INSTRUCCIONES:');
  console.log('1. Ingresa tu contraseña y haz clic en Iniciar Sesión en la ventana de Chrome.');
  console.log('2. El script detectará cuando hayas entrado al panel y guardará todo automáticamente.');
  console.log('------------------------------------------------------------\n');

  let loggedIn = false;

  for (let i = 0; i < 180; i++) {
    await page.waitForTimeout(1500);
    try {
      const currentUrl = page.url();
      
      const isInside = !currentUrl.includes('/sign-in') && 
                       !currentUrl.includes('/login') && 
                       (currentUrl.includes('/websites') || currentUrl.includes('/recordings') || currentUrl.includes('/dashboard') || currentUrl.includes('mouseflow.com/projects'));

      if (isInside) {
        loggedIn = true;
        console.log(`\n🎉 ¡Inicio de sesión detectado exitosamente! URL: ${currentUrl}`);
        await page.waitForTimeout(2000);
        
        const finalCookies = await context.cookies();
        writeFileSync(COOKIES_FILE, JSON.stringify(finalCookies, null, 2));
        console.log(`[OK] Guardadas ${finalCookies.length} cookies en '${COOKIES_FILE}'.`);
        console.log('[OK] Perfil persistente actualizado en ./chrome-profile');
        break;
      }
    } catch (err) {
      if (err.message.includes('closed')) {
        console.log('La ventana del navegador fue cerrada.');
        break;
      }
    }
  }

  if (loggedIn) {
    console.log('\n✅ Todo listo. Cerrando navegador en 3 segundos...');
    await page.waitForTimeout(3000);
  } else {
    console.log('\n⚠️ No se detectó inicio de sesión antes del tiempo límite o cierre.');
  }

  try {
    await context.close();
  } catch (e) {}
  process.exit(loggedIn ? 0 : 1);
}

main().catch(err => {
  console.error('Error fatal:', err.message);
  process.exit(1);
});
