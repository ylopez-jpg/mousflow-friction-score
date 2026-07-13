const { chromium } = require('playwright');
require('dotenv').config();

(async () => {
  const browser = await chromium.launch({ headless: true });
  
  const context = await browser.newContext({
    httpCredentials: {
      username: process.env.MOUSEFLOW_EMAIL,
      password: process.env.MOUSEFLOW_API_KEY,
    }
  });
  
  const page = await context.newPage();
  const recordingUrl = 'https://app.mouseflow.com/websites/24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19/recordings/72a45dc3fec65eac8f44daf4f25f2c95/play';
  
  console.log('Navegando con httpCredentials...');
  const resp = await page.goto(recordingUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  console.log('Status:', resp.status());
  console.log('URL:', page.url());
  console.log('Title:', await page.title());
  
  await page.waitForTimeout(5000);
  
  const bodyText = await page.locator('body').textContent();
  console.log('Body (first 200):', bodyText.substring(0, 200));
  
  // Verificar si hay inputs (login form)
  const inputs = await page.locator('input').count();
  console.log('Inputs:', inputs);
  
  await page.screenshot({ path: 'test_http_auth.png' });
  console.log('Screenshot guardado');
  
  await browser.close();
})();
