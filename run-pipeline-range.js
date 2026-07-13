import dotenv from 'dotenv';
import { writeFileSync, existsSync } from 'fs';
import { spawn } from 'child_process';
import { normalizeMouseflowSessions } from './normalizeMouseflow.js';

dotenv.config();

const API_URL    = process.env.MOUSEFLOW_API_URL    || process.env.API_URL;
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID || process.env.WEBSIDE_ID;
const EMAIL      = process.env.MOUSEFLOW_EMAIL;
const API_KEY    = process.env.MOUSEFLOW_API_KEY;

// check env
const required = { MOUSEFLOW_API_URL: API_URL, MOUSEFLOW_WEBSITE_ID: WEBSITE_ID, MOUSEFLOW_EMAIL: EMAIL, MOUSEFLOW_API_KEY: API_KEY };
const missing = Object.entries(required).filter(([_, v]) => !v).map(([k]) => k);
if (missing.length) {
  console.error('Error: faltan variables en .env:', missing.join(', '));
  process.exit(1);
}

const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');
const baseUrl = API_URL.replace(/\/$/, '');

// Generate dates range
const startDateStr = '2026-07-01';
const endDateStr = '2026-07-02'; // inclusive
const start = new Date(startDateStr + 'T00:00:00-06:00');
const end = new Date(endDateStr + 'T00:00:00-06:00');

const dates = [];
let current = new Date(start);
while (current <= end) {
  dates.push(current.toISOString().split('T')[0]);
  current.setDate(current.getDate() + 1);
}

console.log(`Días a procesar: ${dates.length} (${startDateStr} al ${endDateStr})`);

const HIGH_FRICTION_LABELS = ['Very Unhappy', 'Unhappy'];
const HIGH_FRICTION_TAGS = ['Very Unhappy', 'Unhappy', 'friction', 'rage', 'dead'];
const HIGH_FRICTION_EVENTS = ['dead click', 'rage click', 'error', 'friction', 'mouse out', 'abandon', 'back', 'scroll'];

function hasHighFriction(session) {
  const label = session?.frictionLabel || '';
  const score = Number(session?.frictionScore ?? 0);
  const tags = session?.tags || [];
  const events = session?.frictionEvents || [];

  if (HIGH_FRICTION_LABELS.some(l => label.toLowerCase().includes(l.toLowerCase()))) return true;
  if (!Number.isNaN(score) && score >= 4) return true;
  if (Array.isArray(tags) && tags.some(tag => HIGH_FRICTION_TAGS.some(k => String(tag).toLowerCase().includes(k.toLowerCase())))) return true;
  if (Array.isArray(events) && events.some(e => {
    const type = typeof e === 'string' ? e : (e?.type || '');
    return HIGH_FRICTION_EVENTS.some(k => String(type).toLowerCase().includes(k.toLowerCase()));
  })) return true;
  return false;
}

function isCiclistasProduct(session) {
  const urls = session?.visitedUrls || [];
  const campaign = (session?.variables?.utm_campaign || session?.variables?.campaign || '').toLowerCase();
  
  const hasKeywordInUrls = urls.some(url => {
    const u = url.toLowerCase();
    return u.includes('ciclista') || u.includes('bici') || u.includes('bike');
  });
  if (hasKeywordInUrls) return true;

  if (campaign) {
    return campaign.includes('ciclista') || campaign.includes('bici') || campaign.includes('bike');
  }

  return false;
}

function normalizeFilteredSession(session) {
  return {
    sessionId:       session?.sessionId        || session?.id        || null,
    recordingUrl:    session?.recordingUrl     || session?.playbackUrl  || null,
    date:            session?.date             || null,
    frictionScore:   session?.frictionScore    ?? 0,
    frictionLabel:   session?.frictionLabel    || 'unknown',
    frictionEvents:  session?.frictionEvents   || [],
    device:          session?.device           || null,
    os:              session?.os               || null,
    osVersion:       session?.osVersion        || null,
    browser:         session?.browser          || null,
    browserVersion:  session?.browserVersion   || null,
    pagesCount:      session?.pagesCount       ?? 0,
    visitedUrls:     session?.visitedUrls      || [],
    duration:        session?.duration         ?? 0,
    engagementTime:  session?.engagementTime   ?? 0,
    tags:            session?.tags             || [],
    city:            session?.city             || null,
    referrer:        session?.referrer         || null,
    referrerType:    session?.referrerType     || 'unknown',
    variables:       session?.variables        || {},
    screenRes:       session?.screenRes        || null,
    entryUrl:        session?.entryUrl         || null,
    entryPage:       session?.entryPage        || null,
    mediaUrl:        session?.mediaUrl         || session?.recordingUrl || null,
    hasMedia:        Boolean(session?.hasMedia  || session?.recordingUrl),
    raw:             session?.raw              || session
  };
}

async function fetchDay(dateStr) {
  const toDate = new Date(dateStr + 'T00:00:00-06:00');
  toDate.setDate(toDate.getDate() + 1);
  const toDateStr = toDate.toISOString().split('T')[0];

  const endpoint = `${baseUrl}/websites/${WEBSITE_ID}/recordings?fromdate=${dateStr}&todate=${toDateStr}`;

  const response = await fetch(endpoint, {
    headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
  });

  if (!response.ok) {
    throw new Error(`Mouseflow error for ${dateStr}: ${response.statusText}`);
  }

  const rawData = await response.json();
  return normalizeMouseflowSessions(rawData);
}

// Utility to run helper steps
function runStep(name, command, args = []) {
  return new Promise((resolve, reject) => {
    console.log(`\n${'─'.repeat(60)}`);
    console.log(`Paso: ${name}`);
    console.log(`${'─'.repeat(60)}`);

    const startTime = Date.now();
    const proc = spawn('node', [command, ...args], {
      stdio: 'inherit',
      shell: false
    });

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

async function main() {
  const accumulatedSessions = [];
  let totalRawRead = 0;

  console.log('========================================');
  console.log('Orquestador de Rango de Fechas (Top 10 Global)');
  console.log('========================================\n');

  for (const date of dates) {
    try {
      console.log(`Buscando sesiones para ${date}...`);
      const daySessions = await fetchDay(date);
      totalRawRead += daySessions.length;
      console.log(`  - Leídas ${daySessions.length} sesiones crudas.`);

      // Filtrar por fricción alta y producto de Ciclistas
      const dayHighFriction = daySessions
        .filter(hasHighFriction)
        .filter(isCiclistasProduct)
        .map(normalizeFilteredSession);
      console.log(`  - ${dayHighFriction.length} con alta fricción y producto 'Ciclistas'.`);

      for (const s of dayHighFriction) {
        accumulatedSessions.push(s);
      }
    } catch (err) {
      console.error(`  [ERROR] Falló procesamiento del día ${date}:`, err.message);
    }
    // Pause to respect rate limiting
    await new Promise(r => setTimeout(r, 800));
  }

  // Ordenar de forma global por friction score descendiente, luego engagementTime descendiente
  accumulatedSessions.sort((a, b) => {
    const diffScore = (b.frictionScore ?? 0) - (a.frictionScore ?? 0);
    if (diffScore !== 0) return diffScore;
    return (b.engagementTime ?? 0) - (a.engagementTime ?? 0);
  });

  // Tomar las top 10 de todo el rango
  const topTen = accumulatedSessions.slice(0, 10);
  console.log(`\nTotal sesiones con fricción en el rango: ${accumulatedSessions.length}`);
  console.log(`Seleccionando las top 10 sesiones globales con mayor fricción...`);

  for (const s of topTen) {
    console.log(`    * ID: ${s.sessionId} | Score: ${s.frictionScore} | Date: ${s.date} | Engagement: ${Math.round(s.engagementTime/1000)}s | Device: ${s.device}`);
  }

  if (topTen.length === 0) {
    console.error('No se encontraron sesiones de fricción alta en el rango.');
    process.exit(1);
  }

  // Guardar en last_sessions.json
  const output = {
    generatedAt: new Date().toISOString(),
    sourceRange: `${startDateStr} a ${endDateStr}`,
    totalRead: totalRawRead,
    sessionsKept: topTen.length,
    sessions: topTen
  };

  writeFileSync('last_sessions.json', JSON.stringify(output, null, 2));
  console.log('Guardado en last_sessions.json');

  // --- EJECUTAR RESTO DE PIPELINE ---
  // Paso 3: Build report base (para metadata-only fallback)
  await runStep('Build Report (Base)', 'build-report.js');

  // Paso 4: Capturar Screenshots (vía CDP)
  console.log('\nPor favor asegúrate de que Chrome está abierto en el puerto 9222 y logueado a Mouseflow.');
  console.log('Si no se conecta en 5 segundos, iniciará el proceso de captura...');
  await new Promise(r => setTimeout(r, 2000));
  
  try {
    await runStep('Capture Screenshots', 'capture-screenshots.js');
  } catch (err) {
    console.error('  [ERROR] El paso de Captura de Pantallas falló. Se detiene el pipeline para evitar subir filas sin evidencia visual.');
    process.exit(1);
  }

  // Paso 5: Gemini Visual
  if (existsSync('capturas/capturas_metadata.json')) {
    try {
      // Configuramos para procesar todas las capturas configurando variable de entorno
      process.env.GEMINI_TEST_LIMIT = 'all';
      await runStep('Gemini Visual', 'gemini-visual.js');
    } catch (err) {
      console.log('  [WARN] Gemini visual falló, continuando con reporte base...');
    }
  }

  // Paso 6: Build Report Visual (Análisis Consolidado con IA)
  let reportToExport = 'report_rows.json';
  if (existsSync('gemini_visual_results.json')) {
    try {
      await runStep('Consolidación Inteligente (IA)', 'analyze-consolidated.js');
      reportToExport = 'report_rows_enriched.json';
    } catch (err) {
      console.log('  [WARN] No se pudo consolidar reporte, usando base de metadata...');
    }
  }

  // Paso 7: Export to Sheets (usando modo append para agregar al final)
  process.env.GOOGLE_SHEETS_MODE = 'append';
  await runStep('Export to Sheets', 'google-sheets.js', [reportToExport]);

  console.log('\n========================================');
  console.log('Procesamiento de Rango Completado!');
  console.log('========================================');
}

main().catch(err => {
  console.error('Error fatal:', err.message);
  process.exit(1);
});
