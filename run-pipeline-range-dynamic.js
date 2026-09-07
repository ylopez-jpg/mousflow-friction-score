/**
 * run-pipeline-range-dynamic.js
 *
 * Pipeline de rango de fechas con argumentos dinámicos.
 *
 * Uso:
 *   node run-pipeline-range-dynamic.js --start=2026-07-13 --end=2026-07-17 --per-day=3
 *   node run-pipeline-range-dynamic.js --start=2026-07-13 --end=2026-07-17 --per-day=2 --skip-capture
 *
 * Argumentos:
 *   --start=YYYY-MM-DD   Fecha de inicio (requerido)
 *   --end=YYYY-MM-DD     Fecha de fin inclusive (requerido)
 *   --per-day=N          Sesiones a tomar por día (default: 3)
 *   --skip-capture       Omitir capturas (reusar capturas existentes)
 *   --no-ciclistas       No filtrar por vertical de Ciclistas (tomar todas las verticales)
 */

import dotenv from 'dotenv';
import { writeFileSync, existsSync } from 'fs';
import { spawn } from 'child_process';
import { normalizeMouseflowSessions } from './normalizeMouseflow.js';

dotenv.config();

// --- Parsear argumentos ---
const args = process.argv.slice(2);

function getArg(name) {
  const found = args.find(a => a.startsWith(`--${name}=`));
  return found ? found.split('=').slice(1).join('=') : null;
}

const startDateStr  = getArg('start');
const endDateStr    = getArg('end');
const perDayArg     = getArg('per-day');
const perDay        = perDayArg ? parseInt(perDayArg, 10) : 3;
const totalLimitArg = getArg('total-limit');
const totalLimit    = totalLimitArg ? parseInt(totalLimitArg, 10) : null;
const skipCapture   = args.includes('--skip-capture');
const noCiclistas   = args.includes('--no-ciclistas');

if (!startDateStr || !endDateStr) {
  console.error('Error: Se requieren --start=YYYY-MM-DD y --end=YYYY-MM-DD');
  console.error('Ejemplo: node run-pipeline-range-dynamic.js --start=2026-07-13 --end=2026-07-17 --per-day=3');
  process.exit(1);
}

// --- Validar credenciales ---
const API_URL    = process.env.MOUSEFLOW_API_URL    || process.env.API_URL;
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID || process.env.WEBSIDE_ID;
const EMAIL      = process.env.MOUSEFLOW_EMAIL;
const API_KEY    = process.env.MOUSEFLOW_API_KEY;

const required = { MOUSEFLOW_API_URL: API_URL, MOUSEFLOW_WEBSITE_ID: WEBSITE_ID, MOUSEFLOW_EMAIL: EMAIL, MOUSEFLOW_API_KEY: API_KEY };
const missing  = Object.entries(required).filter(([_, v]) => !v).map(([k]) => k);
if (missing.length) {
  console.error('Error: faltan variables en .env:', missing.join(', '));
  process.exit(1);
}

const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');
const baseUrl   = API_URL.replace(/\/$/, '');

// --- Generar lista de fechas ---
const start = new Date(startDateStr + 'T00:00:00-06:00');
const end   = new Date(endDateStr   + 'T00:00:00-06:00');

const dates = [];
let current = new Date(start);
while (current <= end) {
  dates.push(current.toISOString().split('T')[0]);
  current.setDate(current.getDate() + 1);
}

// --- Filtros de fricción ---
const HIGH_FRICTION_LABELS = ['Very Unhappy', 'Unhappy'];
const HIGH_FRICTION_TAGS   = ['Very Unhappy', 'Unhappy', 'friction', 'rage', 'dead'];
const HIGH_FRICTION_EVENTS = ['dead click', 'rage click', 'error', 'friction', 'mouse out', 'abandon', 'back', 'scroll'];

function hasHighFriction(session) {
  const label  = session?.frictionLabel || '';
  const score  = Number(session?.frictionScore ?? 0);
  const tags   = session?.tags || [];
  const events = session?.frictionEvents || [];

  if (HIGH_FRICTION_LABELS.some(l => label.toLowerCase().includes(l.toLowerCase()))) return true;
  if (!Number.isNaN(score) && score >= 4) return true;
  if (Array.isArray(tags)   && tags.some(tag => HIGH_FRICTION_TAGS.some(k => String(tag).toLowerCase().includes(k.toLowerCase())))) return true;
  if (Array.isArray(events) && events.some(e => {
    const type = typeof e === 'string' ? e : (e?.type || '');
    return HIGH_FRICTION_EVENTS.some(k => String(type).toLowerCase().includes(k.toLowerCase()));
  })) return true;
  return false;
}

function isCiclistasProduct(session) {
  const urls     = session?.visitedUrls || [];
  const campaign = (session?.variables?.utm_campaign || session?.variables?.campaign || '').toLowerCase();
  const hasKeywordInUrls = urls.some(url => {
    const u = url.toLowerCase();
    return u.includes('ciclista') || u.includes('bici') || u.includes('bike');
  });
  if (hasKeywordInUrls) return true;
  if (campaign) return campaign.includes('ciclista') || campaign.includes('bici') || campaign.includes('bike');
  return false;
}

function normalizeFilteredSession(session) {
  return {
    sessionId:      session?.sessionId       || session?.id        || null,
    recordingUrl:   session?.recordingUrl    || session?.playbackUrl || null,
    date:           session?.date            || null,
    frictionScore:  session?.frictionScore   ?? 0,
    frictionLabel:  session?.frictionLabel   || 'unknown',
    frictionEvents: session?.frictionEvents  || [],
    device:         session?.device          || null,
    os:             session?.os              || null,
    osVersion:      session?.osVersion       || null,
    browser:        session?.browser         || null,
    browserVersion: session?.browserVersion  || null,
    pagesCount:     session?.pagesCount      ?? 0,
    visitedUrls:    session?.visitedUrls     || [],
    duration:       session?.duration        ?? 0,
    engagementTime: session?.engagementTime  ?? 0,
    tags:           session?.tags            || [],
    city:           session?.city            || null,
    referrer:       session?.referrer        || null,
    referrerType:   session?.referrerType    || 'unknown',
    variables:      session?.variables       || {},
    screenRes:      session?.screenRes       || null,
    entryUrl:       session?.entryUrl        || null,
    entryPage:      session?.entryPage       || null,
    mediaUrl:       session?.mediaUrl        || session?.recordingUrl || null,
    hasMedia:       Boolean(session?.hasMedia || session?.recordingUrl),
    raw:            session?.raw             || session
  };
}

// --- Fetch por día ---
async function fetchDay(dateStr) {
  const toDate = new Date(dateStr + 'T00:00:00-06:00');
  toDate.setDate(toDate.getDate() + 1);
  const toDateStr  = toDate.toISOString().split('T')[0];
  const endpoint   = `${baseUrl}/websites/${WEBSITE_ID}/recordings?fromdate=${dateStr}&todate=${toDateStr}`;

  const response = await fetch(endpoint, {
    headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
  });

  if (!response.ok) throw new Error(`Mouseflow error for ${dateStr}: ${response.statusText}`);
  const rawData = await response.json();
  return normalizeMouseflowSessions(rawData);
}

// --- Ejecutar step del pipeline ---
function runStep(name, command, stepArgs = []) {
  return new Promise((resolve, reject) => {
    console.log(`\n${'─'.repeat(60)}`);
    console.log(`Paso: ${name}`);
    console.log(`${'─'.repeat(60)}`);

    const startTime = Date.now();
    const proc = spawn('node', [command, ...stepArgs], { stdio: 'inherit', shell: false });

    proc.on('close', (code) => {
      const duration = ((Date.now() - startTime) / 1000).toFixed(1);
      if (code === 0) {
        console.log(`  [OK] ${name} completado en ${duration}s`);
        resolve({ success: true, duration });
      } else {
        console.log(`  [ERROR] ${name} falló con código ${code} (${duration}s)`);
        reject(new Error(`${name} falló con código ${code}`));
      }
    });

    proc.on('error', (err) => {
      console.log(`  [ERROR] No se pudo ejecutar ${name}: ${err.message}`);
      reject(err);
    });
  });
}

// --- Main ---
async function main() {
  const accumulatedSessions = [];
  let totalRawRead = 0;

  console.log('============================================================');
  console.log('Orquestador de Rango de Fechas - Dinámico');
  console.log(`Rango: ${startDateStr} al ${endDateStr}`);
  console.log(`Sesiones por día: ${perDay}`);
  console.log(`Filtro Ciclistas: ${noCiclistas ? 'NO (todas las verticales)' : 'SÍ'}`);
  console.log(`Capturas: ${skipCapture ? 'OMITIR (reusar existentes)' : 'CAPTURAR'}`);
  console.log('============================================================\n');

  // ── PASO 1: Fetch de sesiones por rango ──────────────────────────
  console.log('============================================================');
  console.log('PASO 1: PROCESAMIENTO DE METADATA (RANGO DE FECHAS)');
  console.log('============================================================');

  for (const date of dates) {
    try {
      console.log(`\nBuscando sesiones para ${date}...`);
      const daySessions = await fetchDay(date);
      totalRawRead += daySessions.length;
      console.log(`  - Leídas ${daySessions.length} sesiones crudas.`);

      let dayFiltered = daySessions.filter(hasHighFriction);
      console.log(`  - ${dayFiltered.length} con alta fricción.`);

      if (!noCiclistas) {
        dayFiltered = dayFiltered.filter(isCiclistasProduct);
        console.log(`  - ${dayFiltered.length} con producto 'Ciclistas'.`);
      }

      const dayNormalized = dayFiltered.map(normalizeFilteredSession);

      // Ordenar por score de fricción desc, luego por engagementTime desc
      dayNormalized.sort((a, b) => {
        const diffScore = (b.frictionScore ?? 0) - (a.frictionScore ?? 0);
        if (diffScore !== 0) return diffScore;
        return (b.engagementTime ?? 0) - (a.engagementTime ?? 0);
      });

      // Tomar top N del día
      const dayTop = dayNormalized.slice(0, perDay);
      console.log(`  - Seleccionadas ${dayTop.length}/${perDay} sesiones para ${date}.`);
      if (dayTop.length < perDay) {
        console.warn(`    [WARN] El día ${date} solo tiene ${dayTop.length} sesiones disponibles (se pidieron ${perDay}).`);
      }

      for (const s of dayTop) {
        console.log(`    * ID: ${s.sessionId} | Score: ${s.frictionScore} | Engagement: ${Math.round((s.engagementTime || 0) / 1000)}s`);
        accumulatedSessions.push(s);
      }
    } catch (err) {
      console.error(`  [ERROR] Falló procesamiento del día ${date}:`, err.message);
    }

    // Respeto de rate limiting entre días
    await new Promise(r => setTimeout(r, 800));
  }

  console.log(`\nTotal sesiones seleccionadas en el rango: ${accumulatedSessions.length} de ${dates.length * perDay} posibles`);

  if (accumulatedSessions.length === 0) {
    console.error('\n[FATAL] No se encontraron sesiones de fricción alta en el rango especificado.');
    console.error('Verifica las fechas o usa --no-ciclistas para ampliar el filtro.');
    process.exit(1);
  }

  let sessionsToKeep = accumulatedSessions;
  if (totalLimit && accumulatedSessions.length > totalLimit) {
    console.log(`\nTruncando total de sesiones seleccionadas de ${accumulatedSessions.length} a ${totalLimit} por --total-limit`);
    sessionsToKeep = accumulatedSessions.slice(0, totalLimit);
  }

  // Guardar en last_sessions.json
  const sessionsOutput = {
    generatedAt:    new Date().toISOString(),
    sourceRange:    `${startDateStr} a ${endDateStr}`,
    perDay,
    totalRead:      totalRawRead,
    sessionsKept:   sessionsToKeep.length,
    sessions:       sessionsToKeep
  };
  writeFileSync('last_sessions.json', JSON.stringify(sessionsOutput, null, 2));
  console.log('Guardado en last_sessions.json\n');

  // ── PASO 2: Build report base ─────────────────────────────────────
  console.log('============================================================');
  console.log('PASO 2: BUILD REPORT BASE (METADATA)');
  console.log('============================================================');
  await runStep('Build Report (Base)', 'build-report.js');

  // ── PASO 3: Capturas de pantalla ──────────────────────────────────
  console.log('\n============================================================');
  console.log('PASO 3: CAPTURAS DE PANTALLA (Playwright)');
  console.log('============================================================');

  if (!skipCapture) {
    try {
      await runStep('Capture Screenshots', 'capture-screenshots.js');
    } catch (err) {
      console.error('  [ERROR] Las capturas de pantalla fallaron. Se detiene el pipeline.');
      console.error('  Tip: Asegúrate de que Chrome esté abierto con debug en puerto 9222.');
      console.error('       Ejecuta: abrir-chrome-depuracion-simple.bat');
      process.exit(1);
    }
  } else {
    console.log('  [INFO] --skip-capture activo. Usando capturas existentes.');
    if (!existsSync('capturas/capturas_metadata.json')) {
      console.warn('  [WARN] No hay capturas existentes en capturas/capturas_metadata.json');
    }
  }

  // ── PASO 4: Análisis visual con Gemini ────────────────────────────
  console.log('\n============================================================');
  console.log('PASO 4: ANÁLISIS VISUAL CON GEMINI');
  console.log('============================================================');

  if (existsSync('capturas/capturas_metadata.json')) {
    try {
      process.env.GEMINI_TEST_LIMIT = 'all';
      await runStep('Gemini Visual Analysis', 'gemini-visual.js');
    } catch (err) {
      console.log('  [WARN] Análisis visual con Gemini falló. Continuando con metadata base...');
    }
  } else {
    console.log('  [INFO] No hay capturas disponibles. Omitiendo análisis visual.');
  }

  // ── PASO 5: Consolidación inteligente (IA) ────────────────────────
  console.log('\n============================================================');
  console.log('PASO 5: CONSOLIDACIÓN INTELIGENTE (IA) Y EXPORTACIÓN');
  console.log('============================================================');

  let reportToExport = 'report_rows.json';
  if (existsSync('gemini_visual_results.json')) {
    try {
      await runStep('Consolidación Inteligente (IA)', 'analyze-consolidated.js');
      reportToExport = 'report_rows_enriched.json';
    } catch (err) {
      console.log('  [WARN] No se pudo consolidar reporte. Usando base de metadata...');
    }
  } else {
    console.log('  [INFO] No hay resultados visuales de Gemini. Exportando reporte base.');
  }

  // Exportar a Google Sheets en modo append
  process.env.GOOGLE_SHEETS_MODE = 'append';
  await runStep('Export to Google Sheets', 'google-sheets.js', [reportToExport]);

  // ── Resumen final ─────────────────────────────────────────────────
  console.log('\n============================================================');
  console.log('¡Procesamiento de Rango Completado!');
  console.log(`Rango analizado: ${startDateStr} al ${endDateStr}`);
  console.log(`Total sesiones procesadas: ${accumulatedSessions.length}`);
  console.log(`Reporte exportado: ${reportToExport}`);
  console.log('============================================================');
}

main().catch(err => {
  console.error('\n[FATAL] Error en el pipeline:', err.message);
  process.exit(1);
});
