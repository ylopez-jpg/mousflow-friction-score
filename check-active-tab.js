import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

async function main() {
  console.log('Connecting to Chrome...');
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const context = browser.contexts()[0];
  const pages = context.pages();
  console.log(`Open pages count: ${pages.length}`);
  
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    console.log(`Page ${i}: URL = ${p.url()}`);
    try {
      const screenshot = await p.screenshot({ type: 'png' });
      writeFileSync(`capturas/active_page_${i}.png`, screenshot);
      console.log(`Saved screenshot to capturas/active_page_${i}.png`);
    } catch (err) {
      console.error(`Error taking screenshot for page ${i}:`, err.message);
    }
  }
  
  await browser.disconnect();
}

main().catch(console.error);
