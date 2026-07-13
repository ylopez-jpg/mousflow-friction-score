import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';
const WEBSITE_ID = '24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19';
const TOP_SESSION_ID = 'd18328052155ded0da0929545f43966f';
const PLAYBACK_URL = `https://us.mouseflow.com/websites/${WEBSITE_ID}/recordings/${TOP_SESSION_ID}/play`;

async function main() {
  console.log('=== PASO 4: Abrir grabación con mayor fricción ===\n');
  console.log('Session ID:', TOP_SESSION_ID);
  console.log('Friction Score: 4');
  console.log('Tags: form-interact, bounce, speed-browsing, dead-click, submit');
  console.log('');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());
  console.log('Navegando al reproductor...');

  await page.goto(PLAYBACK_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(5000);

  console.log('URL después:', page.url());
  console.log('Título:', await page.title());

  // Screenshot del reproductor
  const screenshot = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/step4_recording_player.png', screenshot);
  console.log('\nScreenshot: capturas/step4_recording_player.png');

  await browser.close();
  console.log('\n=== GRABACIÓN ABIERTA - Revisa tu navegador ===');
}

main().catch(err => {
  console.error('Error:', err.message);
});
