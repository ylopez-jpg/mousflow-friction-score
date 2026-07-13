const { chromium } = require('playwright');
require('dotenv').config();

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  
  // Interceptar todas las peticiones y agregar auth básica
  const basicAuth = 'Basic ' + Buffer.from(`${process.env.MOUSEFLOW_EMAIL}:${process.env.MOUSEFLOW_API_KEY}`).toString('base64');
  
  page.on('request', req => {
    const url = req.url();
    if (url.includes('mouseflow.com') && !url.includes('cdn.mouseflow.com')) {
      console.log('Request:', url.substring(0, 80));
    }
  });
  
  page.on('response', res => {
    const url = res.url();
    const status = res.status();
    if (status >= 400 && url.includes('mouseflow.com')) {
      console.log(`Response ${status}:`, url.substring(0, 80));
    }
  });
  
  await page.setExtraHTTPHeaders({
    'Authorization': basicAuth
  });
  
  await page.goto('https://app.mouseflow.com/login', { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(10000);
  
  const inputs = await page.locator('input').count();
  console.log(`\nInputs encontrados: ${inputs}`);
  
  if (inputs > 0) {
    const inputInfo = await page.evaluate(() => 
      Array.from(document.querySelectorAll('input')).map(i => ({
        type: i.type, name: i.name, id: i.id, placeholder: i.placeholder
      }))
    );
    console.log('Input info:', JSON.stringify(inputInfo, null, 2));
  }
  
  await browser.close();
})();
