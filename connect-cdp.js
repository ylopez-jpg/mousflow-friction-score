import { chromium } from 'playwright';

const CDP_URL = 'http://localhost:9222';
const PLAYBACK_URL = 'https://app.mouseflow.com/websites/24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19/recordings/d18328052155ded0da0929545f43966f/play';

async function main() {
  console.log('Conectando a Chrome via CDP...');

  const browser = await chromium.connectOverCDP(CDP_URL);
  console.log('Conectado. Páginas existentes:', browser.contexts().length);

  // Usar el contexto default
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('Navegando a la grabación con mayor friction score...');
  console.log('Session ID: d18328052155ded0da0929545f43966f');
  console.log('Friction Score: 4');
  console.log('Tags: form-interact, bounce, speed-browsing, dead-click, submit');
  console.log('');

  await page.goto(PLAYBACK_URL, { waitUntil: 'networkidle', timeout: 60000 });

  console.log('URL actual:', page.url());
  console.log('');

  // Esperar a que el reproductor cargue
  await page.waitForTimeout(5000);

  // Tomar screenshot inicial
  const screenshot = await page.screenshot({ type: 'png' });
  const fs = await import('fs');
  const path = await import('path');
  const outputPath = path.join(process.cwd(), 'capturas', 'recording_screenshot.png');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, screenshot);
  console.log('Screenshot guardado:', outputPath);

  console.log('');
  console.log('Chrome está controlado remotamente.');
  console.log('Cuando termines de revisar la grabación, presiona Ctrl+C.');

  await new Promise(() => {});
}

main().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
