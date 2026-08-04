/**
 * Restaura el diseño original del workflow en lotes (batching),
 * pero corrigiendo la conexión del nodo "De a 1 fila" (split-batches)
 * para que use el puerto correcto:
 * - "loop" -> "AI Agent"
 * - "done" -> "Construir Resumen"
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

  const restoredWorkflow = {
    name: 'Mouseflow - Trigger por Comentarios (Human-in-the-Loop)',
    active: false,
    nodes: [
      {
        id: 'webhook-trigger',
        name: '🔔 Webhook (Google Sheets)',
        type: 'n8n-nodes-base.webhook',
        typeVersion: 2,
        position: [-272, -16],
        webhookId: '9db2e725-44d9-42c1-8a5b-c08e6efd84c7',
        parameters: {
          path: 'mouseflow-comment',
          httpMethod: 'POST',
          responseMode: 'onReceived',
          responseData: 'allEntries',
          options: {},
        },
      },
      {
        parameters: {
          operation: 'read',
          documentId: {
            __rl: true,
            mode: 'id',
            value: SHEET_ID,
          },
          sheetName: {
            __rl: true,
            mode: 'name',
            value: 'Tabla gral',
          },
          options: {
            range: 'A1:P10000',
          },
        },
        id: 'read-sheets',
        name: 'Leer Tabla gral',
        type: 'n8n-nodes-base.googleSheets',
        typeVersion: 4.5,
        position: [-48, -16],
        credentials: googleCreds,
      },
      {
        parameters: {
          jsCode: `// ── Filtrar filas con Comentario pendiente de revisión ──
const items = $input.all();

if (items.length === 0) {
  return [];
}

const sampleKeys = Object.keys(items[0].json);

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
  ESTADO: findColumn(sampleKeys, ['estado', 'revisión', 'revision']),
};

if (!COL.COMENTARIOS) {
  return [];
}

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

return pendientes.map(p => ({ json: p }));`,
        },
        id: 'filter-comments',
        name: 'Filtrar Comentarios Pendientes',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [176, -16],
      },
      {
        parameters: {
          options: {},
        },
        id: 'split-batches',
        name: 'De a 1 fila',
        type: 'n8n-nodes-base.splitInBatches',
        typeVersion: 3,
        position: [432, -16],
      },
      {
        parameters: {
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
1. Lee el análisis previo y el comentario del humano.
2. Genera un dictamen revisado que incorpore la observación del humano.
3. Sé conciso (máximo 150 palabras).
4. Escribe en español profesional.
5. Enfócate en el problema de UX real y sugiere una mejora accionable.
6. NO repitas el análisis previo textualmente.`,
          options: {
            systemMessage: `Eres un analista UX senior experto en Mouseflow.
Responde SOLO con el dictamen revisado, sin preámbulos.
Máximo 150 palabras. Idioma: español.`,
          },
        },
        id: 'ai-agent',
        name: 'AI Agent',
        type: '@n8n/n8n-nodes-langchain.agent',
        typeVersion: 3,
        position: [672, -32],
      },
      {
        parameters: {
          model: {
            __rl: true,
            mode: 'list',
            value: 'claude-sonnet-4-5-20250929',
            cachedResultName: 'Claude Sonnet 4.5',
          },
          options: {},
        },
        id: 'anthropic-model',
        name: 'Anthropic Chat Model',
        type: '@n8n/n8n-nodes-langchain.lmChatAnthropic',
        typeVersion: 1.3,
        position: [544, 256],
        credentials: anthropicCreds,
      },
      {
        parameters: {},
        id: 'simple-memory',
        name: 'Simple Memory',
        type: '@n8n/n8n-nodes-langchain.memoryBufferWindow',
        typeVersion: 1.3,
        position: [752, 272],
      },
      {
        parameters: {
          jsCode: `// ── Parsear respuesta del AI Agent ──
const agentResponse = $input.first().json;
const originalData = $('De a 1 fila').first().json;

let responseText = agentResponse.output || agentResponse.text || '';
if (!responseText) {
  responseText = JSON.stringify(agentResponse).substring(0, 500);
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
}];`,
        },
        id: 'parse-gemini',
        name: 'Parsear Respuesta AI',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [1104, 0],
      },
      {
        parameters: {
          operation: 'append',
          documentId: {
            __rl: true,
            mode: 'id',
            value: SHEET_ID,
          },
          sheetName: {
            __rl: true,
            mode: 'name',
            value: 'Revisiones',
          },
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
        id: 'write-revisiones',
        name: 'Escribir en Revisiones',
        type: 'n8n-nodes-base.googleSheets',
        typeVersion: 4.5,
        position: [1328, 0],
        credentials: googleCreds,
      },
      {
        parameters: {
          operation: 'update',
          documentId: {
            __rl: true,
            mode: 'id',
            value: SHEET_ID,
          },
          sheetName: {
            __rl: true,
            mode: 'name',
            value: 'Tabla gral',
          },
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
        id: 'mark-reviewed',
        name: 'Marcar Revisado',
        type: 'n8n-nodes-base.googleSheets',
        typeVersion: 4.5,
        position: [1552, 0],
        credentials: googleCreds,
      },
      {
        parameters: {
          assignments: {
            assignments: [
              {
                id: 'wait-id',
                name: 'waitTime',
                value: 2000,
                type: 'number',
              },
            ],
          },
          options: {},
        },
        id: 'wait-node',
        name: 'Wait 2s (rate limit)',
        type: 'n8n-nodes-base.set',
        typeVersion: 3.4,
        position: [1760, 0],
      },
      {
        parameters: {
          jsCode: `// ── Construir resumen de revisiones procesadas ──
let allItems;
try {
  allItems = $('Parsear Respuesta AI').all();
} catch(e) {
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
}];`,
        },
        id: 'build-summary',
        name: 'Construir Resumen',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [1104, 304],
      },
      {
        parameters: {
          fromEmail: 'ylopez@tiprotec.com',
          toEmail: 'ylopez@tiprotec.com',
          subject: '={{ $json.subject }}',
          options: {},
        },
        id: 'send-email',
        name: 'Notificación Email',
        type: 'n8n-nodes-base.emailSend',
        typeVersion: 2.1,
        position: [1328, 304],
        disabled: true,
      },
    ],
    connections: {
      '🔔 Webhook (Google Sheets)': {
        main: [[{ node: 'Leer Tabla gral', type: 'main', index: 0 }]],
      },
      'Leer Tabla gral': {
        main: [[{ node: 'Filtrar Comentarios Pendientes', type: 'main', index: 0 }]],
      },
      'Filtrar Comentarios Pendientes': {
        main: [[{ node: 'De a 1 fila', type: 'main', index: 0 }]],
      },
      
      // ── CONEXIONES DEL BUCLE (LOOP) CORREGIDAS ──
      'De a 1 fila': {
        main: [
          // Conexión 0 (loop): Va al AI Agent
          [{ node: 'AI Agent', type: 'main', index: 0 }],
          // Conexión 1 (done): Va al Resumen final
          [{ node: 'Construir Resumen', type: 'main', index: 0 }]
        ],
      },
      
      'Anthropic Chat Model': {
        ai_languageModel: [[{ node: 'AI Agent', type: 'ai_languageModel', index: 0 }]],
      },
      'Simple Memory': {
        ai_memory: [[{ node: 'AI Agent', type: 'ai_memory', index: 0 }]],
      },
      
      'AI Agent': {
        main: [[{ node: 'Parsear Respuesta AI', type: 'main', index: 0 }]],
      },
      'Parsear Respuesta AI': {
        main: [[{ node: 'Escribir en Revisiones', type: 'main', index: 0 }]],
      },
      'Escribir en Revisiones': {
        main: [[{ node: 'Marcar Revisado', type: 'main', index: 0 }]],
      },
      'Marcar Revisado': {
        main: [[{ node: 'Wait 2s (rate limit)', type: 'main', index: 0 }]],
      },
      // Cierra el loop volviendo al split-batches
      'Wait 2s (rate limit)': {
        main: [[{ node: 'De a 1 fila', type: 'main', index: 0 }]],
      },
      
      'Construir Resumen': {
        main: [[{ node: 'Notificación Email', type: 'main', index: 0 }]],
      },
    },
    settings: {
      executionOrder: 'v1',
      saveDataSuccessExecution: 'all',
      saveDataErrorExecution: 'all',
    },
  };

  console.log('Restaurando workflow original con fix de conexión...');
  const res = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH',
    headers: h,
    body: JSON.stringify(restoredWorkflow),
  });

  if (res.ok) {
    console.log('✅ Workflow restaurado correctamente');
    await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
      method: 'PATCH', headers: h, body: JSON.stringify({ active: true }),
    });
    console.log('🟢 Reactivado');
  } else {
    console.error('❌ Error:', await res.text());
  }
}

main().catch(e => console.error(e.message));
