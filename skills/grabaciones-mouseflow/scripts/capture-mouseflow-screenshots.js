import { chromium } from 'playwright';
import sharp from 'sharp';
import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, resolve } from 'path';

dotenv.config();

// ─── Configuration ───────────────────────────────────────────────
const EMAIL      = process.env.MOUSEFLOW_EMAIL;
const API_KEY    = process.env.MOUSEFLOW_API_KEY;
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID;
const HEADLESS   = process.env.HEADLESS !== 'false';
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
  const required = { MOUSEFLOW_EMAIL: EMAIL, MOUSEFLOW_API_KEY: API_KEY, MOUSEFLOW_WEBSITE_ID: WEBSITE_ID };
  const missing = Object.entries(required).filter(([_, v]) => !v).map(([k]) => k);
  if (missing.length) {
    console.error('Error: faltan variables en .env:', missing.join(', '));
    console.error('Nota: Se requiere MOUSEFLOW_API_KEY (no la contraseña web).');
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

// ─── Auth via HTTP Basic Auth (API Key) ──────────────────────────
async function getAuthenticatedContext(browser) {
  console.log('\n[Auth] Creando contexto con HTTP Basic Auth (email + API Key)...');
  const context = await browser.newContext({
    httpCredentials: {
      username: EMAIL,
      password: API_KEY,
    }
  });
  const page = await context.newPage();
  console.log('[Auth] Contexto listo. Navegando directo a grabaciones...');
  return { context, page };
}

async function seekToTimestamp(page, timestampMs, durationMs) {
  if (!durationMs || durationMs <= 0) return;
  const percent = Math.min(Math.max(timestampMs / durationMs, 0), 1);
  try {
    await page.evaluate((ts) => {
      const win = window;
      if (win.__mfReplayer && win.__mfReplayer.seek) win.__mfReplayer.seek(ts);
      else if (win.mfPlayer && win.mfPlayer.seek) win.mfPlayer.seek(ts);
    }, timestampMs);
    await page.waitForTimeout(1000);
  } catch { /* ignore */ }
}

async function createCollage(buffers, sessionId, device) {
  if (buffers.length === 0) return null;
  const images = [];
  for (const buffer of buffers) {
    const metadata = await sharp(buffer).metadata();
    images.push({ buffer, width: metadata.width, height: metadata.height });
  }
  const padding = 10;
  const totalWidth = images.reduce((sum, i) => sum + i.width, 0) + padding * (images.length - 1);
  const totalHeight = Math.max(...images.map(i => i.height));

  const canvas = sharp({
    create: { width: totalWidth, height: totalHeight, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } }
  });

  const composites = [];
  let currentX = 0;
  for (const img of images) {
    composites.push({ input: img.buffer, left: currentX, top: Math.floor((totalHeight - img.height) / 2) });
    currentX += img.width + padding;
  }

  const outputPath = join(OUTPUT_DIR, `${sessionId}_collage.png`);
  await canvas.composite(composites).png().toFile(outputPath);
  return outputPath;
}

async function captureRecording(page, session, index, total) {
  const sid = session.sessionId || `idx-${index}`;
  const recordingUrl = session.recordingUrl || session.mediaUrl;
  const duration = session.duration || 0;

  if (!recordingUrl) return null;

  console.log(`  [${index + 1}/${total}] Procesando ${sid}...`);
  const eventTimestamps = getFrictionTimestamps(session);

  try {
    await page.goto(recordingUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(5000);

    const screenshots = [];
    const times = eventTimestamps.length > 0 
      ? [Math.max(eventTimestamps[0].time - 3000, 0), eventTimestamps[0].time, Math.min(eventTimestamps[0].time + 3000, duration)]
      : [0, Math.floor(duration/2), duration];

    for (const t of times) {
      await seekToTimestamp(page, t, duration);
      screenshots.push(await page.screenshot({ type: 'png' }));
    }

    const collagePath = await createCollage(screenshots, sid, session.device);
    console.log(`      ✓ Collage guardado: ${collagePath}`);
    return { sessionId: sid, collagePath };
  } catch (err) {
    console.error(`      ✗ Error en ${sid}: ${err.message}`);
    return null;
  }
}

async function main() {
  validateEnv();
  if (!existsSync(SOURCE_FILE)) process.exit(1);
  const data = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
  const sessions = data.sessions || [];
  mkdirSync(OUTPUT_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: HEADLESS });
  try {
    const { context, page } = await getAuthenticatedContext(browser);
    for (let i = 0; i < sessions.length; i++) {
      await captureRecording(page, sessions[i], i, sessions.length);
      if (i < sessions.length - 1) await new Promise(r => setTimeout(r, 1000));
    }
  } finally {
    await browser.close();
  }
}

main();
