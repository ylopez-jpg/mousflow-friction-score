import { readFileSync, writeFileSync } from 'fs';

const SOURCE_FILE = 'last_sessions.json';
const OUTPUT_FILE = 'report_rows.json';

// --- 1. Leer fuente ---
let rawInput;
try {
  rawInput = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
} catch (err) {
  if (err.code === 'ENOENT') {
    console.error(`Error: no existe ${SOURCE_FILE}. Ejecuta primero: npm run filter:friction`);
  } else if (err instanceof SyntaxError) {
    console.error(`Error: ${SOURCE_FILE} no es un JSON válido.`);
  } else {
    console.error('Error al leer el archivo:', err.message);
  }
  process.exit(1);
}

// --- 2. Extraer sesiones ---
function extractSessions(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input;
  for (const key of ['sessions', 'data', 'recordings']) {
    if (Array.isArray(input[key])) return input[key];
  }
  return [];
}

const sessions = extractSessions(rawInput);

if (sessions.length === 0) {
  console.error('Error: no se detectaron sesiones en el archivo fuente.');
  process.exit(1);
}

// --- 3. Funciones de inferencia ---

function inferProducto(session) {
  const urls = session?.visitedUrls || [];
  const raw = JSON.stringify(session?.raw || {}).toLowerCase();

  const rules = [
    { name: 'Mascotas',  keywords: ['mascota', 'pet'] },
    { name: 'Moto',      keywords: ['moto'] },
    { name: 'Autos',     keywords: ['auto', 'car', 'vehiculo'] },
    { name: 'Vida',      keywords: ['vida'] },
    { name: 'Proteccion Celular', keywords: ['celular', 'maslow', 'proteccion'] },
    { name: 'Seguro Medico', keywords: ['medico', 'salud', 'hospitalario', 'gasto'] },
    { name: 'Ciclistas', keywords: ['ciclista', 'bici', 'bike'] }
  ];

  const counts = {};

  for (const url of urls) {
    const lower = url.toLowerCase();
    for (const rule of rules) {
      if (rule.keywords.some(k => lower.includes(k))) {
        counts[rule.name] = (counts[rule.name] || 0) + 1;
        break; // Cada URL solo cuenta para un producto
      }
    }
  }

  // Fallback por raw si no hubo matches en URLs
  if (Object.keys(counts).length === 0) {
    for (const rule of rules) {
      if (rule.keywords.some(k => raw.includes(k))) {
        counts[rule.name] = (counts[rule.name] || 0) + 1;
      }
    }
  }

  if (Object.keys(counts).length === 0) return 'No identificado';

  // Elegir producto con más páginas visitadas
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return sorted[0][0];
}

function inferPlataforma(session) {
  const device = String(session?.device || '').toLowerCase();
  const browser = String(session?.browser || '').toLowerCase();
  const os = String(session?.os || '').toLowerCase();

  if (device.includes('mobile') || device.includes('phone') || device.includes('android') || device.includes('ios') || device.includes('movil')) {
    return 'Movil';
  }
  if (device.includes('desktop') || device.includes('laptop') || device.includes('windows') || device.includes('mac')) {
    return 'Desktop';
  }
  // fallback por browser/os
  if (browser.includes('mobile') || os.includes('android') || os.includes('ios')) {
    return 'Movil';
  }
  if (os.includes('windows') || os.includes('mac') || os.includes('linux')) {
    return 'Desktop';
  }
  return 'No identificado';
}

function inferSO(session) {
  const os = session?.os;
  if (os) return os;

  const device = String(session?.device || '').toLowerCase();
  const browser = String(session?.browser || '').toLowerCase();
  const raw = JSON.stringify(session?.raw || {}).toLowerCase();
  const combined = device + ' ' + browser + ' ' + raw;

  if (combined.includes('windows')) return 'Windows';
  if (combined.includes('ios')) return 'iOS';
  if (combined.includes('android')) return 'Android';
  if (combined.includes('mac')) return 'Mac';
  if (combined.includes('linux')) return 'Linux';
  return 'No identificado';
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

function calcPages(session) {
  return session?.pagesCount ?? session?.visitedUrls?.length ?? 0;
}

function inferTipoFriccion(session) {
  const events = session?.frictionEvents || [];
  const tags = session?.tags || [];
  const raw = JSON.stringify(session?.raw || {}).toLowerCase();

  const allText = [
    ...events.map(e => typeof e === 'string' ? e : (e?.type || '')),
    ...tags.map(t => String(t)),
    raw
  ].join(' ').toLowerCase();

  if (allText.includes('dead click') || allText.includes('dead-click')) return 'Dead click';
  if (allText.includes('rage click') || allText.includes('rage-click') || allText.includes('retry') || allText.includes('reintento')) return 'Reintento';
  if (allText.includes('mouse out') || allText.includes('mouse-out') || allText.includes('mouseout')) return 'Mouse out';
  if (allText.includes('back') || allText.includes('back button') || allText.includes('retroceso')) return 'Retroceso';
  if (allText.includes('abandon') || allText.includes('exit') || allText.includes('bounce')) return 'Abandono';
  if (allText.includes('scroll')) return 'Scroll excesivo';
  if (allText.includes('error')) return 'Error visual';
  return 'No concluyente';
}

function buildDetalles(session, producto, etapa, tipoFriccion, pages) {
  const score = session?.frictionScore ?? 0;
  const events = session?.frictionEvents || [];
  const eventCount = events.length;

  let text = `Sesión con ${tipoFriccion.toLowerCase()} detectado en producto ${producto.toLowerCase()}. `;
  text += `Usuario en etapa "${etapa.toLowerCase()}" visitando ${pages} página${pages !== 1 ? 's' : ''}. `;
  text += `Friction score: ${score}. `;
  if (eventCount > 0) {
    text += `${eventCount} evento${eventCount !== 1 ? 's' : ''} de fricción registrado${eventCount !== 1 ? 's' : ''}.`;
  } else {
    text += 'Sin eventos de fricción específicos.';
  }

  // Limitar a ~20 palabras máximo
  const words = text.split(' ');
  if (words.length > 20) {
    return words.slice(0, 20).join(' ') + '...';
  }
  return text;
}

function calcConfidence(session) {
  const events = session?.frictionEvents || [];
  const tags = session?.tags || [];
  const score = session?.frictionScore ?? 0;

  const clearEvents = events.filter(e => {
    const type = typeof e === 'string' ? e : (e?.type || '');
    return ['dead click', 'dead-click', 'rage click', 'rage-click', 'error', 'abandon', 'bounce'].some(k => String(type).toLowerCase().includes(k));
  });

  if (clearEvents.length >= 2 || (clearEvents.length >= 1 && tags.length >= 1)) {
    return 'alta';
  }
  if (events.length > 0 || tags.length > 0) {
    return 'media';
  }
  if (score > 0) {
    return 'baja';
  }
  return 'baja';
}

// --- 4. Construir filas ---
const rows = sessions.map(session => {
  const producto = inferProducto(session);
  const plataforma = inferPlataforma(session);
  const so = inferSO(session);
  const etapa = inferEtapa(session);
  const pages = calcPages(session);
  const tipoFriccion = inferTipoFriccion(session);
  const detalles = buildDetalles(session, producto, etapa, tipoFriccion, pages);
  const confidence = calcConfidence(session);

  return {
    Fecha: session?.date || session?.startedAt?.split('T')[0] || '',
    Producto: producto,
    Plataforma: plataforma,
    SO: so,
    Etapa: etapa,
    '# pages': pages,
    'Tipo de fricción': tipoFriccion,
    Detalles: detalles,
    SessionId: session?.sessionId || '',
    RecordingUrl: session?.recordingUrl || session?.mediaUrl || '',
    FrictionScore: session?.frictionScore ?? 0,
    VisualSummary: 'No hubo evidencia visual disponible; análisis basado en metadata de Mouseflow.',
    Confidence: confidence
  };
});

// --- 5. Guardar ---
const output = {
  generatedAt: new Date().toISOString(),
  sourceFile: SOURCE_FILE,
  totalRead: sessions.length,
  rowsGenerated: rows.length,
  rows
};

writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2));

// --- 6. Resumen ---
console.log('========================================');
console.log('Mouseflow UX Analyzer - Paso 8');
console.log('Generación de reporte metadata-only');
console.log('========================================\n');
console.log('Sesiones leídas:', sessions.length);
console.log('Filas generadas:', rows.length);

const productos = [...new Set(rows.map(r => r.Producto))];
console.log('Productos detectados:', productos.join(', '));

const tiposFriccion = [...new Set(rows.map(r => r['Tipo de fricción']))];
console.log('Tipos de fricción detectados:', tiposFriccion.join(', '));

console.log('\nPrimeros 3 resultados:');
console.log(JSON.stringify(rows.slice(0, 3), null, 2));
console.log(`\nGuardado en: ${OUTPUT_FILE}`);
