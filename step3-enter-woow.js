import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';
const WEBSITE_ID = '24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19';
const RECORDINGS_URL = `https://us.mouseflow.com/websites/${WEBSITE_ID}/recordings/`;

async function main() {
  console.log('=== PASO 3: Entrar a WOOW y navegar a grabaciones ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());

  // Hacer clic en el sitio WOOW
  console.log('Buscando sitio WOOW...');
  const woowCard = await page.$('text=WOOW');
  if (woowCard) {
    console.log('Haciendo clic en WOOW...');
    await woowCard.click();
    await page.waitForTimeout(3000);
  }

  console.log('Nueva URL:', page.url());

  // Ahora ir directamente a Recorded Sessions
  console.log('Navegando a Recorded Sessions...');
  await page.goto(RECORDINGS_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4000);

  console.log('URL final:', page.url());
  console.log('Título:', await page.title());

  // Screenshot
  const screenshot = await page.screenshot({ type: 'png', fullPage: true });
  writeFileSync('capturas/step3_recordings_list.png', screenshot);
  console.log('\nScreenshot: capturas/step3_recordings_list.png');

  await browser.close();
  console.log('\n=== LISTO - Revisa tu navegador ===');
}

main().catch(err => {
  console.error('Error:', err.message);
});
