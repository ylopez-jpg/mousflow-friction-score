import { chromium } from 'playwright';

const CDP_URL = 'http://localhost:9222';

async function main() {
  try {
    const browser = await chromium.connectOverCDP(CDP_URL);
    const context = browser.contexts()[0];
    const page = context.pages()[0];

    const url = page.url();
    const title = await page.title().catch(() => 'N/A');

    console.log('URL actual:', url);
    console.log('Título:', title);

    // Tomar screenshot actual
    const screenshot = await page.screenshot({ type: 'png' });
    const fs = await import('fs');
    const outputPath = 'capturas/recording_current.png';
    fs.mkdirSync('capturas', { recursive: true });
    fs.writeFileSync(outputPath, screenshot);
    console.log('Screenshot actual guardado:', outputPath, '-', screenshot.length, 'bytes');

    // Detectar si ya está logueado (en dashboard o en reproductor)
    if (url.includes('/dashboard') || url.includes('/play') || url.includes('/recordings')) {
      console.log('ESTADO: Logueado en Mouseflow');
    } else if (url.includes('/sign-in') || url.includes('/login')) {
      console.log('ESTADO: En página de login');
    } else {
      console.log('ESTADO: Otra página');
    }

    await browser.disconnect();
  } catch (err) {
    console.error('Error:', err.message);
    console.log('Chrome/CDP no disponible. Necesitas reabrir Chrome.');
  }
}

main();
