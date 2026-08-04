/**
 * REDISEÑO SIMPLIFICADO del workflow:
 * 
 * En vez del flujo complejo:
 *   Webhook → Leer Sheet → Filtrar → Batch → AI Agent → Parse → Write → Mark
 * 
 * Usamos un flujo directo:
 *   Webhook (con datos de la fila) → AI Agent → Write → Mark
 * 
 * El Apps Script YA envía los datos de la fila en el webhook payload,
 * así que no necesitamos volver a leer el Sheet completo.
 */
const dotenv = require('dotenv');
dotenv.config();

const N8N_URL = process.env.N8N.replace(/\/$/, '');
const WORKFLOW_ID = 'RA1FzFmdlbGIdHpA';
const SHEET_ID = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';

async function main() {
  const lr = await fetch(`${N8N_URL}/rest/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ emailOrLdapLoginId: process.env.N8N_EMAIL, password: process.env.N8N_TOKEN }),
  });
  const cookies = lr.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const h = { Cookie: cookies, 'Content-Type': 'application/json' };

  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify({ active: false }),
  });
  console.log('⏸️  Desactivado');

  const googleCreds = {
    googleSheetsOAuth2Api: {
      id: 'Upg7Ij5qRbdmLA1p',
      name: 'Google Sheets (ovargas@woowtodobien.com)',
    },
  };

  const anthropicCreds = {
    anthropicApi: {
      id: 'c7I8XuUlQVxkHPjY',
      name: 'Claude Relay',
    },
  };

  // Build simplified workflow
  const simplifiedWorkflow = {
    name: 'Mouseflow - Trigger por Comentarios (Human-in-the-Loop)',
    active: false,
    nodes: [
      // 1. Webhook trigger
      {
        id: 'webhook-trigger',
        name: '🔔 Webhook (Google Sheets)',
        type: 'n8n-nodes-base.webhook',
        typeVersion: 2,
        position: [0, 0],
        webhookId: '9db2e725-44d9-42c1-8a5b-c08e6efd84c7',
        parameters: {
          path: 'mouseflow-comment',
          httpMethod: 'POST',
          responseMode: 'onReceived',
          responseData: 'allEntries',
          options: {},
        },
      },
      // 2. Preparar datos del webhook para el AI Agent
      {
        id: 'prepare-data',
        name: '📋 Preparar Datos',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [220, 0],
        parameters: {
          jsCode: `// Extraer datos del payload del webhook (enviado por Apps Script)
const webhook = $input.first().json;
const body = webhook.body || webhook;

// El Apps Script envía: { event, row, comentario, rowData: {...} }
const rowData = body.rowData || {};
const row = body.row || 0;
const comentario = body.comentario || '';

// Si no hay comentario, detener
if (!comentario || comentario === 'test') {
  console.log('Sin comentario válido, deteniendo');
  return [];
}

console.log('Procesando fila', row, '- Comentario:', comentario.substring(0, 50));

return [{
  json: {
    rowIndex: row,
    fecha: String(rowData['Fecha'] || ''),
    producto: String(rowData['Producto'] || ''),
    plataforma: String(rowData['Plataforma'] || ''),
    so: String(rowData['SO'] || ''),
    etapa: String(rowData['Etapa'] || ''),
    tipoFriccion: String(rowData['Tipo de fricción'] || ''),
    origen: String(rowData['Origen'] || ''),
    campana: String(rowData['Campaña'] || ''),
    tiempoReal: String(rowData['Tiempo real'] || ''),
    pages: String(rowData['# pages'] || ''),
    detalles: String(rowData['Detalles'] || ''),
    recordingUrl: String(rowData[''] || rowData['col_12'] || ''),
    comentario: String(comentario),
    responsable: String(rowData['Responsable'] || ''),
  }
}];`,
        },
      },
      // 3. AI Agent (Claude)
      {
        id: 'ai-agent',
        name: '🧠 AI Agent',
        type: '@n8n/n8n-nodes-langchain.agent',
        typeVersion: 3,
        position: [440, 0],
        parameters: {
          text: `=Analiza esta sesión de Mouseflow e incorpora el feedback humano.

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

ANÁLISIS PREVIO:
{{ $json.detalles }}

COMENTARIO DEL REVISOR:
{{ $json.comentario }}

Genera un dictamen revisado conciso (máximo 150 palabras) en español que incorpore el feedback del revisor. Enfócate en el problema UX real y sugiere mejoras accionables.`,
          options: {
            systemMessage: 'Eres un analista UX senior experto en Mouseflow. Responde SOLO con el dictamen revisado, sin preámbulos. Máximo 150 palabras. Idioma: español.',
          },
        },
      },
      // 3b. Anthropic Model (sub-node)
      {
        id: 'anthropic-model',
        name: 'Anthropic Chat Model',
        type: '@n8n/n8n-nodes-langchain.lmChatAnthropic',
        typeVersion: 1.3,
        position: [340, 250],
        parameters: {
          model: {
            __rl: true,
            mode: 'list',
            value: 'claude-sonnet-4-5-20250929',
            cachedResultName: 'Claude Sonnet 4.5',
          },
          options: {},
        },
        credentials: anthropicCreds,
      },
      // 4. Preparar fila para Revisiones
      {
        id: 'build-revision',
        name: '📝 Construir Revisión',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [660, 0],
        parameters: {
          jsCode: `const aiResponse = $input.first().json;
const originalData = $('📋 Preparar Datos').first().json;

const analisis = aiResponse.output || aiResponse.text || JSON.stringify(aiResponse).substring(0, 500);
const fechaRevision = new Date().toISOString().split('T')[0];

return [{
  json: {
    filaOrigen: originalData.rowIndex,
    fecha: originalData.fecha,
    producto: originalData.producto,
    plataforma: originalData.plataforma,
    recordingUrl: originalData.recordingUrl,
    comentarioHumano: originalData.comentario,
    analisisRevisado: analisis,
    responsable: originalData.responsable,
    fechaRevision: fechaRevision,
    rowIndex: originalData.rowIndex,
  }
}];`,
        },
      },
      // 5. Escribir en Revisiones
      {
        id: 'write-revisiones',
        name: '📊 Escribir en Revisiones',
        type: 'n8n-nodes-base.googleSheets',
        typeVersion: 4.5,
        position: [880, 0],
        parameters: {
          operation: 'append',
          documentId: { __rl: true, mode: 'id', value: SHEET_ID },
          sheetName: { __rl: true, mode: 'name', value: 'Revisiones' },
          columns: {
            mappingMode: 'defineBelow',
            value: {
              'Fila Origen': '={{ $json.filaOrigen }}',
              'Fecha': '={{ $json.fecha }}',
              'Producto': '={{ $json.producto }}',
              'Plataforma': '={{ $json.plataforma }}',
              'RecordingUrl': '={{ $json.recordingUrl }}',
              'Comentario Humano': '={{ $json.comentarioHumano }}',
              'Análisis Revisado': '={{ $json.analisisRevisado }}',
              'Revisado por': '={{ $json.responsable }}',
              'Fecha de Revisión': '={{ $json.fechaRevision }}',
            },
          },
          options: {},
        },
        credentials: googleCreds,
      },
      // 6. Marcar como Revisado en Tabla gral
      {
        id: 'mark-reviewed',
        name: '✅ Marcar Revisado',
        type: 'n8n-nodes-base.googleSheets',
        typeVersion: 4.5,
        position: [1100, 0],
        parameters: {
          operation: 'update',
          documentId: { __rl: true, mode: 'id', value: SHEET_ID },
          sheetName: { __rl: true, mode: 'name', value: 'Tabla gral' },
          columns: {
            mappingMode: 'defineBelow',
            value: {
              'row_number': '={{ $json.rowIndex }}',
              'Estado ': '✅ Revisado',
            },
          },
          options: {
            cellFormat: 'USER_ENTERED',
          },
        },
        credentials: googleCreds,
      },
    ],
    connections: {
      '🔔 Webhook (Google Sheets)': {
        main: [[{ node: '📋 Preparar Datos', type: 'main', index: 0 }]],
      },
      '📋 Preparar Datos': {
        main: [[{ node: '🧠 AI Agent', type: 'main', index: 0 }]],
      },
      'Anthropic Chat Model': {
        ai_languageModel: [[{ node: '🧠 AI Agent', type: 'ai_languageModel', index: 0 }]],
      },
      '🧠 AI Agent': {
        main: [[{ node: '📝 Construir Revisión', type: 'main', index: 0 }]],
      },
      '📝 Construir Revisión': {
        main: [[{ node: '📊 Escribir en Revisiones', type: 'main', index: 0 }]],
      },
      '📊 Escribir en Revisiones': {
        main: [[{ node: '✅ Marcar Revisado', type: 'main', index: 0 }]],
      },
    },
    settings: {
      executionOrder: 'v1',
      saveDataSuccessExecution: 'all',
      saveDataErrorExecution: 'all',
    },
  };

  console.log('📤 Reemplazando workflow completo...');
  const updateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify(simplifiedWorkflow),
  });

  if (!updateRes.ok) {
    console.error('❌', (await updateRes.text()).substring(0, 500));
    return;
  }
  console.log('✅ Workflow simplificado guardado');

  // Activar
  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify({ active: true }),
  });
  console.log('🟢 Activado');
  console.log(`\n🔗 ${N8N_URL}/workflow/${WORKFLOW_ID}`);
}

main().catch(e => console.error('[FATAL]', e.message));
