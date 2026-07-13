import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('=== EXTRAYENDO GRABACIONES CORRECTAMENTE ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL:', page.url());

  // Extraer usando data-recording-id como ancla
  const sessions = await page.evaluate(() => {
    const data = [];
    const rows = document.querySelectorAll('tr[data-recording-id]');

    rows.forEach(row => {
      const sessionId = row.getAttribute('data-recording-id');
      if (!sessionId) return;

      // Buscar celdas dentro de la fila principal
      const cells = row.querySelectorAll('td');
      const cellData = Array.from(cells).map(c => {
        // Obtener solo texto principal (no tooltips)
        return c.querySelector('[title]')?.getAttribute('title') ||
               c.textContent?.trim() || '';
      });

      data.push({
        sessionId,
        cells: cellData
      });
    });

    return data;
  });

  console.log(`Encontradas ${sessions.length} grabaciones\n`);

  if (sessions.length > 0) {
    // Mostrar estructura de primera fila
    console.log('Ejemplo de primera fila:');
    console.log('Session ID:', sessions[0].sessionId);
    console.log('Celdas:', sessions[0].cells);
    console.log('');

    // Intentar identificar columnas y mostrar top 10
    console.log('=== TOP GRABACIONES ===');
    sessions.slice(0, 10).forEach((s, i) => {
      const friction = s.cells[5] || 'N/A'; // Asumiendo que Friction está en índice 5
      const duration = s.cells[6] || 'N/A';
      const pages = s.cells[4] || 'N/A';
      const location = s.cells[0] || '';
      console.log(`${i + 1}. ID: ${s.sessionId.substring(0, 16)}... Friction: ${friction} | Dur: ${duration} | Págs: ${pages} | ${location.substring(0, 30)}`);
    });
  } else {
    console.log('No se encontraron filas con data-recording-id');
  }

  await browser.close();
}

main().catch(console.error);
