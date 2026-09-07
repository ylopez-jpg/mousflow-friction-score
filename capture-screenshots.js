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
const HEADLESS   = false;
const OUTPUT_DIR = 'capturas';
const SOURCE_FILE = 'last_sessions.json';
const COOKIES_FILE = 'mouseflow_cookies.json';
let isCDP = false;

// Viewports
const VIEWPORTS = {
  Desktop: { width: 1920, height: 1080, isMobile: false },
  Tablet:  { width: 768,  height: 1024, isMobile: true },
  Phone:   { width: 390,  height: 844,  isMobile: true },
};

// ─── Persistencia de cookies ─────────────────────────────────────
async function saveCookies(page) {
  try {
    const cookies = await page.context().cookies();
    writeFileSync(COOKIES_FILE, JSON.stringify(cookies, null, 2));
    console.log(`      [Auth] Cookies guardadas en ${COOKIES_FILE}`);
  } catch (err) {
    console.log(`      [Auth] No se pudieron guardar cookies: ${err.message}`);
  }
}

async function loadCookies(page) {
  try {
    if (existsSync(COOKIES_FILE)) {
      const cookiesRaw = readFileSync(COOKIES_FILE, 'utf8');
      const cookies = JSON.parse(cookiesRaw);
      await page.context().addCookies(cookies);
      console.log(`      [Auth] Cookies cargadas desde ${COOKIES_FILE}`);
      return true;
    }
  } catch (err) {
    console.log(`      [Auth] No se pudieron cargar cookies: ${err.message}`);
  }
  return false;
}

async function performAutoLogin(page) {
  const PASSWORD = process.env.MOUSEFLOW_PASSWORD;

  console.log('      [Auth] Navegando a la página de login de Mouseflow...');
  try {
    await page.goto('https://us.mouseflow.com/sign-in?redirect=%2Fwebsites', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(3000);

    if (PASSWORD && EMAIL) {
      console.log('      [Auth] Ingresando correo...');
      const emailField = page.locator('#email, input[type="email"]');
      if (await emailField.isVisible({ timeout: 5000 }).catch(() => false)) {
        await emailField.fill(EMAIL);
        const nextBtn = page.locator('button[data-test="show-password"], button:has-text("Next"), button[type="submit"]');
        if (await nextBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await nextBtn.click();
        }

        console.log('      [Auth] Esperando campo de contraseña...');
        const passField = page.locator('input[type="password"]');
        await passField.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});

        if (await passField.isVisible().catch(() => false)) {
          console.log('      [Auth] Ingresando contraseña...');
          await passField.fill(PASSWORD);
          await page.waitForTimeout(500);

          const submitBtn = page.locator('button[data-test="sign-in-button"], button[type="submit"], button:has-text("Sign in")');
          if (await submitBtn.isVisible().catch(() => false)) {
            await submitBtn.click();
            console.log('      [Auth] Enviando formulario...');
          }
        }
      }
    }
  } catch (err) {
    console.log(`      [Auth] Aviso durante intento automático: ${err.message}`);
  }

  console.log('      ⏳ Esperando confirmación de inicio de sesión...');
  
  let success = false;
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(1500);
    const currentUrl = page.url();
    if (i % 5 === 0) {
      console.log(`      [Auth] [${i+1}/30] Comprobando sesión... URL: ${currentUrl}`);
    }
    if (!currentUrl.includes('/sign-in') && !currentUrl.includes('/login') && (currentUrl.includes('/websites') || currentUrl.includes('/recordings') || currentUrl.includes('/dashboard') || currentUrl.includes('mouseflow.com'))) {
      const bodyText = await page.innerText('body').catch(() => '');
      if (!bodyText.includes('Sign in') && !bodyText.includes('Log in') && !bodyText.includes('Iniciar sesión')) {
        success = true;
        break;
      }
    }
  }

  if (success) {
    console.log('      [Auth] ¡Inicio de sesión detectado exitosamente!');
    return true;
  } else {
    console.error('      [Auth] Tiempo de espera agotado.');
    return false;
  }
}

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

    await page.waitForTimeout(300);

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

// ─── Esperar a que el replayer cargue ────────────────────────────
async function waitForPlayerReady(page) {
  const playerSelectors = [
    '.mf-player-container',
    '[class*="player-container"]',
    'iframe[src*="mouseflow"]',
    '.mf-replayer',
    '#player',
    'canvas',
    '.heatmap-container',
    '[class*="replayer"]',
    '[class*="playback"]',
    '[class*="session-player"]'
  ];

  for (let i = 0; i < 60; i++) {
    for (const sel of playerSelectors) {
      try {
        const el = await page.$(sel);
        if (el) {
          const box = await el.boundingBox();
          if (box && box.width > 100 && box.height > 100) {
            console.log(`      [Player] Replayer detectado: ${sel}`);
            return true;
          }
        }
      } catch { /* ignore */ }
    }
    await page.waitForTimeout(1000);
  }
  return false;
}

// ─── Hacer click en Play ─────────────────────────────────────────
async function clickPlayButton(page) {
  const playSelectors = [
    'button[class*="play"]',
    '[class*="play-button"]',
    '.mf-play',
    '[data-testid*="play"]',
    'button:has-text("Play")',
    'button:has-text("▶")',
    '.mf-player-controls button',
    '.playback-controls button',
    '[class*="controls"] button:first-child',
    'button[aria-label*="play" i]'
  ];

  for (const sel of playSelectors) {
    try {
      const btn = await page.$(sel);
      if (btn) {
        const visible = await btn.isVisible().catch(() => false);
        if (visible) {
          await btn.click();
          console.log(`      [Play] Click en: ${sel}`);
          return true;
        }
      }
    } catch { /* ignore */ }
  }

  // Fallback: click en centro del replayer
  try {
    const player = await page.$('.mf-player-container, [class*="player"], canvas, [class*="replayer"]');
    if (player) {
      const box = await player.boundingBox();
      if (box) {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        console.log('      [Play] Click en centro del replayer');
        return true;
      }
    }
  } catch { /* ignore */ }

  return false;
}

// ─── Capture Recording Screenshots ───────────────────────────────
async function captureRecording(page, session, index, total) {
  const sid = session.sessionId || `idx-${index}`;
  let recordingUrl = session.recordingUrl || session.mediaUrl || session.playbackUrl;
  const device = session.device || 'Desktop';
  const duration = session.duration || 0;

  if (!recordingUrl) {
    console.log(`  [${index + 1}/${total}] ${sid}: Sin recordingUrl`);
    return null;
  }
  recordingUrl = recordingUrl.replace('app.mouseflow.com', 'us.mouseflow.com');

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
    // Solo cargar cookies si no es CDP (CDP ya hereda la sesion activa de la ventana del usuario)
    if (!isCDP) {
      await loadCookies(page);
    }

    await page.goto(recordingUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    console.log('      [Nav] Pagina cargada, esperando replayer...');
    await page.waitForTimeout(5000);

    // Verificar si estamos en login (evitando falsos positivos por contenido de la grabación del cliente)
    const isLoginPage = await page.evaluate(() => {
      const url = window.location.href;
      if (url.includes('/login') || url.includes('/signin')) return true;
      
      const bodyText = document.body?.innerText || '';
      const hasTimeoutMsg = bodyText.includes('Your session has timed out') ||
                            bodyText.includes('Please sign in again');
      
      const hasLoginForm = document.querySelector('form input[type="email"]') ||
                           document.querySelector('input[type="email"]') ||
                           document.querySelector('#email');
                           
      return url.includes('/login') || (hasTimeoutMsg && hasLoginForm);
    });

    if (isLoginPage) {
      console.log('      [Auth] Sesión expirada o no iniciada. Intentando login automático...');
      const loggedIn = await performAutoLogin(page);
      if (!loggedIn) {
        console.log('      X [Auth] Falló el login automático. Deteniendo captura.');
        return null;
      }
      // Reintentar cargar la url original de la grabación tras el login exitoso
      console.log('      [Auth] Reintentando cargar la grabación...');
      await page.goto(recordingUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(5000);
    }

    // Esperar a que el replayer cargue
    const playerReady = await waitForPlayerReady(page);
    if (!playerReady) {
      console.log('      X [Player] No se detecto replayer cargado');
      return null;
    }

    // Intentar iniciar reproduccion
    await clickPlayButton(page);
    await page.waitForTimeout(10000);
    console.log('      [Player] Grabacion cargada. Tomando capturas...');

    const screenshots = [];
    const labels = [];

    if (eventTimestamps.length > 0) {
      const mainEvent = eventTimestamps[0];
      const eventTime = mainEvent.time;

      // Antes (5s antes)
      const beforeTime = Math.max(eventTime - 5000, 0);
      await seekToTimestamp(page, beforeTime, duration);
      await page.waitForTimeout(2500);
      screenshots.push(await page.screenshot({ type: 'png', fullPage: false }));
      labels.push(`antes_${Math.round(beforeTime / 1000)}s`);

      // Durante (en el evento)
      await seekToTimestamp(page, eventTime, duration);
      await page.waitForTimeout(2500);
      screenshots.push(await page.screenshot({ type: 'png', fullPage: false }));
      labels.push(`durante_${Math.round(eventTime / 1000)}s_${mainEvent.type}`);

      // Después (5s después)
      const afterTime = Math.min(eventTime + 5000, duration);
      await seekToTimestamp(page, afterTime, duration);
      await page.waitForTimeout(2500);
      screenshots.push(await page.screenshot({ type: 'png', fullPage: false }));
      labels.push(`despues_${Math.round(afterTime / 1000)}s`);
    } else {
      const delays = [0, Math.floor(duration / 3), Math.floor(duration * 2 / 3)];
      for (let i = 0; i < delays.length; i++) {
        await seekToTimestamp(page, delays[i], duration);
        await page.waitForTimeout(2500);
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

// ─── Main ────────────────────────────────────────────────────────
async function main() {
  console.log('='.repeat(60));
  console.log('Captura de Grabaciones Mouseflow');
  console.log('  Estrategia: API Auth + Replayer + 3 Screenshots + Collage');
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
  console.log(`Modo headless: ${HEADLESS}`);
  console.log(`Output: ${resolve(OUTPUT_DIR)}/`);

  let browser;
  let context;
  let page;

  try {
    console.log('\n[Browser] Conectando a Chrome via CDP (127.0.0.1:9222)...');
    browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
    context = browser.contexts()[0];
    page = context.pages()[0] || await context.newPage();
    console.log('[Browser] Conectado. Usando sesion logueada de Chrome.');
    isCDP = true;
  } catch (cdpErr) {
    console.log(`[Browser] Falló conexión CDP: ${cdpErr.message}. Iniciando navegador autónomo interactivo con evasión de Cloudflare...`);
    
    // Buscar la ruta de Google Chrome real instalado en el sistema para reducir fricción de automatización
    let executablePath = undefined;
    const paths = [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Users/ov/Library/Caches/ms-playwright/chromium-1223/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
    ];
    for (const p of paths) {
      if (existsSync(p)) {
        executablePath = p;
        break;
      }
    }

    browser = await chromium.launch({ 
      headless: HEADLESS,
      executablePath,
      args: ['--disable-blink-features=AutomationControlled']
    });

    context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 }
    });

    // Evasión de firma WebDriver de automatización
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => undefined
      });
    });

    page = await context.newPage();

    // Intentar cargar cookies previas
    const cookiesLoaded = await loadCookies(page);
    let sessionValid = false;

    if (cookiesLoaded) {
      // Validar si las cookies nos dan acceso directo
      console.log('      [Auth] Validando sesión con cookies cargadas...');
      await page.goto(`https://us.mouseflow.com/websites/${WEBSITE_ID}/recordings/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(3000);
      
      const currentUrl = page.url();
      if (!currentUrl.includes('/login') && !currentUrl.includes('/signin') && !currentUrl.includes('auth')) {
        const bodyText = await page.innerText('body').catch(() => '');
        const hasLoginIndicators = bodyText.includes('Sign in') || 
                                   bodyText.includes('continue') || 
                                   bodyText.includes('Log in') || 
                                   bodyText.includes('Iniciar sesión') || 
                                   bodyText.includes('iniciar sesión') ||
                                   bodyText.includes('Contraseña') ||
                                   bodyText.includes('Password');
                                   
        if (!hasLoginIndicators) {
          sessionValid = true;
          console.log('      [Auth] Sesión válida recuperada por cookies.');
        } else {
          console.log('      [Auth] Cookies expiradas o inválidas (texto de login detectado).');
        }
      } else {
        console.log(`      [Auth] Cookies expiradas o inválidas (URL redirigida a: ${currentUrl}).`);
      }
    }

    if (!sessionValid) {
      console.log('      [Auth] Sesión no válida. Intentando login automático...');
      const loggedIn = await performAutoLogin(page);
      if (!loggedIn) {
        console.error('      [Auth] Login automático falló. Deteniendo capturas.');
        process.exit(1);
      }
      console.log('      [Auth] ¡Inicio de sesión completado exitosamente!');
      await saveCookies(page);
    }
  }

  // Guardar cookies del contexto para reutilizar
  await saveCookies(page);

  try {
    const results = [];
    const errors = [];

    for (let i = 0; i < sessions.length; i++) {
      const result = await captureRecording(page, sessions[i], i, sessions.length);
      if (result) results.push(result);
      else errors.push({ sessionId: sessions[i].sessionId, reason: 'Sin capturas' });

      // Cada 3 sesiones, intentar refrescar cookies
      if ((i + 1) % 3 === 0 && i < sessions.length - 1) {
        console.log('      [Auth] Refrescando cookies de sesion...');
        await saveCookies(page);
        await page.goto('https://app.mouseflow.com/websites/' + WEBSITE_ID + '/recordings/');
        await page.waitForTimeout(3000);
      }

      if (i < sessions.length - 1) {
        await new Promise(r => setTimeout(r, 1000));
      }
    }

    // Guardar cookies al final para la proxima ejecucion
    await saveCookies(page);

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

  } finally {
    // Desconectamos CDP client para terminar el proceso de NodeJS sin cerrar el Chrome del usuario,
    // o cerramos el browser si fue iniciado localmente.
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

main().catch(err => {
  console.error('\nError fatal:', err.message);
  process.exit(1);
});
