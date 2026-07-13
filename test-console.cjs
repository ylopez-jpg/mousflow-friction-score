const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  
  page.on('console', msg => console.log('CONSOLE:', msg.type(), msg.text().substring(0, 200)));
  page.on('pageerror', err => console.log('PAGE ERROR:', err.message.substring(0, 200)));
  
  await page.goto('https://app.mouseflow.com/login', { waitUntil: 'networkidle', timeout: 30000 });
  
  console.log('Esperando 15 segundos...');
  await page.waitForTimeout(15000);
  
  console.log('URL final:', page.url());
  console.log('Title:', await page.title());
  
  // Verificar innerHTML del body
  const bodyHTML = await page.evaluate(() => document.body.innerHTML.substring(0, 500));
  console.log('Body innerHTML:', bodyHTML);
  
  await browser.close();
})();
