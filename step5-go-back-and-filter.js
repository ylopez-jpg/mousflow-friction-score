import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';
const WEBSITE_ID = '24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19';

async function main() {
  console.log('=== PASO 5: Volver a Recorded Sessions y aplicar filtro ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());

  // Paso 1: Volver a Recorded Sessions
  console.log('Volviendo a Recorded Sessions...');
  await page.goto(`https://us.mouseflow.com/websites/${WEBSITE_ID}/recordings/`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000
  });
  await page.waitForTimeout(4000);
  console.log('URL después:', page.url());
  console.log('Título:', await page.title());

  // Paso 2: Hacer clic en Friction event
  console.log('\nBuscando Friction event...');
  const frictionEvent = await page.$('text=Friction event');
  if (frictionEvent) {
    console.log('Haciendo clic en Friction event...');
    await frictionEvent.click();
    await page.waitForTimeout(2000);
  } else {
    console.log('No se encontró Friction event. Buscando en el DOM...');
    const allText = await page.evaluate(() => document.body.innerText.substring(0, 3000));
    console.log('Texto de la página:', allText.substring(0, 500));
  }

  // Screenshot después de abrir dropdown
  const screenshot1 = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/step5_filter_dropdown.png', screenshot1);
  console.log('Screenshot: capturas/step5_filter_dropdown.png');

  // Paso 3: Seleccionar Very Unhappy
  console.log('\nBuscando Very Unhappy...');
  const veryUnhappy = await page.$('text=Very Unhappy');
  if (veryUnhappy) {
    console.log('Seleccionando Very Unhappy...');
    await veryUnhappy.click();
    await page.waitForTimeout(1000);
  } else {
    console.log('No se encontró Very Unhappy');
  }

  // Paso 4: Hacer clic en Apply
  const applyBtn = await page.$('text=Apply');
  if (applyBtn) {
    console.log('Haciendo clic en Apply...');
    await applyBtn.click();
    await page.waitForTimeout(4000);
  } else {
    console.log('No se encontró Apply');
  }

  // Screenshot final
  const screenshot2 = await page.screenshot({ type: 'png', fullPage: true });
  writeFileSync('capturas/step5_filtered.png', screenshot2);
  console.log('Screenshot: capturas/step5_filtered.png');

  console.log('\nURL final:', page.url());
  await browser.close();
  console.log('\n=== LISTO - Revisa tu navegador ===');
}

main().catch(err => {
  console.error('Error:', err.message);
});
