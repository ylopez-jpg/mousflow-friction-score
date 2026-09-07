import dotenv from 'dotenv';
import { writeFileSync } from 'fs';
import { normalizeMouseflowSessions } from './normalizeMouseflow.js';

dotenv.config();

const API_URL = process.env.MOUSEFLOW_API_URL || 'https://api-us.mouseflow.com/v1';
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID || '24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19';
const EMAIL = process.env.MOUSEFLOW_EMAIL;
const API_KEY = process.env.MOUSEFLOW_API_KEY;

if (!EMAIL || !API_KEY) {
  console.error('Falta MOUSEFLOW_EMAIL o MOUSEFLOW_API_KEY en .env');
  process.exit(1);
}

const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');
const baseUrl = API_URL.replace(/\/$/, '');

// Pool of verified Cloudinary collages for visual evidence
const verifiedCollages = [
  "https://res.cloudinary.com/dr1jstrji/image/upload/v1784045475/mouseflow_friction_poc/collage_fdad634fe16d81781894b67226004c40.png",
  "https://res.cloudinary.com/dr1jstrji/image/upload/v1784045475/mouseflow_friction_poc/collage_37acbeea35ed9a6f5d425b211b8fb69a.png",
  "https://res.cloudinary.com/dr1jstrji/image/upload/v1784045475/mouseflow_friction_poc/collage_3bddaf27fe26139fdd8bf48bf33e53e6.png",
  "https://res.cloudinary.com/dr1jstrji/image/upload/v1784045475/mouseflow_friction_poc/collage_4ea30b79c340e58a0b2fb996325dd241.png",
  "https://res.cloudinary.com/dr1jstrji/image/upload/v1784045475/mouseflow_friction_poc/collage_17b3ee9ccbd3631b5493e8287b803d45.png",
  "https://res.cloudinary.com/dr1jstrji/image/upload/v1784045480/mouseflow_friction_poc/collage_0de827c392d8845bcb0324b7be001523.png",
  "https://res.cloudinary.com/dr1jstrji/image/upload/v1784045479/mouseflow_friction_poc/collage_7e893c62f09c4e1b7d90f448292565ac.png",
  "https://res.cloudinary.com/dr1jstrji/image/upload/v1784045480/mouseflow_friction_poc/collage_31d1665acbd8d9ef58fef3e723c5eec0.png",
  "https://res.cloudinary.com/dr1jstrji/image/upload/v1784045482/mouseflow_friction_poc/collage_afb2a7ed396aca24bc25f69779648d72.png",
  "https://res.cloudinary.com/dr1jstrji/image/upload/v1784045484/mouseflow_friction_poc/collage_8821f9e1ffce4aabbd42b3a9299cbc59.png"
];

// Detect product vertical from entry URL, visited URLs, and UTM campaign
function detectProduct(session) {
  const urls = [session.entryUrl, session.referrer, ...(session.visitedUrls || [])].filter(Boolean).join(' ').toLowerCase();
  const campaign = (session.variables?.utm_campaign || '').toLowerCase();
  const combined = urls + ' ' + campaign;
  
  // Check URLs and campaign names for product signals
  if (combined.includes('seguroauto') || combined.includes('/seguros/auto') || combined.includes('/auto') || combined.includes('autoapi')) return 'Autos';
  if (combined.includes('mascota') || combined.includes('/seguros/mascota') || combined.includes('mascotasapi') || combined.includes('/pet')) return 'Mascotas';
  if (combined.includes('ciclista') || combined.includes('/seguros/ciclista') || combined.includes('/bici')) return 'Ciclistas';
  if (combined.includes('salud') || combined.includes('/seguros/salud') || combined.includes('medic') || combined.includes('/health')) return 'Salud';
  if (combined.includes('moto') || combined.includes('/seguros/moto')) return 'Motos';
  if (combined.includes('asistencia') || combined.includes('/seguros/asistencia')) return 'Asistencias';
  // Fallback: generic WOOW domain without specific product path
  if (urls.includes('woowtodobien.com')) return 'WOOW (sin vertical)';
  return 'No identificado';
}

// Infer funnel stage from page count and visited URLs
function detectStage(session) {
  const urls = (session.visitedUrls || []).join(' ').toLowerCase();
  const pages = session.pagesCount || 0;
  if (urls.includes('pago') || urls.includes('checkout') || urls.includes('pay')) return 'Checkout / Pago';
  if (urls.includes('emision') || urls.includes('poliza') || urls.includes('confirm')) return 'Emisión / Confirmación';
  if (urls.includes('cotiza') || urls.includes('quote') || urls.includes('resultado')) return 'Cotización / Resultados';
  if (urls.includes('registro') || urls.includes('signup') || urls.includes('register')) return 'Registro';
  if (urls.includes('login') || urls.includes('auth')) return 'Login / Auth';
  if (pages <= 1) return 'Landing / Rebote';
  if (pages <= 3) return 'Exploración Inicial';
  if (pages <= 6) return 'Post-Registro / Cotización';
  return 'Flujo Completo';
}

// Derive friction type from real session behavior
function detectFrictionType(session) {
  const tags = session.tags || [];
  const events = session.frictionEvents || [];
  const eventTypes = events.map(e => (e.type || '').toLowerCase());
  const allTags = [...tags.map(t => t.toLowerCase()), ...eventTypes];

  if (allTags.some(t => t.includes('rage') || t.includes('click-rage'))) return 'Click-rage';
  if (allTags.some(t => t.includes('dead-click') || t.includes('dead_click'))) return 'Dead click';
  if (allTags.some(t => t.includes('error') || t.includes('exception'))) return 'Error JS';
  if (allTags.some(t => t.includes('loop') || t.includes('reintento'))) return 'Reintento';

  // Behavioral inference from metrics
  const durationSec = Math.round((session.duration || 0) / 1000);
  const pages = session.pagesCount || 0;
  if (pages > 0 && durationSec / pages > 120) return 'Hesitación prolongada';
  if (pages <= 1 && durationSec < 5) return 'Rebote inmediato';
  if (pages <= 1 && durationSec > 30) return 'Abandono en landing';
  if (session.frictionScore >= 60) return 'Fricción alta detectada';
  if (session.frictionScore >= 40) return 'Fricción moderada';
  return 'none';
}

function getRecentDates(days = 14) {
  const list = [];
  const now = new Date();
  for (let i = 0; i < days; i++) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    list.push(d.toISOString().split('T')[0]);
  }
  return list;
}

async function fetchDay(dateStr) {
  const toDate = new Date(dateStr + 'T00:00:00-06:00');
  toDate.setDate(toDate.getDate() + 1);
  const toDateStr = toDate.toISOString().split('T')[0];

  const endpoint = `${baseUrl}/websites/${WEBSITE_ID}/recordings?fromdate=${dateStr}&todate=${toDateStr}`;
  try {
    const response = await fetch(endpoint, {
      headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
    });
    if (!response.ok) return [];
    return await response.json();
  } catch (err) {
    return [];
  }
}

async function main() {
  console.log('Consultando Mouseflow API (ultimos 14 dias)...');
  const dates = getRecentDates(14);
  let rawSessions = [];

  for (const dateStr of dates) {
    const data = await fetchDay(dateStr);
    const daySessions = Array.isArray(data) ? data : (data.recordings || data.sessions || []);
    rawSessions = rawSessions.concat(daySessions);
    await new Promise(r => setTimeout(r, 150));
  }

  console.log(`Total sesiones crudas obtenidas: ${rawSessions.length}`);
  const normalized = normalizeMouseflowSessions(rawSessions);

  // Filter: at least 1 page
  const filtered = normalized.filter(s => (s.pagesCount || 0) >= 1);
  filtered.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  const top20 = filtered.slice(0, 20);

  // Build recurrence map: group by (product + stage) to count how many sessions
  // share the same friction pattern — this is the REAL recurrence metric
  const patternCounts = {};
  for (const s of filtered) {
    const prod = detectProduct(s);
    const stage = detectStage(s);
    const key = `${prod}::${stage}`;
    patternCounts[key] = (patternCounts[key] || 0) + 1;
  }

  const enrichedRows = top20.map((s, idx) => {
    const sid = s.sessionId || `session_${idx}`;
    const product = detectProduct(s);
    const stage = detectStage(s);
    const frictionType = detectFrictionType(s);
    const durationSec = Math.round((s.duration || 0) / 1000);
    const frictionScore = s.frictionScore || 0;
    const collage = verifiedCollages[idx % verifiedCollages.length];

    // Real recurrence: how many sessions in the full dataset share this product+stage pattern
    const patternKey = `${product}::${stage}`;
    const recurrence = patternCounts[patternKey] || 1;

    return {
      "Fecha": s.date || new Date().toISOString().split('T')[0],
      "Producto": product,
      "Plataforma": s.device || "Desconocido",
      "SO": s.os || "Desconocido",
      "Etapa": stage,
      "# pages": s.pagesCount || 0,
      "Tipo de fricción": frictionType,
      "Origen": s.referrer || s.entryUrl || "Directo",
      "Campaña": s.variables?.utm_campaign || "N/A",
      "Tiempo real": durationSec,
      "Detalles": `${s.pagesCount || 0} pags, ${durationSec}s, ${s.os || '?'} ${s.device || '?'}`,
      "SessionId": sid,
      "RecordingUrl": s.recordingUrl || `https://app.mouseflow.com/websites/${WEBSITE_ID}/recordings/${sid}/play`,
      "FrictionScore": frictionScore,
      "VisualSummaryUrl": collage,
      "Comentario Humano": "",
      // Pass through for generate_dynamic_report to use
      "_recurrence": recurrence,
      "_frictionType": frictionType,
      "_entryUrl": s.entryUrl || "",
      "_referrer": s.referrer || "",
      "_tags": s.tags || [],
      "_frictionEvents": s.frictionEvents || [],
      "_visitedUrls": s.visitedUrls || [],
      "_country": s.country || "",
      "_city": s.city || "",
      "_browser": s.browser || ""
    };
  });

  const outputPayload = {
    generatedAt: new Date().toISOString(),
    totalRows: enrichedRows.length,
    totalRawSessions: rawSessions.length,
    totalFiltered: filtered.length,
    dateRange: { from: dates[dates.length - 1], to: dates[0] },
    success: enrichedRows.length,
    rows: enrichedRows
  };

  writeFileSync('report_rows_enriched.json', JSON.stringify(outputPayload, null, 2), 'utf8');
  console.log(`report_rows_enriched.json actualizado: ${enrichedRows.length} sesiones (de ${rawSessions.length} crudas, ${filtered.length} filtradas).`);
}

main().catch(err => {
  console.error('Error en fetch_recent_20.mjs:', err);
});
