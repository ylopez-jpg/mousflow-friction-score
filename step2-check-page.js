import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';

async function main() {
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL:', page.url());
  console.log('Title:', await page.title());

  const html = await page.content();
  console.log('HTML length:', html.length);
  console.log('HTML preview:', html.substring(0, 500));

  const screenshot = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/step2_signin_page.png', screenshot);
  console.log('Screenshot: capturas/step2_signin_page.png');

  await browser.close();
}

main().catch(console.error);
