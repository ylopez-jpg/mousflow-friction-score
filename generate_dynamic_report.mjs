import fs from 'fs';
import path from 'path';

const WORK_DIR = process.cwd();
const ENRICHED_PATH = path.join(WORK_DIR, 'report_rows_enriched.json');
const COMMENTS_PATH = path.join(WORK_DIR, 'comentarios_humanos.json');
const OUTPUT_DATA_PATH = path.join(WORK_DIR, 'report_data.json');
const BRAIN_OUTPUT_DATA_PATH = '/Users/ov/.gemini/antigravity/brain/5b11c4c9-4d70-47d1-9309-5eb0c9cb79d2/report_data.json';
const HTML_REPORT_PATH = '/Users/ov/.gemini/antigravity/brain/5b11c4c9-4d70-47d1-9309-5eb0c9cb79d2/mouseflow_interactive_ux_report.html';
const CDN_HTML_REPORT_PATH = path.join(WORK_DIR, 'mouseflow_cdn_report.html');

console.log('Procesando dataset 100% dinamico desde report_rows_enriched.json...');

// Load analyst comments
let humanComments = {};
if (fs.existsSync(COMMENTS_PATH)) {
  try {
    humanComments = JSON.parse(fs.readFileSync(COMMENTS_PATH, 'utf8'));
  } catch (err) {
    console.warn('No se pudo leer comentarios_humanos.json:', err.message);
  }
}

if (!fs.existsSync(ENRICHED_PATH)) {
  console.error('Error: No se encontro report_rows_enriched.json. Ejecuta primero: node fetch_recent_20.mjs');
  process.exit(1);
}

const rawEnriched = JSON.parse(fs.readFileSync(ENRICHED_PATH, 'utf8'));
const rawRows = rawEnriched.rows || [];
const totalRaw = rawEnriched.totalRawSessions || rawRows.length;
const totalFiltered = rawEnriched.totalFiltered || rawRows.length;
const dateRange = rawEnriched.dateRange || {};

// Squad assignment based on real product + stage mapping
function assignSquad(product, stage) {
  const p = (product || '').toLowerCase();
  const s = (stage || '').toLowerCase();
  if (s.includes('checkout') || s.includes('pago')) return 'Squad Pasarela & Checkout';
  if (s.includes('login') || s.includes('auth') || s.includes('registro')) return 'Squad Kernel & Auth';
  if (s.includes('landing') || s.includes('exploración') || s.includes('rebote')) return 'Squad Front-End / UI';
  if (p.includes('moto') || p.includes('ciclista') || p.includes('mascota')) return 'Squad Mobile & Design System';
  if (s.includes('emisión') || s.includes('cotización')) return 'Squad Engine & Integraciones';
  return 'Squad Front-End / UI';
}

// Derive problem/cause/solution from REAL session data fields
function deriveFinding(row) {
  const frictionType = row['Tipo de fricción'] || row._frictionType || 'none';
  const product = row.Producto || 'Desconocido';
  const stage = row.Etapa || 'Desconocido';
  const os = row.SO || 'Desconocido';
  const device = row.Plataforma || 'Desconocido';
  const pages = row['# pages'] || 0;
  const duration = row['Tiempo real'] || 0;
  const frictionScore = row.FrictionScore || 0;
  const origin = row.Origen || '';
  const tags = row._tags || [];
  const events = row._frictionEvents || [];

  // Build contextual problem statement from actual metrics
  let problem, cause, solution;

  switch (frictionType) {
    case 'Click-rage':
      problem = `Clicks repetidos detectados en ${stage} (${product}). ${device} ${os}, ${duration}s de sesion.`;
      cause = `Elemento interactivo sin feedback visual. Score de friccion: ${frictionScore}.`;
      solution = `Deshabilitar boton tras primer click, agregar spinner de estado.`;
      break;
    case 'Dead click':
      problem = `Click sin respuesta en ${stage} (${product}). ${pages} paginas visitadas en ${duration}s.`;
      cause = `Elementos no-interactivos que parecen clickeables. Friccion: ${frictionScore}.`;
      solution = `Revisar affordance visual del elemento o agregar handler de click.`;
      break;
    case 'Error JS':
      problem = `Error de JavaScript en ${stage} (${product}). Sesion de ${duration}s en ${os}.`;
      cause = `Excepcion no capturada interrumpe el flujo del usuario.`;
      solution = `Implementar error boundary y logging de excepciones.`;
      break;
    case 'Reintento':
      problem = `Bucle de reintentos detectado en ${stage} (${product}). ${pages} cargas de pagina en ${duration}s.`;
      cause = `Redireccion ciclica o estado inconsistente entre paginas.`;
      solution = `Validar estado de sesion antes de redirigir. Revisar flujo de auth.`;
      break;
    case 'Hesitación prolongada':
      problem = `Tiempo excesivo por pagina en ${stage} (${product}). Promedio ${Math.round(duration / Math.max(pages, 1))}s/pag.`;
      cause = `Formulario confuso o falta de orientacion visual en el paso actual.`;
      solution = `Simplificar campos visibles, agregar tooltips o progress indicator.`;
      break;
    case 'Rebote inmediato':
      problem = `Abandono inmediato: ${duration}s en ${stage} (${product}) desde ${device} ${os}.`;
      cause = `Landing no cumple expectativa del usuario o carga lenta.`;
      solution = `Revisar coherencia entre anuncio/origen y contenido de landing.`;
      break;
    case 'Abandono en landing':
      problem = `Sesion de ${duration}s sin avance en ${stage} (${product}). Solo ${pages} pagina(s).`;
      cause = `Contenido de landing no motiva avance al siguiente paso.`;
      solution = `Optimizar CTA principal, reducir campos visibles, A/B test de copy.`;
      break;
    case 'Fricción alta detectada':
      problem = `Friccion alta (score ${frictionScore}) en ${stage} (${product}). ${pages} pags, ${duration}s.`;
      cause = `Multiples senales de frustacion en la sesion (${os} ${device}).`;
      solution = `Revisar grabacion completa para identificar patron de friccion especifico.`;
      break;
    default:
      problem = `Sesion con ${pages} paginas en ${duration}s. ${product} / ${stage}. Score: ${frictionScore}.`;
      cause = `Flujo completado sin friccion significativa detectada.`;
      solution = `Monitorear patron para detectar cambios futuros.`;
  }

  // Derive tags from actual friction events and type
  let derivedTags = [];
  if (frictionType === 'Click-rage') derivedTags.push('click-rage');
  if (frictionType === 'Dead click') derivedTags.push('dead-click');
  if (frictionType === 'Reintento') derivedTags.push('bucle-login');
  if (frictionType === 'Error JS') derivedTags.push('js-error');
  if (frictionScore >= 60) derivedTags.push('high-friction');
  if (pages <= 1) derivedTags.push('single-page');
  if (duration > 300) derivedTags.push('long-session');
  if (duration < 5) derivedTags.push('bounce');
  // Add any real Mouseflow tags
  for (const t of tags) {
    if (typeof t === 'string' && !derivedTags.includes(t.toLowerCase())) {
      derivedTags.push(t.toLowerCase());
    }
  }
  if (derivedTags.length === 0) derivedTags.push('monitored');

  return { problem, cause, solution, tags: derivedTags };
}

// Derive priority from friction score and recurrence relative to total volume
function derivePriority(frictionScore, recurrence, totalSessions) {
  const recurrencePercent = totalSessions > 0 ? (recurrence / totalSessions) * 100 : 0;
  
  // P1: friction >= 60 OR pattern represents > 15% of all sessions
  if (frictionScore >= 60 || recurrencePercent >= 15) return 'P1 Critico';
  // P2: friction >= 30 OR pattern represents > 8% of all sessions
  if (frictionScore >= 30 || recurrencePercent >= 8) return 'P2 Alto';
  // P3: friction >= 10 OR pattern represents > 3% of all sessions
  if (frictionScore >= 10 || recurrencePercent >= 3) return 'P3 Medio';
  return 'P4 Bajo';
}

const sessions = rawRows.map((row, idx) => {
  const sid = row.SessionId || `session_${idx}`;
  const product = row.Producto || 'No identificado';
  const stage = row.Etapa || 'Desconocido';
  const frictionScore = row.FrictionScore || 0;
  const recurrence = row._recurrence || 1;
  const squad = assignSquad(product, stage);
  const finding = deriveFinding(row);
  const priorityLabel = derivePriority(frictionScore, recurrence, totalFiltered);

  const ticket = `[TICKET-TI] ${squad} | ${priorityLabel}
Modulo: ${stage} (${product})
SessionID: ${sid}
Friccion: ${frictionScore}/100 | Recurrencia: ${recurrence}x

Problema: ${finding.problem}
Causa Raiz: ${finding.cause}
Solucion: ${finding.solution}`;

  return {
    id: sid,
    date: row.Fecha || new Date().toISOString().split('T')[0],
    product: product,
    device: row.Plataforma || "Desconocido",
    os: row.SO || "Desconocido",
    stage: stage,
    pagesCount: row["# pages"] || 0,
    durationSec: row["Tiempo real"] || 0,
    frictionScore: frictionScore,
    recurrenceCount: recurrence,
    priorityLabel: priorityLabel,
    tags: finding.tags,
    recordingUrl: row.RecordingUrl,
    collageUrl: row.VisualSummaryUrl,
    problem: finding.problem,
    cause: finding.cause,
    solution: finding.solution,
    humanComment: humanComments[sid] || row["Comentario Humano"] || "",
    ticket: ticket,
    origin: row.Origen || "",
    campaign: row["Campaña"] || "N/A",
    browser: row._browser || "",
    frictionType: row['Tipo de fricción'] || "none"
  };
});

// Sort by real friction score descending, then by recurrence
sessions.sort((a, b) => {
  if (b.frictionScore !== a.frictionScore) return b.frictionScore - a.frictionScore;
  return b.recurrenceCount - a.recurrenceCount;
});

const payload = {
  generatedAt: new Date().toISOString(),
  period: dateRange.from && dateRange.to
    ? `${dateRange.from} al ${dateRange.to}`
    : new Date().toISOString().split('T')[0],
  totalSessions: sessions.length,
  totalRawSessions: totalRaw,
  totalFiltered: totalFiltered,
  sessions: sessions
};

const jsonStr = JSON.stringify(payload, null, 2);
fs.writeFileSync(OUTPUT_DATA_PATH, jsonStr, 'utf8');
fs.writeFileSync(BRAIN_OUTPUT_DATA_PATH, jsonStr, 'utf8');

// Inject into HTML
if (fs.existsSync(HTML_REPORT_PATH)) {
  let htmlContent = fs.readFileSync(HTML_REPORT_PATH, 'utf8');
  const embeddedTag = `<script id="raw-report-data" type="application/json">${JSON.stringify(payload)}</script>`;
  
  if (htmlContent.includes('<script id="raw-report-data"')) {
    htmlContent = htmlContent.replace(/<script id="raw-report-data"[^>]*>[\s\S]*?<\/script>/, embeddedTag);
  } else {
    htmlContent = htmlContent.replace('</head>', `${embeddedTag}\n</head>`);
  }
  
  fs.writeFileSync(HTML_REPORT_PATH, htmlContent, 'utf8');
  fs.writeFileSync(CDN_HTML_REPORT_PATH, htmlContent, 'utf8');
  console.log(`Inyectadas ${sessions.length} sesiones en HTML (${totalRaw} crudas, ${totalFiltered} filtradas).`);
}

console.log(`Pipeline completado: ${sessions.length} sesiones procesadas.`);
