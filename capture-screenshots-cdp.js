import { chromium } from 'playwright';
import sharp from 'sharp';
import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, resolve } from 'path';

dotenv.config();

// ─── Configuration ───────────────────────────────────────────────
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID;
const CDP_URL = process.env.CDP_URL || 'http://localhost:9222';
const OUTPUT_DIR = 'capturas';
const SOURCE_FILE = 'last_sessions.json';

// Viewports
const VIEWPORTS = {
  Desktop: { width: 1920, height: 1080, isMobile: false },
  Tablet:  { width: 768,  height: 1024, isMobile: true },
  Phone:   { width: 390,  height: 844,  isMobile: true },
};

function getViewport(device) {
  const d = String(device || '').toLowerCase();
  if (d.includes('phone') || d.includes('mobile') || d.includes('android') || d.includes('ios')) return VIEWPORTS.Phone;
  if (d.includes('tablet') || d.includes('ipad')) return VIEWPORTS.Tablet;
  return VIEWPORTS.Desktop;
}

// ─── Validation ──────────────────────────────────────────────────
function validateEnv() {
  const required = { MOUSEFLOW_WEBSITE_ID: WEBSITE_ID };
  const missing = Object.entries(required).filter(([_, v]) => !v).map(([k]) => k);
  if (missing.length) {
    console.error('Error: faltan variables en .env:', missing.join(', '));
    process.exit(1);
  }
}

// ─── Calcular timestamps de fricción ────────────────────────────
function getFrictionTimestamps(session) {
  const raw = session.raw || {};
  const pageViews = raw.pageViews || [];
  const sessionStart = raw.created ? new Date(raw.created).getTime() : 0;
  const duration = raw.duration || session.duration || 0;
  const events = session.frictionEvents || [];

  const timestamps = [];
  for (const event of events) {
    if (typeof event === 'string') continue;
    const eventPage = event.page || event.url || '';
    if (!eventPage) continue;

    const pageView = pageViews.find(pv =>
      pv.uri === eventPage ||
      pv.websitePage === eventPage ||
      eventPage.includes(pv.websitePage) ||
      (pv.uri && pv.uri.includes(eventPage))
    );

    if (pageView && pageView.startTime) {
      const eventTime = new Date(pageView.startTime).getTime() - sessionStart;
      if (eventTime > 0 && eventTime < duration) {
        timestamps.push({ time: eventTime, type: event.type || 'unknown', page: eventPage });
      }
    }
  }

  timestamps.sort((a, b) => a.time - b.time);
  const unique = [];
  for (const t of timestamps) {
    if (unique.length === 0 || t.time - unique[unique.length - 1].time > 3000) unique.push(t);
  }
  return unique.slice(0, 3);
}

// ─── Navegar en el replayer ─────────────────────────────────────
async function seekToTimestamp(page, timestampMs, durationMs) {
  if (!durationMs || durationMs <= 0) return;
  const percent = Math.min(Math.max(timestampMs / durationMs, 0), 1);

  try {
    await page.evaluate((ts) => {
      const win = window;
      if (win.__mfReplayer && win.__mfReplayer.seek) win.__mfReplayer.seek(ts);
      if (win.mfPlayer && win.mfPlayer.seek) win.mfPlayer.seek(ts);
      if (win.MFPlayer && win.MFPlayer.seek) win.MFPlayer.seek(ts);
      if (win.mouseflow && win.mouseflow.player && win.mouseflow.player.seek) win.mouseflow.player.seek(ts);
    }, timestampMs);

    await page.waitForTimeout(500);

    const timelineSelectors = [
      '.mf-timeline', '.mf-progress', '[class*="timeline"]', '[class*="progress"]',
      '.timeline-container', '.scrubber', '.playback-bar', '.time-bar',
    ];

    for (const selector of timelineSelectors) {
      const el = await page.$(selector);
      if (el) {
        const box = await el.boundingBox();
        if (box && box.width > 0) {
          await page.mouse.click(box.x + box.width * percent, box.y + box.height / 2);
          break;
        }
      }
    }

    await page.waitForTimeout(2000);
  } catch { /* ignore */ }
}

// ─── Crear collage ────────────────────────────────────────────────
async function createCollage(buffers, sessionId, device) {
  if (buffers.length === 0) return null;

  const isMobile = String(device || '').toLowerCase().includes('phone') ||
                   String(device || '').toLowerCase().includes('mobile');

  const images = [];
  for (const buffer of buffers) {
    const metadata = await sharp(buffer).metadata();
    images.push({ buffer, width: metadata.width, height: metadata.height });
  }

  const padding = 8;

  if (isMobile) {
    // Collage vertical para móvil
    const totalWidth = Math.max(...images.map(i => i.width));
    const totalHeight = images.reduce((sum, i) => sum + i.height, 0) + padding * (images.length - 1);

    const canvas = sharp({
      create: { width: totalWidth, height: totalHeight, channels: 4, background: { r: 240, g: 240, b: 240, alpha: 1 } }
    });

    const composites = [];
    let currentY = 0;
    for (const img of images) {
      composites.push({ input: img.buffer, left: Math.floor((totalWidth - img.width) / 2), top: currentY });
      currentY += img.height + padding;
    }

    const collageBuffer = await canvas.composite(composites).png().toBuffer();
    const shortId = String(sessionId).slice(-5);
    const filename = `MF_collage_${shortId}.png`;
    const dateStr = new Date().toISOString().split('T')[0];
    const downloadsDir = join(process.env.USERPROFILE || process.env.HOME || '', 'Downloads', `Mouseflow_Capturas_${dateStr}`);
    if (!existsSync(downloadsDir)) {
      mkdirSync(downloadsDir, { recursive: true });
    }
    const outputPath = join(downloadsDir, filename);
    await sharp(collageBuffer).toFile(outputPath);
    return { path: outputPath, width: totalWidth, height: totalHeight, pageCount: images.length };
  } else {
    // Collage horizontal para desktop
    const totalWidth = images.reduce((sum, i) => sum + i.width, 0) + padding * (images.length - 1);
    const totalHeight = Math.max(...images.map(i => i.height));

    const canvas = sharp({
      create: { width: totalWidth, height: totalHeight, channels: 4, background: { r: 240, g: 240, b: 240, alpha: 1 } }
    });

    const composites = [];
    let currentX = 0;
    for (const img of images) {
      composites.push({ input: img.buffer, left: currentX, top: Math.floor((totalHeight - img.height) / 2) });
      currentX += img.width + padding;
    }

    const collageBuffer = await canvas.composite(composites).png().toBuffer();
    const shortId = String(sessionId).slice(-5);
    const filename = `MF_collage_${shortId}.png`;
    const dateStr = new Date().toISOString().split('T')[0];
    const downloadsDir = join(process.env.USERPROFILE || process.env.HOME || '', 'Downloads', `Mouseflow_Capturas_${dateStr}`);
    if (!existsSync(downloadsDir)) {
      mkdirSync(downloadsDir, { recursive: true });
    }
    const outputPath = join(downloadsDir, filename);
    await sharp(collageBuffer).toFile(outputPath);
    return { path: outputPath, width: totalWidth, height: totalHeight, pageCount: images.length };
  }
}

// ─── Capture Recording Screenshots (CDP) ─────────────────────────
async function captureRecording(page, session, index, total) {
  const sid = session.sessionId || `idx-${index}`;
  const recordingUrl = session.recordingUrl || session.mediaUrl || session.playbackUrl;
  const device = session.device || 'Desktop';
  const duration = session.duration || 0;

  if (!recordingUrl) {
    console.log(`  [${index + 1}/${total}] ${sid}: Sin recordingUrl`);
    return null;
  }

  console.log(`\n  [${index + 1}/${total}] ${sid} (${device})`);
  console.log(`      URL: ${recordingUrl.substring(0, 80)}...`);

  // Calcular timestamps de fricción
  const eventTimestamps = getFrictionTimestamps(session);
  if (eventTimestamps.length > 0) {
    console.log(`      ${eventTimestamps.length} evento(s) de friccion detectado(s):`);
    for (const ev of eventTimestamps) {
      console.log(`        -> ${ev.type} @ ${Math.round(ev.time / 1000)}s`);
    }
  } else {
    console.log('      Sin timestamps de friccion, usando momentos del playback');
  }

  try {
    // Navegar a la grabación en el replayer
    await page.goto(recordingUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(6000); // Esperar que cargue el replayer

    // Intentar iniciar reproducción
    const playSelectors = ['button[class*="play"]', '[class*="play-button"]', '.mf-play', 'video'];
    for (const sel of playSelectors) {
      const btn = await page.$(sel);
      if (btn) { await btn.click().catch(() => {}); break; }
    }
    await page.waitForTimeout(2000);

    const screenshots = [];
    const labels = [];

    if (eventTimestamps.length > 0) {
      const mainEvent = eventTimestamps[0];
      const eventTime = mainEvent.time;

      // Antes (5s antes)
      const beforeTime = Math.max(eventTime - 5000, 0);
      await seekToTimestamp(page, beforeTime, duration);
      await page.waitForTimeout(2000);
      screenshots.push(await page.screenshot({ type: 'png', fullPage: false }));
      labels.push(`antes_${Math.round(beforeTime / 1000)}s`);

      // Durante (en el evento)
      await seekToTimestamp(page, eventTime, duration);
      await page.waitForTimeout(2000);
      screenshots.push(await page.screenshot({ type: 'png', fullPage: false }));
      labels.push(`durante_${Math.round(eventTime / 1000)}s_${mainEvent.type}`);

      // Después (5s después)
      const afterTime = Math.min(eventTime + 5000, duration);
      await seekToTimestamp(page, afterTime, duration);
      await page.waitForTimeout(2000);
      screenshots.push(await page.screenshot({ type: 'png', fullPage: false }));
      labels.push(`despues_${Math.round(afterTime / 1000)}s`);
    } else {
      const delays = [0, Math.floor(duration / 3), Math.floor(duration * 2 / 3)];
      for (let i = 0; i < delays.length; i++) {
        await seekToTimestamp(page, delays[i], duration);
        await page.waitForTimeout(2000);
        screenshots.push(await page.screenshot({ type: 'png', fullPage: false }));
        labels.push(`momento${i + 1}_${Math.round(delays[i] / 1000)}s`);
      }
    }

    if (screenshots.length === 0) {
      console.log('      X No se pudieron capturar screenshots');
      return null;
    }

    // Crear collage
    console.log(`      -> Creando collage con ${screenshots.length} captura(s)...`);
    const collage = await createCollage(screenshots, sid, device);

    console.log(`      OK Collage: ${collage.path}`);
    console.log(`        Dimensiones: ${collage.width}x${collage.height} px (${collage.pageCount} frames)`);

    return {
      sessionId: sid,
      device,
      os: session.os || '',
      browser: session.browser || '',
      screenshotsCount: screenshots.length,
      collagePath: collage.path,
      collageWidth: collage.width,
      collageHeight: collage.height,
      url: recordingUrl,
      recordingUrl,
      frictionScore: session.frictionScore ?? 0,
      frictionEvents: session.frictionEvents || [],
      eventTimestamps: eventTimestamps.map(e => ({ time: e.time, type: e.type, page: e.page })),
      screenshotLabels: labels,
      tags: session.tags || [],
      pagesCount: session.pagesCount ?? 0,
      viewport: getViewport(device),
    };

  } catch (err) {
    console.error(`      X Error: ${err.message}`);
    return null;
  }
}

// ─── Main CDP ────────────────────────────────────────────────────
async function main() {
  console.log('='.repeat(60));
  console.log('Captura de Grabaciones Mouseflow via CDP');
  console.log('  Estrategia: Chrome Abierto + Replayer + Screenshots + Collage');
  console.log('='.repeat(60));

  validateEnv();

  if (!existsSync(SOURCE_FILE)) {
    console.error(`Error: No existe ${SOURCE_FILE}`);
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
  console.log(`CDP URL: ${CDP_URL}`);
  console.log(`Output: ${resolve(OUTPUT_DIR)}/`);

  console.log('\n[Browser] Conectando a Chrome via CDP...');
  let browser;
  try {
    browser = await chromium.connectOverCDP(CDP_URL);
    console.log('[Browser] Conectado.');
  } catch (err) {
    console.error('\n[ERROR] No se pudo conectar a Chrome via CDP.');
    console.error('        Asegurate de tener Chrome abierto con:');
    console.error('        --remote-debugging-port=9222');
    console.error('');
    console.error('        En Windows (PowerShell):');
    console.error('        start chrome --remote-debugging-port=9222');
    console.error('');
    console.error('        En Windows (CMD):');
    console.error('        start chrome --remote-debugging-port=9222');
    console.error('');
    console.error('        En Mac/Linux:');
    console.error('        /Applications/Google\\ Chrome.app/Contents/MacOS/Google\\ Chrome --remote-debugging-port=9222');
    console.error('');
    console.error('Luego inicia sesion en Mouseflow y vuelve a ejecutar este script.');
    process.exit(1);
  }

  try {
    // Usar el primer contexto y página existente
    const context = browser.contexts()[0];
    const page = context.pages()[0] || await context.newPage();

    const results = [];
    const errors = [];

    for (let i = 0; i < sessions.length; i++) {
      const result = await captureRecording(page, sessions[i], i, sessions.length);
      if (result) results.push(result);
      else errors.push({ sessionId: sessions[i].sessionId, reason: 'Sin capturas' });

      if (i < sessions.length - 1) {
        await new Promise(r => setTimeout(r, 2000));
      }
    }

    // Guardar metadata
    const META_FILE = join(OUTPUT_DIR, 'capturas_metadata.json');
    const meta = {
      generatedAt: new Date().toISOString(),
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
    console.log(`Directorio:       ${resolve(OUTPUT_DIR)}/`);
    console.log(`Metadata:         ${META_FILE}`);
    console.log('='.repeat(60));

  } catch (err) {
    console.error('\n[ERROR] Error durante la captura:', err.message);
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error('\nError fatal:', err.message);
  process.exit(1);
});
