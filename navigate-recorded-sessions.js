import { chromium } from 'playwright';

const CDP_URL = 'http://localhost:9222';
const RECORDINGS_URL = 'https://us.mouseflow.com/websites/24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19/recordings/';

async function main() {
  console.log('Conectando a Chrome via CDP...');
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());
  console.log('Navegando a Recorded Sessions...');

  await page.goto(RECORDINGS_URL, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(3000);

  console.log('Nueva URL:', page.url());

  // Tomar screenshot
  const screenshot = await page.screenshot({ type: 'png' });
  const fs = await import('fs');
  fs.writeFileSync('capturas/recorded_sessions_list.png', screenshot);
  console.log('Screenshot guardado: capturas/recorded_sessions_list.png');

  // Verificar si cargó el sidebar
  const sidebarLinks = await page.$$eval('nav a, [class*="sidebar"] a, [class*="menu"] a', links =>
    links.map(l => l.textContent?.trim()).filter(Boolean)
  );
  console.log('Links en sidebar:', sidebarLinks.slice(0, 10));

  await browser.disconnect();
  console.log('Paso 3: Navegado a Recorded Sessions. Revisa Chrome.');
}

main().catch(console.error);
