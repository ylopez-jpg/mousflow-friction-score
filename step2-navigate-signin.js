import { chromium } from 'playwright';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('Navegando a https://app.mouseflow.com/sign-in...\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  await page.goto('https://app.mouseflow.com/sign-in', {
    waitUntil: 'domcontentloaded',
    timeout: 60000
  });

  console.log('URL actual:', page.url());
  console.log('Por favor logueate manualmente.\n');

  await browser.disconnect();
}

main().catch(console.error);
