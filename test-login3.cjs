const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto('https://app.mouseflow.com/login', { waitUntil: 'domcontentloaded', timeout: 30000 });

  // Esperar hasta 15 segundos para que cargue contenido dinámico
  for (let i = 0; i < 15; i++) {
    await page.waitForTimeout(1000);
    const inputs = await page.locator('input').count();
    const forms = await page.locator('form').count();
    console.log(`Segundo ${i + 1}: inputs=${inputs}, forms=${forms}`);
    if (inputs > 0) break;
  }

  // Guardar HTML
  const html = await page.content();
  require('fs').writeFileSync('login_html.html', html);
  console.log('HTML guardado en login_html.html');

  await page.screenshot({ path: 'login_screenshot3.png' });

  await browser.close();
})();
