const { chromium } = require('playwright');
require('dotenv').config();

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  
  // Intentar obtener cookies haciendo una petición a la API
  const email = process.env.MOUSEFLOW_EMAIL;
  const apiKey = process.env.MOUSEFLOW_API_KEY;
  const basicAuth = 'Basic ' + Buffer.from(`${email}:${apiKey}`).toString('base64');
  
  console.log('Haciendo peticion a API...');
  const response = await page.evaluate(async (auth) => {
    const res = await fetch('https://api-us.mouseflow.com/websites', {
      headers: { 'Authorization': auth, 'Content-Type': 'application/json' }
    });
    return { status: res.status, headers: Object.fromEntries(res.headers) };
  }, basicAuth);
  
  console.log('API response status:', response.status);
  console.log('Headers:', JSON.stringify(response.headers, null, 2));
  
  // Verificar cookies
  const cookies = await context.cookies();
  console.log('\nCookies:', cookies.length);
  for (const c of cookies) {
    console.log(`  ${c.name}=${c.value.substring(0, 30)}... (${c.domain})`);
  }
  
  // Ahora navegar al login y verificar si el formulario aparece
  await page.goto('https://app.mouseflow.com/login', { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(5000);
  
  const inputs = await page.locator('input').count();
  console.log(`\nInputs despues de API call: ${inputs}`);
  
  await browser.close();
})();
