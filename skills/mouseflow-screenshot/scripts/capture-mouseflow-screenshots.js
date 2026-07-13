/**
 * capture-mouseflow-screenshots.js
 *
 * Automates screenshot capture from Mouseflow session recordings.
 * Logs into Mouseflow web interface, opens each recording URL,
 * and captures screenshots of the replay player.
 *
 * Usage:
 *   node capture-mouseflow-screenshots.js
 *
 * Environment variables (from .env):
 *   MOUSEFLOW_EMAIL     - Account email for web login
 *   MOUSEFLOW_PASSWORD  - Account password (not API key)
 *   MOUSEFLOW_WEBSITE_ID - Website ID in Mouseflow
 *   HEADLESS            - "true" or "false" (default: "true")
 *   OUTPUT_DIR          - Output directory (default: "capturas")
 *
 * Input:
 *   last_sessions.json   - Filtered sessions with recordingUrl
 *
 * Output:
 *   capturas/{sessionId}_mf.png   - Screenshots from Mouseflow player
 *   capturas/mf_metadata.json      - Metadata about captures
 */

import { chromium } from 'playwright';
import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, resolve } from 'path';

dotenv.config();

// ─── Configuration ───────────────────────────────────────────────
const EMAIL      = process.env.MOUSEFLOW_EMAIL;
const PASSWORD   = process.env.MOUSEFLOW_PASSWORD;
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID;
const HEADLESS   = process.env.HEADLESS !== 'false'; // default true
const OUTPUT_DIR = process.env.OUTPUT_DIR || 'capturas';
const SOURCE_FILE = 'last_sessions.json';
const AUTH_STATE_FILE = '.mf_auth_state.json';

const LOGIN_URL = 'https://app.mouseflow.com/login';
const DASHBOARD_URL_PATTERN = /app\.mouseflow\.com.*\/websites/;

// ─── Validation ──────────────────────────────────────────────────
function validateEnv() {
  const required = { MOUSEFLOW_EMAIL: EMAIL, MOUSEFLOW_PASSWORD: PASSWORD, MOUSEFLOW_WEBSITE_ID: WEBSITE_ID };
  const missing = Object.entries(required).filter(([_, v]) => !v).map(([k]) => k);
  if (missing.length) {
    console.error('Error: faltan variables en .env:', missing.join(', '));
    console.error('Nota: MOUSEFLOW_PASSWORD es la contraseña de la cuenta web, no la API Key.');
    process.exit(1);
  }
}

// ─── Login Flow ──────────────────────────────────────────────────
async function loginWithPlaywright(browser) {
  const context = await browser.newContext();
  const page = await context.newPage();

  console.log('\n[Auth] Navegando a login de Mouseflow...');
  await page.goto(LOGIN_URL, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(2000); // Esperar renderizado SPA

  // Handle cookie consent if present
  try {
    const consentBtn = page.locator('button:has-text("Accept"), button:has-text("Aceptar"), button:has-text("OK"), [id*="cookie"] button, .cookie-consent button').first();
    if (await consentBtn.count() > 0 && await consentBtn.isVisible()) {
      await consentBtn.click();
      await page.waitForTimeout(500);
    }
  } catch { /* ignore */ }

  console.log('[Auth] Ingresando credenciales...');

  // Estrategia robusta: probar múltiples selectores para el email
  const emailSelectors = [
    'input[name="email"]',
    'input[type="email"]',
    'input[id*="email" i]',
    'input[placeholder*="email" i]',
    'input[placeholder*="correo" i]',
    'input[name*="user" i]',
    'input[name*="login" i]',
    '#email',
    '#username',
    '#login-email',
    'input[name="username"]',
    'input.autocomplete-email',
    'input',
  ];

  let emailInput = null;
  for (const selector of emailSelectors) {
    try {
      await page.waitForSelector(selector, { timeout: 3000, state: 'visible' });
      const inputs = await page.locator(selector).all();
      for (const input of inputs) {
        const type = await input.getAttribute('type');
        if (!type || type === 'email' || type === 'text') {
          emailInput = input;
          console.log(`[Auth] Campo email encontrado: ${selector}`);
          break;
        }
      }
      if (emailInput) break;
    } catch { /* try next */ }
  }

  if (!emailInput) {
    // Debug: guardar HTML y screenshot
    const html = await page.content();
    writeFileSync('debug_login_page.html', html);
    await page.screenshot({ path: 'debug_login_screenshot.png' });
    throw new Error('No se pudo encontrar el campo de email. Revisa debug_login_page.html y debug_login_screenshot.png');
  }

  await emailInput.fill(EMAIL);

  // Buscar campo de password
  const passwordSelectors = [
    'input[name="password"]',
    'input[type="password"]',
    'input[id*="password" i]',
    'input[placeholder*="password" i]',
    'input[placeholder*="contraseña" i]',
    '#password',
    '#login-password',
  ];

  let passwordInput = null;
  for (const selector of passwordSelectors) {
    try {
      await page.waitForSelector(selector, { timeout: 3000, state: 'visible' });
      passwordInput = page.locator(selector).first();
      console.log(`[Auth] Campo password encontrado: ${selector}`);
      break;
    } catch { /* try next */ }
  }

  if (!passwordInput) {
    throw new Error('No se pudo encontrar el campo de password');
  }

  await passwordInput.fill(PASSWORD);

  // Buscar botón de submit
  const submitSelectors = [
    'button[type="submit"]',
    'button:has-text("Log in")',
    'button:has-text("Sign in")',
    'button:has-text("Login")',
    'button:has-text("Entrar")',
    'button:has-text("Iniciar")',
    'button:has-text("Ingresar")',
    'input[type="submit"]',
    'button[class*="login" i]',
    'button[class*="signin" i]',
    'button',
  ];

  let submitBtn = null;
  for (const selector of submitSelectors) {
    try {
      const btn = page.locator(selector).first();
      if (await btn.count() > 0 && await btn.isVisible()) {
        submitBtn = btn;
        console.log(`[Auth] Botón submit encontrado: ${selector}`);
        break;
      }
    } catch { /* try next */ }
  }

  if (!submitBtn) {
    throw new Error('No se pudo encontrar el botón de submit');
  }

  await submitBtn.click();

  // Wait for navigation to dashboard
  console.log('[Auth] Esperando dashboard...');
  await page.waitForURL(DASHBOARD_URL_PATTERN, { timeout: 30000 }).catch(async () => {
    const url = page.url();
    if (url.includes('2fa') || url.includes('verify') || url.includes('code')) {
      console.warn('[Auth] ⚠️  Se detectó 2FA o verificación. Inicia sesión manualmente.');
      console.warn('       Ejecuta con HEADLESS=false y completa el flujo manualmente.');
    }
    // Guardar screenshot para debug
    await page.screenshot({ path: 'debug_post_login.png' });
    throw new Error(`Login falló o redirigió a: ${url}`);
  });

  console.log('[Auth] Login exitoso.');

  // Save auth state for reuse
  await context.storageState({ path: AUTH_STATE_FILE });
  console.log(`[Auth] Estado guardado en: ${AUTH_STATE_FILE}`);

  return { context, page };
}

// ─── Load Auth State or Login ────────────────────────────────────
async function getAuthenticatedContext(browser) {
  if (existsSync(AUTH_STATE_FILE)) {
    try {
      console.log('[Auth] Reutilizando sesión guardada...');
      const context = await browser.newContext({ storageState: AUTH_STATE_FILE });
      const page = await context.newPage();
      // Verify session is still valid by navigating to dashboard
      await page.goto('https://app.mouseflow.com/websites', { waitUntil: 'domcontentloaded', timeout: 15000 });
      const url = page.url();
      if (url.includes('/websites') || url.includes('/dashboard')) {
        console.log('[Auth] Sesión válida.');
        return { context, page };
      }
      console.log('[Auth] Sesión expirada, re-logueando...');
      await context.close();
    } catch (err) {
      console.log('[Auth] Error reutilizando sesión:', err.message);
    }
  }
  return loginWithPlaywright(browser);
}

// ─── Capture Screenshot from Recording ───────────────────────────
async function captureRecording(page, session, index, total) {
  const sid = session.sessionId || `idx-${index}`;
  const recordingUrl = session.recordingUrl || session.mediaUrl;

  if (!recordingUrl) {
    console.log(`  [${index + 1}/${total}] ${sid}: Sin recordingUrl`);
    return null;
  }

  console.log(`\n  [${index + 1}/${total}] ${sid}`);
  console.log(`      URL: ${recordingUrl.substring(0, 80)}...`);

  try {
    // Navigate to recording
    await page.goto(recordingUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

    // Wait for player to load (look for iframe or player container)
    await page.waitForTimeout(3000); // Initial wait for SPA to render

    const playerSelectors = [
      '.mf-player-container',
      '.mf-player',
      '#mf-player-iframe',
      'iframe[src*="player"]',
      '.recording-player',
      '[class*="player"]'
    ];

    let playerFound = false;
    for (const selector of playerSelectors) {
      try {
        await page.waitForSelector(selector, { timeout: 5000 });
        playerFound = true;
        console.log(`      Player detectado: ${selector}`);
        break;
      } catch { /* try next */ }
    }

    if (!playerFound) {
      // Check if "no media" or expired message
      const pageText = await page.locator('body').textContent();
      if (pageText.includes('no media') || pageText.includes('expired') || pageText.includes('not found')) {
        console.log(`      ⚠️  Grabación no disponible (expirada o sin media)`);
        return { sessionId: sid, status: 'no_media' };
      }
      console.log(`      ⚠️  Player no detectado, capturando viewport de todas formas`);
    }

    // Wait a bit more for the replay to start rendering
    await page.waitForTimeout(2000);

    // Capture screenshot of the full page or player container
    const screenshotPath = join(OUTPUT_DIR, `${sid}_mf.png`);

    // Try to screenshot the player container, fallback to full page
    let screenshotBuffer;
    try {
      const playerElement = page.locator('.mf-player-container, .mf-player, .recording-player').first();
      if (await playerElement.count() > 0) {
        screenshotBuffer = await playerElement.screenshot({ type: 'png' });
      } else {
        screenshotBuffer = await page.screenshot({ type: 'png', fullPage: false });
      }
    } catch {
      screenshotBuffer = await page.screenshot({ type: 'png', fullPage: false });
    }

    writeFileSync(screenshotPath, screenshotBuffer);
    console.log(`      ✓ Screenshot guardado: ${screenshotPath}`);

    return {
      sessionId: sid,
      status: 'captured',
      screenshotPath,
      recordingUrl,
      device: session.device || 'unknown',
      frictionScore: session.frictionScore || 0,
      frictionLabel: session.frictionLabel || 'unknown',
    };

  } catch (err) {
    console.error(`      ✗ Error: ${err.message}`);
    return { sessionId: sid, status: 'error', error: err.message, recordingUrl };
  }
}

// ──��� Main ────────────────────────────────────────────────────────
async function main() {
  console.log('='.repeat(60));
  console.log('Mouseflow Recording Screenshot Capture');
  console.log('  Origen: Grabaciones en app.mouseflow.com');
  console.log('='.repeat(60));

  validateEnv();

  // Check source file
  if (!existsSync(SOURCE_FILE)) {
    console.error(`\nError: No existe ${SOURCE_FILE}`);
    console.error('Ejecuta primero: npm run filter:friction');
    process.exit(1);
  }

  const data = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
  const sessions = data.sessions || [];

  if (sessions.length === 0) {
    console.error('Error: No hay sesiones para procesar.');
    process.exit(1);
  }

  // Ensure output directory exists
  mkdirSync(OUTPUT_DIR, { recursive: true });

  console.log(`\nSesiones a procesar: ${sessions.length}`);
  console.log(`Modo headless: ${HEADLESS}`);
  console.log(`Output: ${resolve(OUTPUT_DIR)}/`);

  // Launch browser
  console.log('\n[Browser] Iniciando Chromium...');
  const browser = await chromium.launch({ headless: HEADLESS });

  try {
    // Authenticate
    const { context, page } = await getAuthenticatedContext(browser);

    // Process each session
    const results = [];
    const errors = [];

    for (let i = 0; i < sessions.length; i++) {
      const result = await captureRecording(page, sessions[i], i, sessions.length);
      if (result) {
        if (result.status === 'captured') results.push(result);
        else errors.push(result);
      }

      // Small delay between recordings
      if (i < sessions.length - 1) {
        await new Promise(r => setTimeout(r, 2000));
      }
    }

    // Save metadata
    const metaPath = join(OUTPUT_DIR, 'mf_metadata.json');
    const metadata = {
      generatedAt: new Date().toISOString(),
      totalSessions: sessions.length,
      screenshotsCaptured: results.length,
      errors: errors.length,
      captures: results,
      errorLog: errors,
    };
    writeFileSync(metaPath, JSON.stringify(metadata, null, 2));

    // Summary
    console.log('\n' + '='.repeat(60));
    console.log('Resumen');
    console.log('='.repeat(60));
    console.log(`Screenshots capturados: ${results.length}`);
    console.log(`Errores / Sin media:    ${errors.length}`);
    console.log(`Directorio:             ${resolve(OUTPUT_DIR)}/`);
    console.log(`Metadata:               ${metaPath}`);
    console.log('='.repeat(60));

    await context.close();

  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error('\nError fatal:', err.message);
  process.exit(1);
});
