import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('=== ORDENANDO POR FRICCIÓN (mayor a menor) ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());

  // Buscar el header "Friction" de la tabla
  console.log('Buscando columna Friction...');
  const frictionHeader = await page.$('th:has-text("Friction"), [class*="heading-friction"], th.heading-friction');

  if (frictionHeader) {
    console.log('Haciendo clic en header Friction para ordenar...');
    await frictionHeader.click();
    await page.waitForTimeout(3000);

    // Hacer clic otra vez para ordenar descendente (si es necesario)
    console.log('Haciendo segundo clic para orden descendente...');
    await frictionHeader.click();
    await page.waitForTimeout(3000);
  } else {
    console.log('No se encontró header Friction por texto. Intentando por selector...');
    const altHeader = await page.$('[class*="friction"][class*="heading"]');
    if (altHeader) {
      await altHeader.click();
      await page.waitForTimeout(3000);
      await altHeader.click();
      await page.waitForTimeout(3000);
    } else {
      console.log('No se pudo encontrar el header de Friction');
    }
  }

  console.log('URL después:', page.url());

  // Extraer datos de la tabla ordenada
  const sessions = await page.evaluate(() => {
    const rows = document.querySelectorAll('table tbody tr');
    const data = [];
    rows.forEach(row => {
      const cells = row.querySelectorAll('td');
      if (cells.length >= 7) {
        data.push({
          location: cells[0]?.textContent?.trim().substring(0, 30) || '',
          referrer: cells[1]?.textContent?.trim().substring(0, 20) || '',
          entryPage: cells[2]?.textContent?.trim().substring(0, 30) || '',
          started: cells[3]?.textContent?.trim() || '',
          pages: cells[4]?.textContent?.trim() || '',
          friction: cells[5]?.textContent?.trim() || '',
          duration: cells[6]?.textContent?.trim() || '',
          device: cells[7]?.textContent?.trim() || ''
        });
      }
    });
    return data;
  });

  console.log('\n=== GRABACIONES ORDENADAS POR FRICCIÓN ===');
  console.log('Total filas:', sessions.length);
  console.log('');
  sessions.slice(0, 10).forEach((s, i) => {
    console.log(`${i + 1}. Friction: ${s.friction} | Dur: ${s.duration} | Págs: ${s.pages} | ${s.location}`);
    console.log(`   Entry: ${s.entryPage}`);
  });

  // Screenshot
  const screenshot = await page.screenshot({ type: 'png', fullPage: true });
  writeFileSync('capturas/step5_sorted_by_friction.png', screenshot);
  console.log('\nScreenshot: capturas/step5_sorted_by_friction.png');

  await browser.close();
  console.log('\n=== LISTO - Revisa tu navegador ===');
}

main().catch(err => {
  console.error('Error:', err.message);
});
