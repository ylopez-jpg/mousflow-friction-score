import { chromium } from 'playwright';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('=== PASO 2: Navegar a Mouseflow ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('Navegando a Mouseflow login...');
  await page.goto('https://us.mouseflow.com/login', {
    waitUntil: 'domcontentloaded',
    timeout: 60000
  });

  console.log('URL actual:', page.url());
  console.log('\nPor favor logueate manualmente en Mouseflow.');
  console.log('Cuando termines, dime "listo" para continuar.\n');

  // Tomar screenshot para confirmar que cargó
  const screenshot = await page.screenshot({ type: 'png' });
  const fs = await import('fs');
  fs.writeFileSync('capturas/step2_login_page.png', screenshot);
  console.log('Screenshot guardado: capturas/step2_login_page.png');

  await browser.close();
}

main().catch(err => {
  console.error('Error:', err.message);
});
