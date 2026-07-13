import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('=== PASO 5: Hacer clic en Filters ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());

  // Hacer clic en botón Filters
  console.log('Buscando botón Filters...');
  const filtersBtn = await page.$('text=Filters');
  if (filtersBtn) {
    console.log('Haciendo clic en Filters...');
    await filtersBtn.click();
    await page.waitForTimeout(3000);
  } else {
    console.log('No se encontró Filters. Buscando por clase...');
    // Intentar por selector de clase
    const altFilters = await page.$('[class*="filter"], [data-testid*="filter"]');
    if (altFilters) {
      await altFilters.click();
      await page.waitForTimeout(3000);
    }
  }

  // Screenshot
  const screenshot = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/step5_filters_panel.png', screenshot);
  console.log('Screenshot: capturas/step5_filters_panel.png');

  console.log('URL:', page.url());
  await browser.close();
  console.log('\n=== LISTO - Revisa tu navegador ===');
}

main().catch(err => {
  console.error('Error:', err.message);
});
