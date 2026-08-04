/**
 * Agrega un nodo Code de debug entre "Leer Tabla gral" y "Filtrar"
 * para ver exactamente qué datos llegan y salen.
 * 
 * También cambia el flujo para que el webhook responda con el resultado
 * del debug en vez de esperar a que todo el flujo termine.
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

  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify({ active: false }),
  });

  const wfRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, { headers: h });
  const workflow = (await wfRes.json()).data;

  // Add debug node
  const debugNode = {
    id: 'debug-node',
    name: 'DEBUG - Qué leyó el Sheet',
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: [64, -200],
    parameters: {
      jsCode: `const items = $input.all();
const total = items.length;
const sample = total > 0 ? Object.keys(items[0].json) : [];

// Check for comments
let withComments = 0;
let pendientes = 0;
const commentKey = sample.find(k => k.toLowerCase().includes('comentario'));
const estadoKey = sample.find(k => k.toLowerCase().includes('estado'));

for (const item of items) {
  const comment = String(item.json[commentKey] || '').trim();
  const estado = String(item.json[estadoKey] || '').trim();
  if (comment.length > 0) {
    withComments++;
    if (!estado.includes('✅') && !estado.toLowerCase().includes('revisado')) {
      pendientes++;
    }
  }
}

console.log('DEBUG: total=' + total + ', withComments=' + withComments + ', pendientes=' + pendientes);
console.log('DEBUG: commentKey=' + commentKey + ', estadoKey=' + estadoKey);
console.log('DEBUG: columns=' + sample.join(','));

// Pass ALL items through (don't filter here)
return items;`,
    },
  };

  // Check if debug node already exists
  const existingIdx = workflow.nodes.findIndex(n => n.id === 'debug-node');
  if (existingIdx >= 0) {
    workflow.nodes[existingIdx] = debugNode;
  } else {
    workflow.nodes.push(debugNode);
  }

  // Insert debug node between "Leer Tabla gral" and "Filtrar"
  // Change: Leer → Debug → Filtrar (instead of Leer → Filtrar)
  workflow.connections['Leer Tabla gral'] = {
    main: [[{ node: 'DEBUG - Qué leyó el Sheet', type: 'main', index: 0 }]],
  };
  workflow.connections['DEBUG - Qué leyó el Sheet'] = {
    main: [[{ node: 'Filtrar Comentarios Pendientes', type: 'main', index: 0 }]],
  };

  // Guardar
  const updateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify(workflow),
  });
  console.log('Save:', updateRes.ok ? '✅' : '❌');

  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify({ active: true }),
  });
  console.log('🟢 Reactivado con nodo debug');

  // Trigger
  console.log('\n🔔 Disparando webhook...');
  const wr = await fetch(`${N8N_URL}/webhook/mouseflow-comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 'debug_test' }),
  });
  console.log('Webhook:', wr.status);

  // Wait and check
  console.log('⏳ Esperando 5s...');
  await new Promise(r => setTimeout(r, 5000));

  const exRes = await fetch(`${N8N_URL}/rest/executions?limit=3`, { headers: h });
  const exBody = await exRes.json();
  const mine = (exBody.data?.results || []).filter(e => e.workflowId === WORKFLOW_ID);
  console.log('\nEjecuciones:');
  mine.forEach(e => console.log(' ', e.id, e.status, e.startedAt?.substring(11, 19), '->', e.stoppedAt?.substring(11, 19)));

  // Try to get execution data
  if (mine[0]) {
    const detRes = await fetch(`${N8N_URL}/rest/executions/${mine[0].id}?includeData=true`, { headers: h });
    const det = await detRes.json();
    const rd = det.data?.data?.resultData?.runData || {};
    if (Object.keys(rd).length > 0) {
      console.log('\nExec data:');
      Object.entries(rd).forEach(([name, runs]) => {
        const run = runs[0];
        const items = run?.data?.main?.[0]?.length || 0;
        const err = run?.error;
        console.log(' ', err ? '❌' : '✅', name, '| items:', items, err ? err.message?.substring(0, 100) : '');
      });
    }
  }
}

main().catch(e => console.error(e.message));
