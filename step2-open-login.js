import { chromium } from 'playwright';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('Abriendo Mouseflow login en tu navegador...\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  await page.goto('https://us.mouseflow.com/login', {
    waitUntil: 'domcontentloaded',
    timeout: 60000
  });

  console.log('URL:', page.url());
  console.log('Chrome listo. Por favor logueate manualmente.\n');

  // NO cerramos el browser para que la pestaña quede abierta
  await browser.disconnect();
}

main().catch(console.error);
