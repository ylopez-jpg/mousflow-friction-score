/**
 * Fix completo del AI Agent:
 * 1. Agrega System Prompt al AI Agent
 * 2. Configura el prompt con los datos de la fila
 * 3. Asegura que el output fluya correctamente al parser
 */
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
  const h = { Cookie: cookies, 'Content-Type': 'application/json' };

  // Desactivar
  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, { method: 'PATCH', headers: h, body: JSON.stringify({ active: false }) });

  // Obtener workflow
  const wfRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, { headers: h });
  const workflow = (await wfRes.json()).data;

  // ─── FIX AI Agent ───
  const agentNode = workflow.nodes.find(n => n.name === 'AI Agent');
  if (agentNode) {
    console.log('✏️  Configurando AI Agent con System Prompt y datos de entrada...');
    
    agentNode.parameters = {
      text: `=Analiza esta sesión de Mouseflow y genera un dictamen revisado incorporando el feedback humano.

DATOS DE LA SESIÓN:
- Fila: {{ $json.rowIndex }}
- Fecha: {{ $json.fecha }}
- Producto: {{ $json.producto }}
- Plataforma: {{ $json.plataforma }}
- SO: {{ $json.so }}
- Etapa: {{ $json.etapa }}
- Tipo de fricción: {{ $json.tipoFriccion }}
- Origen: {{ $json.origen }}
- Campaña: {{ $json.campana }}
- Tiempo real: {{ $json.tiempoReal }}
- Páginas: {{ $json.pages }}

ANÁLISIS PREVIO DE LA IA:
{{ $json.detalles }}

COMENTARIO DEL REVISOR HUMANO:
{{ $json.comentario }}

INSTRUCCIONES:
1. Lee el análisis previo y el comentario del humano
2. Genera un dictamen revisado que incorpore la observación del humano
3. Sé conciso (máximo 150 palabras)
4. Escribe en español profesional
5. Enfócate en el problema de UX real y sugiere una mejora accionable
6. NO repitas el análisis previo textualmente, mejóralo con el feedback`,
      options: {
        systemMessage: `Eres un analista UX senior experto en Mouseflow y análisis de fricción de usuarios.
Tu rol es revisar análisis de sesiones de Mouseflow incorporando feedback de revisores humanos.
Responde SOLO con el dictamen revisado, sin preámbulos ni explicaciones extra.
Máximo 150 palabras. Idioma: español.`,
      },
    };
    console.log('  ✅ System Prompt configurado');
    console.log('  ✅ Input text con datos de la fila');
  }

  // ─── Verificar que Parsear Respuesta AI lee correctamente el output ───
  const parseNode = workflow.nodes.find(n => n.name === 'Parsear Respuesta AI');
  if (parseNode) {
    console.log('✏️  Verificando "Parsear Respuesta AI"...');
    parseNode.parameters.jsCode = `// ── Parsear respuesta del AI Agent (Claude) ──
const agentResponse = $input.first().json;
const originalData = $('De a 1 fila').first().json;

// El AI Agent devuelve el texto en "output"
let responseText = agentResponse.output || agentResponse.text || agentResponse.response || '';

// Si vino vacío, intentar stringify
if (!responseText && typeof agentResponse === 'object') {
  const keys = Object.keys(agentResponse);
  console.log('AI Agent keys:', keys.join(', '));
  // Buscar en cualquier key que tenga texto largo
  for (const key of keys) {
    const val = agentResponse[key];
    if (typeof val === 'string' && val.length > 20) {
      responseText = val;
      break;
    }
  }
}

if (!responseText) {
  responseText = '[Sin respuesta del AI Agent] ' + JSON.stringify(agentResponse).substring(0, 300);
}

const fechaRevision = new Date().toISOString().split('T')[0];

return [{
  json: {
    filaOrigen: originalData.rowIndex,
    fecha: originalData.fecha,
    producto: originalData.producto,
    plataforma: originalData.plataforma,
    recordingUrl: originalData.recordingUrl,
    comentarioHumano: originalData.comentario,
    analisisRevisado: responseText,
    responsable: originalData.responsable,
    fechaRevision: fechaRevision,
    estadoCol: originalData.estadoCol,
    rowIndex: originalData.rowIndex,
  }
}];`;
    console.log('  ✅ Parser actualizado');
  }

  // ─── Guardar y reactivar ───
  console.log('\n📤 Guardando...');
  const updateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify(workflow),
  });

  if (!updateRes.ok) {
    console.error('❌', (await updateRes.text()).substring(0, 500));
    return;
  }
  console.log('✅ Guardado');

  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify({ active: true }),
  });
  console.log('🟢 Reactivado');
  console.log(`\n🔗 ${N8N_URL}/workflow/${WORKFLOW_ID}`);
}

main().catch(e => console.error('[FATAL]', e.message));
