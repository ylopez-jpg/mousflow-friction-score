const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  console.log('Navegando a login...');
  const resp = await page.goto('https://app.mouseflow.com/login', { waitUntil: 'networkidle', timeout: 30000 });
  console.log('Status:', resp.status());
  console.log('URL:', page.url());
  console.log('Title:', await page.title());

  await page.waitForTimeout(10000);

  // Verificar iframes
  const frames = page.frames();
  console.log('Frames:', frames.length);
  for (const f of frames) {
    console.log('  Frame URL:', f.url());
  }

  // Buscar todos los inputs
  const allInputs = await page.locator('input, [contenteditable]').all();
  console.log('All inputs:', allInputs.length);
  for (const inp of allInputs) {
    const tag = await inp.evaluate(el => el.tagName);
    const type = await inp.getAttribute('type');
    const name = await inp.getAttribute('name');
    const id = await inp.getAttribute('id');
    const cls = await inp.getAttribute('class');
    console.log({ tag, type, name, id, class: cls });
  }

  // Buscar formularios
  const forms = await page.locator('form').all();
  console.log('Forms:', forms.length);

  await page.screenshot({ path: 'login_screenshot2.png' });

  await browser.close();
})();
