/**
 * Arregla el workflow para que funcione con el AI Agent (Claude) 
 * en vez del nodo HTTP de Gemini original.
 * 
 * Problemas:
 * 1. "Parsear Respuesta Gemini" lee formato Gemini, pero Claude devuelve output directo
 * 2. "Construir Resumen" referencia $('Parsear Respuesta Gemini') que no se ejecuta
 * 3. "Leer Tabla gral" está deshabilitado
 */
const dotenv = require('dotenv');
dotenv.config();

const N8N_URL = process.env.N8N.replace(/\/$/, '');
const WORKFLOW_ID = 'RA1FzFmdlbGIdHpA';

async function main() {
  // 1. Login
  const lr = await fetch(`${N8N_URL}/rest/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      emailOrLdapLoginId: process.env.N8N_EMAIL,
      password: process.env.N8N_TOKEN,
    }),
  });
  const cookies = lr.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const authHeaders = { Cookie: cookies, 'Content-Type': 'application/json' };

  // Desactivar
  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: authHeaders, body: JSON.stringify({ active: false }),
  });
  console.log('⏸️  Workflow desactivado');

  // 2. Obtener workflow
  const wfRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, { headers: authHeaders });
  const wfBody = await wfRes.json();
  const workflow = wfBody.data || wfBody;
  console.log('📋 Nodos:', workflow.nodes.length);

  // 3. Arreglar nodos
  workflow.nodes = workflow.nodes.map(node => {

    // ── FIX 1: Renombrar "Parsear Respuesta Gemini" → "Parsear Respuesta AI Agent" ──
    // Reescribir para leer output del AI Agent (Claude) en vez de Gemini
    if (node.id === 'parse-gemini') {
      console.log('✏️  Arreglando "Parsear Respuesta Gemini" → ahora lee output de AI Agent');
      node.name = 'Parsear Respuesta AI';
      node.parameters.jsCode = `// ── Parsear respuesta del AI Agent (Claude/Gemini) ──
const agentResponse = $input.first().json;
const originalData = $('De a 1 fila').first().json;

// El AI Agent devuelve el texto en "output"
let responseText = agentResponse.output || agentResponse.text || '';

// Si vino vacío, intentar otros campos
if (!responseText) {
  responseText = JSON.stringify(agentResponse).substring(0, 500);
}

// Intentar parsear JSON de la respuesta (si el AI devolvió JSON)
function extractJson(text) {
  if (!text) return null;
  const codeBlock = text.match(/\\\`\\\`\\\`json\\\\s*([\\\\s\\\\S]*?)\\\\s*\\\`\\\`\\\`/);
  if (codeBlock) { try { return JSON.parse(codeBlock[1].trim()); } catch {} }
  const generic = text.match(/\\\`\\\`\\\`\\\\s*([\\\\s\\\\S]*?)\\\\s*\\\`\\\`\\\`/);
  if (generic) { try { return JSON.parse(generic[1].trim()); } catch {} }
  try { return JSON.parse(text.trim()); } catch { return null; }
}

const parsed = extractJson(responseText);
const analisisRevisado = parsed?.analisisRevisado || responseText.substring(0, 1000);

const fechaRevision = new Date().toISOString().split('T')[0];

return [{
  json: {
    filaOrigen: originalData.rowIndex,
    fecha: originalData.fecha,
    producto: originalData.producto,
    plataforma: originalData.plataforma,
    recordingUrl: originalData.recordingUrl,
    comentarioHumano: originalData.comentario,
    analisisRevisado: analisisRevisado,
    responsable: originalData.responsable,
    fechaRevision: fechaRevision,
    estadoCol: originalData.estadoCol,
    rowIndex: originalData.rowIndex,
  }
}];`;
    }

    // ── FIX 2: "Construir Resumen" → Leer del nodo renombrado ──
    if (node.id === 'build-summary') {
      console.log('✏️  Arreglando "Construir Resumen" → referencia "Parsear Respuesta AI"');
      node.parameters.jsCode = `// ── Construir resumen de revisiones procesadas ──
// Leer del nodo "Parsear Respuesta AI" (antes era "Parsear Respuesta Gemini")
let allItems;
try {
  allItems = $('Parsear Respuesta AI').all();
} catch(e) {
  // Fallback: leer de De a 1 fila
  allItems = $('De a 1 fila').all();
}

const totalProcesadas = allItems.length;
const resumen = allItems.map((item, i) => {
  const d = item.json;
  const comentario = (d.comentarioHumano || d.comentario || '').substring(0, 60);
  return \`\${i+1}. Fila \${d.filaOrigen || d.rowIndex || '?'} (\${d.producto || '?'}) — \${comentario}...\`;
}).join('\\n');

const fechaHora = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });

return [{
  json: {
    subject: \`🔄 Mouseflow: \${totalProcesadas} revisión(es) procesada(s) - \${fechaHora}\`,
    body: \`Se procesaron \${totalProcesadas} comentarios con re-análisis de IA:\\n\\n\${resumen}\\n\\nRevisa los resultados en la pestaña "Revisiones" del Google Sheet.\`,
    totalProcesadas
  }
}];`;
    }

    // ── FIX 3: Habilitar "Leer Tabla gral" ──
    if (node.id === 'read-sheets') {
      if (node.disabled) {
        console.log('✏️  Habilitando "Leer Tabla gral" (estaba disabled)');
        delete node.disabled;
      }
    }

    return node;
  });

  // 4. Actualizar conexiones — renombrar "Parsear Respuesta Gemini" a "Parsear Respuesta AI"
  const oldName = 'Parsear Respuesta Gemini';
  const newName = 'Parsear Respuesta AI';

  // Renombrar en las conexiones "from"
  if (workflow.connections[oldName]) {
    workflow.connections[newName] = workflow.connections[oldName];
    delete workflow.connections[oldName];
    console.log('✏️  Conexiones from renombradas');
  }

  // Renombrar en las conexiones "to" (dentro de cada nodo)
  for (const [fromNode, conns] of Object.entries(workflow.connections)) {
    if (conns.main) {
      for (const outputs of conns.main) {
        for (const conn of outputs) {
          if (conn.node === oldName) {
            conn.node = newName;
            console.log(`✏️  Conexión ${fromNode} → ${newName} renombrada`);
          }
        }
      }
    }
  }

  // 5. Guardar
  console.log('\n📤 Guardando workflow...');
  const updateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify(workflow),
  });

  if (!updateRes.ok) {
    console.error('❌ Error:', (await updateRes.text()).substring(0, 500));
    return;
  }
  console.log('✅ Workflow guardado');

  // 6. Reactivar
  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: authHeaders, body: JSON.stringify({ active: true }),
  });
  console.log('🟢 Workflow reactivado');
  console.log(`\n🔗 ${N8N_URL}/workflow/${WORKFLOW_ID}`);
}

main().catch(e => console.error('[FATAL]', e.message));
