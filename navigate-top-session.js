import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';
const TOP_SESSION_ID = 'd18328052155ded0da0929545f43966f';
const PLAYBACK_URL = `https://us.mouseflow.com/websites/24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19/recordings/${TOP_SESSION_ID}/play`;

async function main() {
  console.log('=== NAVEGANDO A SESIÓN CON MAYOR FRICCIÓN ===\n');
  console.log('Session ID:', TOP_SESSION_ID);
  console.log('Friction Score: 4');
  console.log('Tags: form-interact, bounce, speed-browsing, dead-click, submit');
  console.log('');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('Navegando al reproductor...');
  await page.goto(PLAYBACK_URL, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(5000);

  console.log('URL actual:', page.url());
  console.log('Título:', await page.title());

  // Tomar screenshot del reproductor
  const screenshot = await page.screenshot({ type: 'png' });
  writeFileSync('capturas/top_session_player.png', screenshot);
  console.log('\nScreenshot guardado: capturas/top_session_player.png');

  // Extraer info del reproductor (páginas visitadas, etc.)
  const playerInfo = await page.evaluate(() => {
    const pageList = document.querySelectorAll('[class*="page"], [class*="step"]');
    const currentTime = document.querySelector('[class*="time"], [class*="progress"]');
    const playBtn = document.querySelector('[class*="play"], button[title*="play" i]');

    return {
      pagesFound: pageList.length,
      currentTimeText: currentTime?.textContent?.trim() || '',
      hasPlayButton: !!playBtn,
      pageTitle: document.title
    };
  });

  console.log('\n=== INFO DEL REPRODUCTOR ===');
  console.log('Páginas encontradas:', playerInfo.pagesFound);
  console.log('Tiempo actual:', playerInfo.currentTimeText || 'N/A');
  console.log('Botón play:', playerInfo.hasPlayButton ? 'Sí' : 'No');

  await browser.close();
  console.log('\n=== LISTO - Revisa tu navegador ===');
}

main().catch(err => {
  console.error('Error:', err.message);
});
