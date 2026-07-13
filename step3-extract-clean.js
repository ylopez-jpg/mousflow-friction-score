import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('=== PASO 3: Extraer grabaciones correctamente ===\n');
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());
  await page.waitForTimeout(4000);

  // Screenshot
  const screenshot = await page.screenshot({ type: 'png', fullPage: true });
  writeFileSync('capturas/step3_table.png', screenshot);
  console.log('Screenshot: capturas/step3_table.png\n');

  // Extraer datos usando el atributo data-recording-id
  const sessions = await page.evaluate(() => {
    const data = [];

    // Buscar filas que tengan data-recording-id
    const rows = document.querySelectorAll('[data-recording-id]');
    rows.forEach(row => {
      const sessionId = row.getAttribute('data-recording-id');
      if (!sessionId) return;

      // Buscar celdas dentro de esta fila
      const cells = row.querySelectorAll('td');
      if (cells.length < 3) return;

      // Intentar extraer texto de cada celda
      const cellTexts = Array.from(cells).map(c => {
        // Obtener solo el texto visible, no los tooltips
        return c.childNodes[0]?.textContent?.trim() || c.textContent?.trim() || '';
      });

      data.push({
        sessionId,
        cells: cellTexts,
        cellCount: cells.length
      });
    });

    return data;
  });

  console.log(`Encontradas ${sessions.length} sesiones con data-recording-id\n`);

  if (sessions.length > 0) {
    // Mostrar primera fila para entender estructura
    console.log('Estructura de primera fila:');
    console.log('Session ID:', sessions[0].sessionId);
    console.log('Celdas:', sessions[0].cells);
    console.log('Total celdas:', sessions[0].cellCount);
    console.log('');

    // Intentar identificar columnas
    sessions.slice(0, 20).forEach((s, i) => {
      console.log(`${i + 1}. ID: ${s.sessionId.substring(0, 16)}...`);
      console.log(`   Celdas: ${s.cells.slice(0, 6).join(' | ')}`);
    });
  } else {
    // Fallback: buscar cualquier tabla con datos
    console.log('No se encontraron data-recording-id. Intentando otro método...');
    const allTables = await page.evaluate(() => {
      const tables = document.querySelectorAll('table');
      return Array.from(tables).map((t, i) => ({
        index: i,
        rows: t.querySelectorAll('tr').length,
        text: t.textContent?.substring(0, 200) || ''
      }));
    });
    console.log('Tablas encontradas:', allTables);
  }

  await browser.close();
  console.log('\n=== PASO 3 COMPLETADO ===');
}

main().catch(err => {
  console.error('Error:', err.message);
});
