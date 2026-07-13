import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('=== PASO 3: Extraer grabaciones y navegar a la de mayor fricción ===\n');
  console.log('Conectando a Chrome...');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());
  console.log('Esperando tabla de grabaciones...');
  await page.waitForTimeout(4000);

  // Screenshot de la página actual
  const screenshot = await page.screenshot({ type: 'png', fullPage: true });
  writeFileSync('capturas/step3_recorded_sessions.png', screenshot);
  console.log('Screenshot guardado: capturas/step3_recorded_sessions.png\n');

  // Extraer datos de la tabla de grabaciones
  const sessions = await page.evaluate(() => {
    const data = [];
    // Buscar filas de la tabla - probamos múltiples selectores
    const rowSelectors = [
      'table tbody tr',
      '.recordings-list tbody tr',
      '[class*="recording"] tr',
      'table tr',
      '.session-row',
      '[data-recording-id]'
    ];

    let rows = [];
    for (const sel of rowSelectors) {
      rows = document.querySelectorAll(sel);
      if (rows.length > 0) break;
    }

    rows.forEach((row, idx) => {
      const cells = row.querySelectorAll('td');
      if (cells.length >= 3) {
        // Intentar extraer sessionId de algún atributo o celda
        const sessionId = row.getAttribute('data-recording-id') ||
          row.getAttribute('data-id') ||
          cells[0]?.textContent?.trim() ||
          '';

        data.push({
          index: idx,
          sessionId,
          score: cells[1]?.textContent?.trim() || cells[0]?.textContent?.trim() || '',
          duration: cells[2]?.textContent?.trim() || '',
          pages: cells[3]?.textContent?.trim() || '',
          tags: cells[4]?.textContent?.trim() || '',
          device: cells[5]?.textContent?.trim() || '',
          raw: Array.from(cells).map(c => c.textContent?.trim()).filter(Boolean).join(' | ')
        });
      }
    });

    return data;
  });

  console.log('=== SESIONES ENCONTRADAS ===');
  console.log('Total filas:', sessions.length);
  console.log('');

  if (sessions.length === 0) {
    console.log('No se encontraron filas en la tabla.');
    console.log('Intentando extraer cualquier texto de la página...');

    const pageText = await page.evaluate(() => {
      return document.body.innerText.substring(0, 2000);
    });
    console.log('\nTexto de la página:');
    console.log(pageText);
  } else {
    sessions.forEach((s, i) => {
      console.log(`${i + 1}. Score: ${s.score} | Dur: ${s.duration} | Págs: ${s.pages} | Tags: ${s.tags}`);
      console.log(`   ID: ${s.sessionId}`);
      console.log(`   Raw: ${s.raw.substring(0, 100)}`);
    });

    // Encontrar sesión con mayor friction score
    const sorted = [...sessions].sort((a, b) => {
      const scoreA = parseFloat(a.score) || 0;
      const scoreB = parseFloat(b.score) || 0;
      return scoreB - scoreA;
    });

    const topSession = sorted[0];
    console.log('\n=== SESIÓN CON MAYOR FRICTION ===');
    console.log('Score:', topSession.score);
    console.log('Session ID:', topSession.sessionId);
    console.log('Duración:', topSession.duration);
    console.log('Páginas:', topSession.pages);
    console.log('Tags:', topSession.tags);

    // Navegar a la grabación
    if (topSession.sessionId) {
      const playbackUrl = `https://us.mouseflow.com/websites/24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19/recordings/${topSession.sessionId}/play`;
      console.log('\nNavegando a:', playbackUrl);
      await page.goto(playbackUrl, { waitUntil: 'networkidle', timeout: 60000 });
      await page.waitForTimeout(3000);

      const playerScreenshot = await page.screenshot({ type: 'png' });
      writeFileSync('capturas/step3_playback.png', playerScreenshot);
      console.log('Screenshot del reproductor guardado: capturas/step3_playback.png');
    }
  }

  await browser.close();
  console.log('\n=== PASO 3 COMPLETADO ===');
}

main().catch(err => {
  console.error('Error:', err.message);
});
