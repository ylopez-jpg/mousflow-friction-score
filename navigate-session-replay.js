import { chromium } from 'playwright';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('Conectando a Chrome via CDP...');
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());

  // Verificar que estamos en Mouseflow
  if (!page.url().includes('mouseflow.com')) {
    console.log('No estamos en Mouseflow. Navegando primero...');
    await page.goto('https://us.mouseflow.com', { waitUntil: 'networkidle' });
  }

  // Tomar screenshot del sidebar actual
  await page.waitForTimeout(2000);
  const sidebar = await page.$('[class*="sidebar"], nav, [role="navigation"]');
  if (sidebar) {
    const screenshot = await sidebar.screenshot({ type: 'png' });
    const fs = await import('fs');
    fs.writeFileSync('capturas/sidebar_current.png', screenshot);
    console.log('Screenshot del sidebar guardado: capturas/sidebar_current.png');
  }

  // Buscar y hacer clic en "Session Replay" o "Recorded Sessions"
  const sessionReplayLink = await page.$('text=Session Replay, [data-testid*="replay"], [class*="session-replay"]');
  const recordedSessionsLink = await page.$('text=Recorded Sessions, [data-testid*="recorded"], [class*="recorded-sessions"]');

  console.log('Session Replay encontrado:', !!sessionReplayLink);
  console.log('Recorded Sessions encontrado:', !!recordedSessionsLink);

  if (recordedSessionsLink) {
    console.log('Haciendo clic en Recorded Sessions...');
    await recordedSessionsLink.click();
  } else if (sessionReplayLink) {
    console.log('Haciendo clic en Session Replay...');
    await sessionReplayLink.click();
    await page.waitForTimeout(2000);
    // Buscar Recorded Sessions dentro del submenu
    const recorded = await page.$('text=Recorded Sessions');
    if (recorded) {
      await recorded.click();
    }
  } else {
    // Intentar por href
    const links = await page.$$('a');
    for (const link of links) {
      const text = await link.textContent();
      if (text && text.toLowerCase().includes('recorded')) {
        console.log('Encontrado por texto:', text.trim());
        await link.click();
        break;
      }
    }
  }

  await page.waitForTimeout(3000);
  console.log('Nueva URL:', page.url());

  // Tomar screenshot de la página de sesiones grabadas
  const screenshot = await page.screenshot({ type: 'png' });
  const fs = await import('fs');
  fs.writeFileSync('capturas/recorded_sessions.png', screenshot);
  console.log('Screenshot guardado: capturas/recorded_sessions.png');

  await browser.disconnect();
  console.log('Paso 3 completado. Revisa la ventana de Chrome.');
}

main().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
