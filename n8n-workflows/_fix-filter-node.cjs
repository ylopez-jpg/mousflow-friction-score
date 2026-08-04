const dotenv = require('dotenv');
dotenv.config();

const N8N_URL = process.env.N8N.replace(/\/$/, '');
const WORKFLOW_ID = 'RA1FzFmdlbGIdHpA';

async function main() {
  const lr = await fetch(`${N8N_URL}/rest/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ emailOrLdapLoginId: process.env.N8N_EMAIL, password: process.env.N8N_TOKEN }),
  });
  const cookies = lr.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const authHeaders = { Cookie: cookies, 'Content-Type': 'application/json' };

  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: authHeaders, body: JSON.stringify({ active: false }),
  });

  const wfRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, { headers: authHeaders });
  const workflow = (await wfRes.json()).data || (await wfRes.json());

  // Fix: "Filtrar Comentarios Pendientes" - cast all values to String before .trim()
  const filterNode = workflow.nodes.find(n => n.id === 'filter-comments');
  if (filterNode) {
    console.log('✏️  Arreglando "Filtrar Comentarios Pendientes"...');
    filterNode.parameters.jsCode = `// ── Filtrar filas con Comentario pendiente de revisión ──
const items = $input.all();

if (items.length === 0) {
  return [];
}

const sampleKeys = Object.keys(items[0].json);
console.log('Columnas detectadas:', sampleKeys.join(', '));

function findColumn(keys, aliases) {
  return keys.find(k => {
    const kLower = k.toLowerCase().trim();
    return aliases.some(a => kLower === a || kLower.includes(a));
  }) || null;
}

const COL = {
  FECHA: findColumn(sampleKeys, ['fecha']),
  PRODUCTO: findColumn(sampleKeys, ['producto']),
  PLATAFORMA: findColumn(sampleKeys, ['plataforma']),
  SO: findColumn(sampleKeys, ['so', 'sistema operativo']),
  ETAPA: findColumn(sampleKeys, ['etapa']),
  PAGES: findColumn(sampleKeys, ['# pages', 'pages', 'paginas']),
  TIPO_FRICCION: findColumn(sampleKeys, ['tipo de fricción', 'tipo de friccion']),
  ORIGEN: findColumn(sampleKeys, ['origen']),
  CAMPANA: findColumn(sampleKeys, ['campaña', 'campana']),
  TIEMPO_REAL: findColumn(sampleKeys, ['tiempo real']),
  DETALLES: findColumn(sampleKeys, ['detalles']),
  RECORDING_URL: findColumn(sampleKeys, ['recordingurl', 'recording url', 'recording']),
  COMENTARIOS: findColumn(sampleKeys, ['comentarios', 'comentario']),
  RESPONSABLE: findColumn(sampleKeys, ['responsable', 'revisor']),
  ESTADO: findColumn(sampleKeys, ['estado']),
};

console.log('Columna Comentarios:', COL.COMENTARIOS);
console.log('Columna Estado:', COL.ESTADO);

if (!COL.COMENTARIOS) {
  console.log('ERROR: No se encontró columna Comentarios');
  return [];
}

// Helper: convertir cualquier valor a string seguro
function safeStr(val) {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

const pendientes = [];

for (let i = 0; i < items.length; i++) {
  const row = items[i].json;
  const comentario = safeStr(row[COL.COMENTARIOS]);
  const estado = COL.ESTADO ? safeStr(row[COL.ESTADO]) : '';

  if (comentario.length > 0 && !estado.includes('✅') && !estado.toLowerCase().includes('revisado')) {
    pendientes.push({
      rowIndex: i + 2,
      fecha: safeStr(row[COL.FECHA]),
      producto: safeStr(row[COL.PRODUCTO]),
      plataforma: safeStr(row[COL.PLATAFORMA]),
      so: safeStr(row[COL.SO]),
      etapa: safeStr(row[COL.ETAPA]),
      pages: safeStr(row[COL.PAGES]),
      tipoFriccion: safeStr(row[COL.TIPO_FRICCION]),
      origen: safeStr(row[COL.ORIGEN]),
      campana: safeStr(row[COL.CAMPANA]),
      tiempoReal: safeStr(row[COL.TIEMPO_REAL]),
      detalles: safeStr(row[COL.DETALLES]),
      recordingUrl: safeStr(row[COL.RECORDING_URL]),
      comentario: comentario,
      responsable: COL.RESPONSABLE ? safeStr(row[COL.RESPONSABLE]) : '',
      estadoCol: COL.ESTADO || 'Estado',
    });
  }
}

console.log('Filas pendientes:', pendientes.length);

if (pendientes.length === 0) {
  return [];
}

return pendientes.map(p => ({ json: p }));`;
  }

  // Guardar
  console.log('📤 Guardando...');
  const updateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: authHeaders, body: JSON.stringify(workflow),
  });

  if (!updateRes.ok) {
    console.error('❌', (await updateRes.text()).substring(0, 500));
    return;
  }
  console.log('✅ Workflow guardado');

  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: authHeaders, body: JSON.stringify({ active: true }),
  });
  console.log('🟢 Reactivado');
}

main().catch(e => console.error(e.message));
