import { chromium } from 'playwright';

async function main() {
  console.log('Launching Playwright Chromium on port 9222...');
  
  const context = await chromium.launchPersistentContext('c:/Users/DianaCruzRosales/Desktop/Proyectos/mouseflow-friction-score/chrome-profile-temp', {
    headless: false,
    viewport: { width: 1920, height: 1080 },
    args: ['--remote-debugging-port=9222', '--disable-blink-features=AutomationControlled']
  });

  const pages = context.pages();
  const page = pages[0] || await context.newPage();
  
  console.log('Chromium launched successfully.');
  console.log('Navigating to Mouseflow login...');
  await page.goto('https://us.mouseflow.com/login').catch(() => {});
  
  console.log('Listening on port 9222.');
  console.log('Please log in manually if needed, or keep this window open for automated scripts.');
  console.log('Press Ctrl+C to close.');

  // Keep it alive
  await new Promise(() => {});
}

main().catch(console.error);
