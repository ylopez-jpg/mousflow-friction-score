import { chromium } from 'playwright';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';

const SOURCE_FILE = 'last_sessions.json';
const OUTPUT_DIR = 'capturas';
const META_FILE = join(OUTPUT_DIR, 'capturas_metadata.json');

// Viewports por tipo de dispositivo
const VIEWPORTS = {
  Desktop: { width: 1920, height: 1080 },
  Tablet:  { width: 768,  height: 1024 },
  Phone:   { width: 390,  height: 844 },
};

function getViewport(device) {
  const d = String(device || '').toLowerCase();
  if (d.includes('phone') || d.includes('mobile')) return VIEWPORTS.Phone;
  if (d.includes('tablet')) return VIEWPORTS.Tablet;
  return VIEWPORTS.Desktop;
}

function cleanUrlForFilename(url) {
  try {
    const u = new URL(url);
    // Solo dominio + path, sin query string
    let clean = u.hostname.replace(/^www\./, '') + u.pathname;
    clean = clean.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 60);
    return clean;
  } catch {
    return 'unknown';
  }
}

async function captureSession(session, index, total) {
  const sid = session.sessionId || `idx-${index}`;
  const device = session.device || 'Desktop';
  const urls = session.visitedUrls || [];

  if (urls.length === 0) {
    console.log(`  [${index + 1}/${total}] ${sid}: Sin URLs disponibles`);
    return null;
  }

  // Tomar la primera URL como representativa
  const targetUrl = urls[0];
  const cleanName = cleanUrlForFilename(targetUrl);
  const filename = `${sid}_${cleanName}.png`;
  const outputPath = join(OUTPUT_DIR, filename);

  console.log(`  [${index + 1}/${total}] ${sid} (${device}) → ${targetUrl.substring(0, 80)}...`);

  const viewport = getViewport(device);
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({
      viewport,
      userAgent: session.browser
        ? `Mozilla/5.0 (${session.os || 'Windows'}; ${device}) AppleWebKit/537.36 Chrome/147.0.0.0`
        : undefined,
    });

    const page = await context.newPage();

    // Navegar con timeout generoso
    await page.goto(targetUrl, {
      waitUntil: 'networkidle',
      timeout: 30000,
    });

    // Esperar un poco para que se renderice contenido dinámico
    await page.waitForTimeout(2000);

    // Captura de pantalla completa
    await page.screenshot({ path: outputPath, fullPage: true });

    console.log(`    ✓ Guardado: ${filename}`);

    return {
      sessionId: sid,
      device,
      os: session.os || '',
      browser: session.browser || '',
      url: targetUrl,
      screenshot: outputPath,
      viewport,
      frictionScore: session.frictionScore ?? 0,
      frictionEvents: session.frictionEvents || [],
      tags: session.tags || [],
      pagesCount: session.pagesCount ?? 0,
    };
  } catch (err) {
    console.log(`    ✗ Error: ${err.message}`);
    return {
      sessionId: sid,
      error: err.message,
      url: targetUrl,
    };
  } finally {
    await browser.close();
  }
}

async function main() {
  console.log('='.repeat(60));
  console.log('Captura de pantalla sintética - Playwright');
  console.log('='.repeat(60));

  if (!existsSync(SOURCE_FILE)) {
    console.error(`Error: No existe ${SOURCE_FILE}`);
    console.error('Ejecuta primero: npm run filter:friction');
    process.exit(1);
  }

  const data = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
  const sessions = data.sessions || [];

  if (sessions.length === 0) {
    console.error('Error: No hay sesiones para procesar.');
    process.exit(1);
  }

  mkdirSync(OUTPUT_DIR, { recursive: true });

  console.log(`\nSesiones a procesar: ${sessions.length}`);
  console.log(`Salida: ${OUTPUT_DIR}/\n`);

  const results = [];
  const errors = [];

  for (let i = 0; i < sessions.length; i++) {
    const result = await captureSession(sessions[i], i, sessions.length);
    if (result) {
      if (result.error) errors.push(result);
      else results.push(result);
    }

    // Pequeña pausa entre capturas
    if (i < sessions.length - 1) {
      await new Promise(r => setTimeout(r, 500));
    }
  }

  const meta = {
    generatedAt: new Date().toISOString(),
    totalSessions: sessions.length,
    captured: results.length,
    errors: errors.length,
    captures: results,
    errorLog: errors,
  };

  writeFileSync(META_FILE, JSON.stringify(meta, null, 2));

  console.log('\n' + '='.repeat(60));
  console.log('Resumen');
  console.log('='.repeat(60));
  console.log(`Capturas exitosas: ${results.length}`);
  console.log(`Errores:           ${errors.length}`);
  console.log(`Metadata:          ${META_FILE}`);
  console.log('='.repeat(60));
}

main().catch(err => {
  console.error('Error fatal:', err.message);
  process.exit(1);
});
