import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';
const TOP_SESSION_ID = 'd18328052155ded0da0929545f43966f';
// URL correcta según los datos de la API
const PLAYBACK_URL = `https://app.mouseflow.com/websites/24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19/recordings/${TOP_SESSION_ID}/play`;

async function main() {
  console.log('=== NAVEGANDO A SESIÓN CON MAYOR FRICCIÓN ===\n');
  console.log('Session ID:', TOP_SESSION_ID);
  console.log('Friction Score: 4');
  console.log('URL:', PLAYBACK_URL);
  console.log('');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual antes:', page.url());
  console.log('Navegando...');

  // Usar domcontentloaded en vez de networkidle para evitar timeout
  await page.goto(PLAYBACK_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(5000);

  console.log('URL actual después:', page.url());
  console.log('Título:', await page.title());

  // Screenshot
  const screenshot = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/top_session_player.png', screenshot);
  console.log('\nScreenshot guardado: capturas/top_session_player.png');

  await browser.close();
  console.log('\n=== LISTO ===');
}

main().catch(err => {
  console.error('Error:', err.message);
});
