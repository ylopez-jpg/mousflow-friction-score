const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto('https://app.mouseflow.com/login', { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(5000);

  const inputs = await page.locator('input').all();
  console.log('Inputs encontrados:', inputs.length);
  for (const input of inputs) {
    const type = await input.getAttribute('type');
    const name = await input.getAttribute('name');
    const id = await input.getAttribute('id');
    const placeholder = await input.getAttribute('placeholder');
    console.log(JSON.stringify({ type, name, id, placeholder }));
  }

  const buttons = await page.locator('button').all();
  console.log('Buttons encontrados:', buttons.length);
  for (const btn of buttons) {
    const text = await btn.textContent();
    const type = await btn.getAttribute('type');
    console.log(JSON.stringify({ text: text?.trim(), type }));
  }

  await page.screenshot({ path: 'login_screenshot.png' });
  console.log('Screenshot guardado en login_screenshot.png');

  await browser.close();
})();
