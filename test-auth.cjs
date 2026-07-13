const { chromium } = require('playwright');
const dotenv = require('dotenv');
dotenv.config();

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  // Intentar autenticación básica en el replayer
  const basicAuth = 'Basic ' + Buffer.from(`${process.env.MOUSEFLOW_EMAIL}:${process.env.MOUSEFLOW_API_KEY}`).toString('base64');
  await page.setExtraHTTPHeaders({
    'Authorization': basicAuth
  });

  const recordingUrl = 'https://app.mouseflow.com/websites/24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19/recordings/72a45dc3fec65eac8f44daf4f25f2c95/play';
  console.log('Navegando a:', recordingUrl);

  try {
    const resp = await page.goto(recordingUrl, { waitUntil: 'networkidle', timeout: 30000 });
    console.log('Status:', resp.status());
    console.log('URL:', page.url());
    console.log('Title:', await page.title());

    await page.waitForTimeout(5000);
    await page.screenshot({ path: 'test_replayer_auth.png' });
    console.log('Screenshot guardado');
  } catch (err) {
    console.error('Error:', err.message);
  }

  await browser.close();
})();
