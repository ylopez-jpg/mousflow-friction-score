import { readFileSync, writeFileSync } from 'fs';

// --- 1. Leer el archivo fuente ---
const SOURCE_FILE = 'mouseflow_sessions_raw.json';
const OUTPUT_FILE = 'last_sessions.json';

// Limite configurable: node filter-friction.js --limit 20 (default 10)
const limitArg = process.argv.find(a => a.startsWith('--limit='));
const LIMIT = limitArg ? parseInt(limitArg.split('=')[1], 10) : 10;

let rawInput;
try {
  rawInput = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
} catch (err) {
  if (err.code === 'ENOENT') {
    console.error(`Error: no existe el archivo ${SOURCE_FILE}. Ejecuta primero: node mouseflow.js`);
  } else if (err instanceof SyntaxError) {
    console.error(`Error: ${SOURCE_FILE} no es un JSON válido.`);
  } else {
    console.error('Error al leer el archivo:', err.message);
  }
  process.exit(1);
}

// --- 2. Extraer sesiones de cualquier formato ---
function extractSessions(input) {
  if (!input) return [];

  if (Array.isArray(input)) {
    return input;
  }

  // Soportar wrappers: sessions, data, recordings
  const wrappers = ['sessions', 'data', 'recordings'];
  for (const key of wrappers) {
    if (Array.isArray(input[key])) {
      return input[key];
    }
  }

  return [];
}

const sessions = extractSessions(rawInput);

if (sessions.length === 0) {
  console.error('Error: no se detectaron sesiones en el archivo fuente.');
  process.exit(1);
}

// --- 3. Criterios de alta fricción ---
const HIGH_FRICTION_LABELS = ['Very Unhappy', 'Unhappy'];
const HIGH_FRICTION_TAGS = ['Very Unhappy', 'Unhappy', 'friction', 'rage', 'dead'];
const HIGH_FRICTION_EVENTS = ['dead click', 'rage click', 'error', 'friction', 'mouse out', 'abandon', 'back', 'scroll'];

function hasHighFriction(session) {
  const label = session?.frictionLabel || '';
  const score = Number(session?.frictionScore ?? 0);
  const tags = session?.tags || [];
  const events = session?.frictionEvents || [];

  // Criterio 1: frictionLabel contiene Very Unhappy o Unhappy
  if (HIGH_FRICTION_LABELS.some(l => label.toLowerCase().includes(l.toLowerCase()))) {
    return true;
  }

  // Criterio 2: frictionScore >= 4
  if (!Number.isNaN(score) && score >= 4) {
    return true;
  }

  // Criterio 3: tags contiene palabras clave
  if (Array.isArray(tags) && tags.some(tag =>
    HIGH_FRICTION_TAGS.some(keyword =>
      String(tag).toLowerCase().includes(keyword.toLowerCase())
    )
  )) {
    return true;
  }

  // Criterio 4: frictionEvents contiene palabras clave
  if (Array.isArray(events) && events.some(event => {
    const eventType = typeof event === 'string' ? event : (event?.type || '');
    return HIGH_FRICTION_EVENTS.some(keyword =>
      String(eventType).toLowerCase().includes(keyword.toLowerCase())
    );
  })) {
    return true;
  }

  return false;
}

// --- 4. Normalizar sesión filtrada ---
function normalizeFilteredSession(session) {
  // Convertir variables de array a objeto si es necesario
  let variablesObj = {};
  const rawVars = session?.variables || [];
  if (Array.isArray(rawVars)) {
    for (const v of rawVars) {
      const parts = String(v).split('=');
      if (parts.length >= 2) {
        variablesObj[parts[0]] = parts.slice(1).join('=');
      }
    }
  } else if (rawVars && typeof rawVars === 'object') {
    variablesObj = rawVars;
  }

  const pViews = session?.pageViews || [];
  const vUrls = session?.visitedUrls && session.visitedUrls.length > 0
    ? session.visitedUrls
    : pViews.map(pv => pv.uri);

  return {
    sessionId:       session?.sessionId        || session?.id        || null,
    recordingUrl:    session?.recordingUrl     || session?.playbackUrl  || null,
    date:            session?.date             || session?.created   || null,
    frictionScore:   session?.frictionScore    ?? session?.friction  ?? 0,
    frictionLabel:   session?.frictionLabel    || 'unknown',
    frictionEvents:  session?.frictionEvents   || [],
    device:          session?.device           || null,
    os:              session?.os               || null,
    osVersion:       session?.osVersion        || null,
    browser:         session?.browser          || null,
    browserVersion:  session?.browserVersion   || null,
    pagesCount:      session?.pagesCount       ?? session?.pages     ?? pViews.length ?? 0,
    visitedUrls:     vUrls,
    duration:        session?.duration         ?? 0,
    engagementTime:  session?.engagementTime   ?? 0,
    tags:            session?.tags             || [],
    city:            session?.city             || null,
    referrer:        session?.referrer         || null,
    referrerType:    session?.referrerType     || 'unknown',
    variables:       variablesObj,
    screenRes:       session?.screenRes        || null,
    entryUrl:        session?.entryUrl         || (pViews[0] ? pViews[0].uri : null),
    entryPage:       session?.entryPage        || null,
    mediaUrl:        session?.mediaUrl         || session?.recordingUrl || null,
    hasMedia:        Boolean(session?.hasMedia  || session?.recordingUrl),
    raw:             session?.raw              || session
  };
}

function inferEtapa(session) {
  const urls = (session?.visitedUrls || []).join(' ').toLowerCase();
  const raw = JSON.stringify(session?.raw || {}).toLowerCase();
  const combined = urls + ' ' + raw;

  const postRegistro = ['registro', 'signup', 'login', 'cotizacion', 'quote', 'form', 'checkout'];
  if (postRegistro.some(term => combined.includes(term))) {
    return 'Después de registro';
  }
  return 'Antes de registro';
}

// --- 5. Filtrar y ordenar con priorización de etapa y eliminación de falsos positivos ---
const filteredAll = sessions
  .filter(hasHighFriction)
  .map(normalizeFilteredSession)
  .map(s => ({
    ...s,
    etapa: inferEtapa(s)
  }))
  .filter(s => {
    // Evitar falsos positivos (falsos abandonos):
    // Si duró menos de 15 segundos y solo vio 1 página, sin tags de fricción explícitos (rage/dead click)
    // y con un score menor a 2, se descarta como rebote normal.
    const isShortBounce = s.engagementTime < 15000 && s.pagesCount <= 1;
    const hasExplicitFriction = s.tags.some(t => ['dead-click', 'click-rage', 'rage', 'dead'].includes(t.toLowerCase())) ||
                                s.frictionScore >= 2;
    
    if (isShortBounce && !hasExplicitFriction) {
      return false; // Excluir falso positivo
    }
    return true;
  });

const filtered = filteredAll
  .sort((a, b) => {
    // Prioridad 1: "Después de registro"
    const aPost = a.etapa === 'Después de registro' ? 1 : 0;
    const bPost = b.etapa === 'Después de registro' ? 1 : 0;
    if (bPost !== aPost) return bPost - aPost;
    
    // Prioridad 2: Friction Score descendente
    if (b.frictionScore !== a.frictionScore) return b.frictionScore - a.frictionScore;
    
    // Prioridad 3: Tiempo de interacción descendente
    return b.engagementTime - a.engagementTime;
  })
  .slice(0, LIMIT);

// --- 6. Guardar resultado ---
const output = {
  generatedAt: new Date().toISOString(),
  sourceFile: SOURCE_FILE,
  totalRead: sessions.length,
  highFrictionCount: filteredAll.length,
  limitApplied: LIMIT,
  sessionsKept: filtered.length,
  sessions: filtered
};

writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2));

// --- 7. Imprimir resumen ---
console.log('========================================');
console.log('Mouseflow UX Analyzer - Paso 7');
console.log('Filtrado de sesiones con alta fricción');
console.log('========================================\n');
console.log('Sesiones totales leídas:', sessions.length);
console.log('Sesiones con fricción alta:', filteredAll.length);
console.log('Porcentaje de fricción:', sessions.length > 0
  ? ((filteredAll.length / sessions.length) * 100).toFixed(2) + '%'
  : 'N/A'
);
console.log('Limite configurado:', LIMIT);
console.log('Sesiones guardadas (top friction score):', filtered.length);

if (filtered.length === 0) {
  console.log('\nNo se encontraron sesiones con fricción alta para este período.');
} else {
  console.log('\nTop 3 resultados por friction score:');
  console.log(JSON.stringify(filtered.slice(0, 3), null, 2));
  console.log(`\nGuardado en: ${OUTPUT_FILE}`);
}
