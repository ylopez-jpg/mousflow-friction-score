import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('=== PASO 5: Filtrar por Very Unhappy ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());
  console.log('Buscando filtro de Friction event...\n');

  // Hacer clic en "Friction event" para abrir el dropdown
  const frictionEvent = await page.$('text=Friction event');
  if (frictionEvent) {
    console.log('Haciendo clic en Friction event...');
    await frictionEvent.click();
    await page.waitForTimeout(1500);
  } else {
    console.log('No se encontró "Friction event". Buscando alternativas...');
    // Intentar buscar por clase o atributo
    const alternatives = await page.$$eval('[class*="friction"], [class*="filter"]', els =>
      els.map(e => e.textContent?.trim()).filter(Boolean).slice(0, 10)
    );
    console.log('Alternativas encontradas:', alternatives);
  }

  // Screenshot después de abrir el dropdown
  const screenshot1 = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/step5_filter_opened.png', screenshot1);
  console.log('Screenshot: capturas/step5_filter_opened.png');

  // Buscar opción "Very Unhappy"
  const veryUnhappy = await page.$('text=Very Unhappy');
  if (veryUnhappy) {
    console.log('Seleccionando Very Unhappy...');
    await veryUnhappy.click();
    await page.waitForTimeout(1000);
  } else {
    console.log('No se encontró "Very Unhappy"');
  }

  // Buscar botón Apply
  const applyBtn = await page.$('text=Apply, button:has-text("Apply")');
  if (applyBtn) {
    console.log('Haciendo clic en Apply...');
    await applyBtn.click();
    await page.waitForTimeout(3000);
  } else {
    console.log('No se encontró botón Apply');
  }

  // Screenshot final
  const screenshot2 = await page.screenshot({ type: 'png', fullPage: true });
  writeFileSync('capturas/step5_filtered_results.png', screenshot2);
  console.log('Screenshot: capturas/step5_filtered_results.png');

  console.log('\nURL final:', page.url());
  await browser.close();
  console.log('\n=== FILTRO APLICADO - Revisa tu navegador ===');
}

main().catch(err => {
  console.error('Error:', err.message);
});
