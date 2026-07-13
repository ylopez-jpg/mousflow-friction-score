import { readFileSync, writeFileSync, existsSync } from 'fs';

const SOURCE_FILE = 'mouseflow_sessions_raw.json';
const HISTORY_FILE = 'known_urls.json';

function cleanUrl(url) {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

// --- Leer sesiones ---
let rawInput;
try {
  rawInput = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
} catch (err) {
  console.error(`[FATAL] No se encontró ${SOURCE_FILE}. Ejecuta primero: node mouseflow.js`);
  process.exit(1);
}

const sessions = rawInput.sessions || [];

// --- Extraer todas las URLs únicas ---
const today = new Date().toISOString().split('T')[0];
const allUrls = new Set();

for (const s of sessions) {
  for (const url of (s.visitedUrls || [])) allUrls.add(cleanUrl(url));
}

const urlsToday = [...allUrls].sort();

// --- Cargar histórico ---
let knownUrls = [];
if (existsSync(HISTORY_FILE)) {
try {
    const rawHist = JSON.parse(readFileSync(HISTORY_FILE, 'utf8'));
    if (Array.isArray(rawHist)) {
      knownUrls = rawHist;
    } else if (rawHist.urls) {
      knownUrls = rawHist.urls;
    }
  } catch {
    console.warn('[WARN] No se pudo leer known_urls.json, empezando desde cero.');
  }
}

// --- Comparar ---
const newUrls = urlsToday.filter(u => !knownUrls.includes(u));

// --- Agrupar por subdominio ---
function groupBySubdomain(urls) {
  const groups = {};
  for (const url of urls) {
    try {
      const u = new URL(url);
      const hostname = u.hostname;
      if (!groups[hostname]) groups[hostname] = [];
      groups[hostname].push(url);
    } catch {
      const fallback = 'otros';
      if (!groups[fallback]) groups[fallback] = [];
      groups[fallback].push(url);
    }
  }
  return groups;
}

const groupsToday = groupBySubdomain(urlsToday);
const newGroups = groupBySubdomain(newUrls);

// --- Guardar histórico actualizado ---
const updatedUrls = [...new Set([...knownUrls, ...urlsToday])].sort();
writeFileSync(
  HISTORY_FILE,
  JSON.stringify({
    lastUpdate: today,
    count: updatedUrls.length,
    urls: updatedUrls
  }, null, 2)
);

// --- Resumen ---
console.log('========================================');
console.log('Mouseflow - Detector de URLs Nuevas');
console.log('========================================\n');
console.log(`Fecha analizada: ${today}`);
console.log(`Sesiones analizadas: ${sessions.length}`);
console.log(`URLs totales hoy: ${urlsToday.length}`);
console.log(`URLs conocidas (histórico): ${knownUrls.length}`);

console.log('\n--- URLs agrupadas por subdominio ---\n');
for (const [subdomain, urls] of Object.entries(groupsToday).sort()) {
  console.log(` ${subdomain} (${urls.length} URLs)`);
  for (const u of urls) {
    const path = u.replace(`https://${subdomain}`, '');
    console.log(`   ${path || '/'}`);
  }
  console.log('');
}

if (newUrls.length > 0) {
  console.log(`\n\n NUEVAS URLs DETECTADAS (${newUrls.length}):`);
  for (const [subdomain, urls] of Object.entries(newGroups).sort()) {
    console.log(`\n ${subdomain}:`);
    for (const u of urls) {
      console.log(`   - ${u}`);
    }
  }
} else {
  console.log('\n\n No se encontraron URLs nuevas hoy.');
}

// --- Guardar reporte diario ---
const daily = {
  date: today,
  totalToday: urlsToday.length,
  newDetected: newUrls.length,
  groupsToday,
  newGroups,
  newUrls
};

const logFile = `daily_url_report_${today}.json`;
writeFileSync(logFile, JSON.stringify(daily, null, 2));
console.log(`\nGuardado en: ${logFile}`);

// --- Salir con exit 0, pero con info ---
const hasNew = newUrls.length > 0;
if (hasNew) {
  process.exit(0);
} else {
  process.exit(0);
}
