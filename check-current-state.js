import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';

async function main() {
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  const url = page.url();
  const title = await page.title();

  console.log('=== ESTADO ACTUAL DEL NAVEGADOR ===');
  console.log('URL:', url);
  console.log('Título:', title);
  console.log('');

  // Buscar elementos clave para saber dónde estamos
  const hasSidebar = await page.$('text=Session Replay') !== null;
  const hasTable = await page.$('table') !== null;
  const hasRecordingList = await page.$('text=Recorded Sessions') !== null;
  const hasWOOW = await page.$('text=WOOW') !== null;
  const hasManageSites = await page.$('text=Manage My Sites') !== null;

  console.log('Página detectada:');
  console.log('  - Tiene sidebar Session Replay:', hasSidebar);
  console.log('  - Tiene tabla:', hasTable);
  console.log('  - Muestra Recorded Sessions:', hasRecordingList);
  console.log('  - Muestra WOOW:', hasWOOW);
  console.log('  - Manage My Sites:', hasManageSites);

  // Screenshot
  const screenshot = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/current_state.png', screenshot);
  console.log('\nScreenshot: capturas/current_state.png');

  await browser.close();
}

main().catch(console.error);
