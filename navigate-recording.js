import { chromium } from 'playwright';
import { join } from 'path';
import { homedir } from 'os';

const USER_DATA_DIR = join(homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'User Data');
const PLAYBACK_URL = 'https://app.mouseflow.com/websites/24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19/recordings/d18328052155ded0da0929545f43966f/play';

async function main() {
  console.log('Conectando a Chrome con perfil del usuario...');

  try {
    const context = await chromium.launchPersistentContext(USER_DATA_DIR, {
      headless: false,
      args: ['--start-maximized'],
    });

    const page = context.pages()[0] || await context.newPage();
    console.log('Navegando a la grabación con mayor friction score...');
    await page.goto(PLAYBACK_URL, { waitUntil: 'networkidle', timeout: 30000 });

    console.log('Grabación abierta.');
    console.log('URL:', page.url());
    console.log('Presiona Ctrl+C para cerrar.');

    await new Promise(() => {});
  } catch (err) {
    console.error('Error al conectar a Chrome:', err.message);
    console.log('\nChrome está abierto con otro perfil. Intentando con CDP...');
    process.exit(1);
  }
}

main().catch(console.error);
