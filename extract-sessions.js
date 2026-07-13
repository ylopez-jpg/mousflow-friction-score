import { chromium } from 'playwright';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('Conectando a Chrome...');
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());
  console.log('Esperando tabla de grabaciones...');
  await page.waitForTimeout(3000);

  // Intentar extraer datos de la tabla de grabaciones
  const sessions = await page.evaluate(() => {
    const rows = document.querySelectorAll('table tbody tr, .recordings-list tr, [class*="recording"]');
    const data = [];
    rows.forEach(row => {
      const cells = row.querySelectorAll('td');
      if (cells.length >= 3) {
        data.push({
          id: cells[0]?.textContent?.trim() || '',
          score: cells[1]?.textContent?.trim() || '',
          duration: cells[2]?.textContent?.trim() || '',
          pages: cells[3]?.textContent?.trim() || '',
          tags: cells[4]?.textContent?.trim() || '',
          device: cells[5]?.textContent?.trim() || '',
          date: cells[6]?.textContent?.trim() || '',
          raw: row.textContent?.substring(0, 200)
        });
      }
    });
    return data;
  });

  console.log('\n=== SESIONES ENCONTRADAS ===\n');
  console.log('Total filas:', sessions.length);
  sessions.slice(0, 10).forEach((s, i) => {
    console.log(`${i + 1}. Score: ${s.score} | Dur: ${s.duration} | Págs: ${s.pages} | Tags: ${s.tags} | Device: ${s.device}`);
    console.log(`   ID: ${s.id}`);
  });

  // Tomar screenshot
  const screenshot = await page.screenshot({ type: 'png', fullPage: true });
  const fs = await import('fs');
  fs.writeFileSync('capturas/recorded_sessions_table.png', screenshot);
  console.log('\nScreenshot guardado: capturas/recorded_sessions_table.png');

  await browser.close();
}

main().catch(err => {
  console.error('Error:', err.message);
});
