import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';
const WEBSITE_ID = '24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19';

async function main() {
  console.log('=== PASO 5: Esperar página y aplicar filtro ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  // Ir a Recorded Sessions y esperar que cargue
  console.log('Navegando a Recorded Sessions...');
  await page.goto(`https://us.mouseflow.com/websites/${WEBSITE_ID}/recordings/`, {
    waitUntil: 'networkidle',
    timeout: 120000
  });

  // Esperar a que aparezca el sidebar
  console.log('Esperando que cargue el sidebar...');
  try {
    await page.waitForSelector('text=Session Replay', { timeout: 30000 });
    console.log('Sidebar cargado.\n');
  } catch {
    console.log('No se encontró Session Replay en el sidebar.\n');
  }

  // Screenshot para ver estado
  const screenshot1 = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/step5_page_loaded.png', screenshot1);
  console.log('Screenshot: capturas/step5_page_loaded.png\n');

  // Buscar "Friction" en la página
  console.log('Buscando elemento Friction...');
  const frictionText = await page.$('text=Friction');
  if (frictionText) {
    console.log('Encontrado Friction. Haciendo clic...');
    await frictionText.click();
    await page.waitForTimeout(2000);
  } else {
    console.log('No se encontró Friction');
  }

  // Screenshot
  const screenshot2 = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/step5_after_click.png', screenshot2);
  console.log('Screenshot: capturas/step5_after_click.png\n');

  await browser.close();
  console.log('=== LISTO - Revisa tu navegador ===');
}

main().catch(err => {
  console.error('Error:', err.message);
});
