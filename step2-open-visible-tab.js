import { chromium } from 'playwright';

const CDP_URL = 'http://localhost:9222';

async function main() {
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];

  // Crear nueva pestaña visible en Chrome
  const newPage = await context.newPage();
  console.log('Nueva pestaña creada. Navegando a Mouseflow sign-in...');

  await newPage.goto('https://app.mouseflow.com/sign-in', {
    waitUntil: 'domcontentloaded',
    timeout: 60000
  });

  console.log('URL:', newPage.url());
  console.log('Title:', await newPage.title());
  console.log('Nueva pestaña lista. Por favor logueate manualmente.\n');

  await browser.close();
}

main().catch(console.error);
