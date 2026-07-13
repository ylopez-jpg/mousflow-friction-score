const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  
  await page.goto('https://app.mouseflow.com/login', { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(10000);
  
  const bodyText = await page.locator('body').textContent();
  console.log('Body text (first 500 chars):');
  console.log(bodyText.substring(0, 500));
  console.log('\n---');
  console.log('URL:', page.url());
  console.log('Title:', await page.title());
  
  // Verificar si hay mensajes de error o bloqueo
  if (bodyText.includes('blocked') || bodyText.includes('denied') || bodyText.includes('captcha') || bodyText.includes('robot')) {
    console.log('\n⚠️  Posible bloqueo anti-bot detectado');
  }
  
  await browser.close();
})();
