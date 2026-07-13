import { chromium } from 'playwright';

const MOUSEFLOW_URL = 'https://app.mouseflow.com';

async function main() {
  console.log('Abriendo navegador...');

  const browser = await chromium.launch({
    headless: false,
    args: ['--start-maximized'],
  });

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
  });

  const page = await context.newPage();

  console.log(`Navegando a ${MOUSEFLOW_URL}...`);
  await page.goto(MOUSEFLOW_URL, { waitUntil: 'networkidle' });

  console.log('Navegador abierto. Logueate manualmente en Mouseflow.');
  console.log('Presiona Ctrl+C en esta terminal cuando termines.');

  // Mantener el proceso vivo
  await new Promise(() => {});
}

main().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
