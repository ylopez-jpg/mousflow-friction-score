import { spawn } from 'child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync } from 'fs';
import { join, basename } from 'path';
import sharp from 'sharp';

const SOURCE_FILE = 'last_sessions.json';
const OUTPUT_DIR = 'capturas';

// Viewports por tipo de dispositivo
const VIEWPORTS = {
  Desktop: { width: 1920, height: 1080, isMobile: false },
  Tablet:  { width: 768,  height: 1024, isMobile: true },
  Phone:   { width: 390,  height: 844,  isMobile: true },
};

function getViewport(device) {
  const d = String(device || '').toLowerCase();
  if (d.includes('phone') || d.includes('mobile') || d.includes('android') || d.includes('ios')) {
    return VIEWPORTS.Phone;
  }
  if (d.includes('tablet') || d.includes('ipad')) {
    return VIEWPORTS.Tablet;
  }
  return VIEWPORTS.Desktop;
}

function cleanUrlForFilename(url) {
  try {
    const u = new URL(url);
    let clean = u.hostname.replace(/^www\./, '') + u.pathname;
    clean = clean.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 60);
    return clean;
  } catch {
    return 'unknown';
  }
}

// Extraer URLs unicas de eventos de friccion (max 5 por sesion)
function getFrictionPageUrls(session) {
  const events = session.frictionEvents || [];
  const urls = [];

  for (const event of events) {
    const pageUrl = typeof event === 'string' ? null : event?.page;
    if (pageUrl && !urls.includes(pageUrl)) {
      urls.push(pageUrl);
    }
  }

  // Fallback: si no hay URLs en eventos, usar visitedUrls
  if (urls.length === 0) {
    const visited = session.visitedUrls || [];
    for (const url of visited) {
      if (!urls.includes(url)) urls.push(url);
    }
  }

  return urls.slice(0, 5);
}

// Ejecutar comando agent-browser y devolver stdout
function runAgentBrowser(args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';

    const proc = spawn('agent-browser', args, {
      shell: false,
      windowsHide: true,
    });

    proc.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    proc.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    const timeout = setTimeout(() => {
      proc.kill('SIGTERM');
      reject(new Error(`Timeout ejecutando agent-browser: ${args.join(' ')}`));
    }, timeoutMs);

    proc.on('close', (code) => {
      clearTimeout(timeout);
      if (code === 0 || code === null) {
        resolve(stdout.trim());
      } else {
        reject(new Error(`agent-browser exit code ${code}: ${stderr || stdout}`));
      }
    });

    proc.on('error', (err) => {
      clearTimeout(timeout);
      reject(new Error(`No se pudo ejecutar agent-browser: ${err.message}`));
    });
  });
}

// Verificar que agent-browser este instalado
async function checkAgentBrowser() {
  try {
    await runAgentBrowser(['--version'], 10000);
    return true;
  } catch {
    return false;
  }
}

// Capturar una URL con agent-browser usando batch execution
async function captureUrlWithAgentBrowser(url, viewport, userAgent) {
  const tmpFile = join(OUTPUT_DIR, `tmp_${Date.now()}.png`);
  const extraArgs = [];

  // Si es movil, emular dispositivo movil
  if (viewport.isMobile) {
    extraArgs.push('--args', `--window-size=${viewport.width},${viewport.height}`);
  }

  if (userAgent) {
    extraArgs.push('--user-agent', userAgent);
  }

  try {
    // Usar batch para open + screenshot + close en un solo comando
    const result = await runAgentBrowser([
      'batch',
      `--bail`,
      ...extraArgs,
      `open ${url}`,
      `wait --load networkidle`,
      `screenshot ${tmpFile}`,
      `close`
    ], 45000);

    // Verificar que el archivo exista
    if (!existsSync(tmpFile)) {
      // Intentar leer stdout para encontrar path alternativo
      const lines = result.split('\n');
      for (const line of lines) {
        const match = line.match(/Screenshot saved to (.+)/);
        if (match) {
          const altPath = match[1].trim();
          if (existsSync(altPath)) {
            const buf = readFileSync(altPath);
            unlinkSync(altPath);
            return buf;
          }
        }
      }
      return null;
    }

    const buffer = readFileSync(tmpFile);
    unlinkSync(tmpFile);
    return buffer;
  } catch (err) {
    // Limpiar tmpFile si existe
    if (existsSync(tmpFile)) {
      try { unlinkSync(tmpFile); } catch {}
    }
    console.error(`      error agent-browser: ${err.message}`);
    return null;
  }
}

// Recortar espacio vacio alrededor del contenido movil
async function cropMobileScreenshot(buffer, viewport) {
  try {
    const metadata = await sharp(buffer).metadata();

    if (metadata.width > viewport.width * 1.5) {
      const cropWidth = viewport.width;
      const cropHeight = Math.min(metadata.height, viewport.height);
      const left = Math.floor((metadata.width - cropWidth) / 2);
      const top = Math.floor((metadata.height - cropHeight) / 2);

      return await sharp(buffer)
        .extract({ left, top, width: cropWidth, height: cropHeight })
        .toBuffer();
    }

    if (metadata.height > viewport.height * 1.5) {
      return await sharp(buffer)
        .extract({ left: 0, top: 0, width: metadata.width, height: viewport.height })
        .toBuffer();
    }

    return buffer;
  } catch (err) {
    console.error('      Crop error:', err.message);
    return buffer;
  }
}

// Stitch horizontal de multiples screenshots en un unico collage PNG
async function createCollage(buffers, sessionId) {
  if (buffers.length === 0) return null;

  const images = [];
  let totalWidth = 0;
  let maxHeight = 0;

  for (const buffer of buffers) {
    const metadata = await sharp(buffer).metadata();
    images.push({ buffer, width: metadata.width, height: metadata.height });
    totalWidth += metadata.width;
    maxHeight = Math.max(maxHeight, metadata.height);
  }

  const padding = 4;
  totalWidth += padding * (images.length - 1);

  const canvas = sharp({
    create: {
      width: totalWidth,
      height: maxHeight,
      channels: 4,
      background: { r: 240, g: 240, b: 240, alpha: 1 }
    }
  });

  const composites = [];
  let currentX = 0;

  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    composites.push({
      input: img.buffer,
      left: currentX,
      top: Math.floor((maxHeight - img.height) / 2)
    });
    currentX += img.width + padding;
  }

  const collageBuffer = await canvas.composite(composites).png().toBuffer();

  const filename = `${sessionId}_friction_collage.png`;
  const outputPath = join(OUTPUT_DIR, filename);
  await sharp(collageBuffer).toFile(outputPath);

  return { path: outputPath, width: totalWidth, height: maxHeight, pageCount: images.length };
}

// Procesar una sesion: capturar URLs de friccion -> crop -> stitch -> collage unico
async function processSession(session, index, total) {
  const sid = session.sessionId || `idx-${index}`;
  const device = session.device || 'Desktop';
  const urls = getFrictionPageUrls(session);

  if (urls.length === 0) {
    console.log(`  [${index + 1}/${total}] ${sid}: Sin URLs de friccion`);
    return null;
  }

  console.log(`\n  [${index + 1}/${total}] ${sid} (${device})`);
  console.log(`      ${urls.length} pagina(s) con eventos de friccion detectados`);

  const viewport = getViewport(device);
  const userAgent = session.browser
    ? `Mozilla/5.0 (${session.os || 'Windows'}; ${device}) AppleWebKit/537.36 Chrome/147.0.0.0`
    : undefined;

  const buffers = [];
  for (const url of urls) {
    console.log(`      -> ${cleanUrlForFilename(url)}`);
    const screenshot = await captureUrlWithAgentBrowser(url, viewport, userAgent);
    if (screenshot) {
      const cropped = viewport.isMobile
        ? await cropMobileScreenshot(screenshot, viewport)
        : screenshot;
      buffers.push(cropped);
    }
  }

  if (buffers.length === 0) {
    console.log(`      X Ninguna captura exitosa`);
    return null;
  }

  console.log(`      -> Uniendo ${buffers.length} captura(s) en collage...`);
  const collage = await createCollage(buffers, sid);

  console.log(`      OK Collage: ${collage.path}`);
  console.log(`        Dimensiones: ${collage.width}x${collage.height} px (${collage.pageCount} pantallas)`);

  return {
    sessionId: sid,
    device,
    os: session.os || '',
    browser: session.browser || '',
    pagesCaptured: buffers.length,
    collagePath: collage.path,
    collageWidth: collage.width,
    collageHeight: collage.height,
    urls,
    frictionScore: session.frictionScore ?? 0,
    frictionEvents: session.frictionEvents || [],
    tags: session.tags || [],
  };
}

async function main() {
  console.log('='.repeat(60));
  console.log('Captura de Screenshots - Agent Browser (Vercel)');
  console.log('  Estrategia: agent-browser CLI + daemon persistente');
  console.log('='.repeat(60));

  // Verificar que agent-browser este instalado
  const hasAgentBrowser = await checkAgentBrowser();
  if (!hasAgentBrowser) {
    console.error('\nError: agent-browser no esta instalado.');
    console.error('Instalalo con:');
    console.error('  npm install -g agent-browser');
    console.error('  agent-browser install');
    process.exit(1);
  }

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

  console.log(`\nSesiones a procesar: ${sessions.length}\n`);

  const results = [];
  const errors = [];

  for (let i = 0; i < sessions.length; i++) {
    try {
      const result = await processSession(sessions[i], i, sessions.length);
      if (result) results.push(result);
      else errors.push({ sessionId: sessions[i].sessionId, reason: 'Sin capturas' });
    } catch (err) {
      console.error(`  [ERROR] Session ${sessions[i].sessionId}: ${err.message}`);
      errors.push({ sessionId: sessions[i].sessionId, error: err.message });
    }

    // Pausa entre sesiones para no saturar
    if (i < sessions.length - 1) {
      await new Promise(r => setTimeout(r, 500));
    }
  }

  const META_FILE = join(OUTPUT_DIR, 'capturas_metadata.json');
  const meta = {
    generatedAt: new Date().toISOString(),
    engine: 'agent-browser',
    totalSessions: sessions.length,
    collagesCreated: results.length,
    errors: errors.length,
    captures: results,
    errorLog: errors,
  };

  writeFileSync(META_FILE, JSON.stringify(meta, null, 2));

  console.log('\n' + '='.repeat(60));
  console.log('Resumen');
  console.log('='.repeat(60));
  console.log(`Collages creados: ${results.length}`);
  console.log(`Errores:          ${errors.length}`);
  console.log(`Directorio:       ${OUTPUT_DIR}/`);
  console.log(`Metadata:         ${META_FILE}`);
  console.log('='.repeat(60));
}

main().catch(err => {
  console.error('Error fatal:', err.message);
  process.exit(1);
});
