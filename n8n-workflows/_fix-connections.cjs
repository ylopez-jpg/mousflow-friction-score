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
  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify({ active: false }),
  });

  const wfRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, { headers: h });
  const workflow = (await wfRes.json()).data;

  // 1. Asegurar Batch Size de 1
  const splitNode = workflow.nodes.find(n => n.id === 'split-batches');
  if (splitNode) {
    splitNode.parameters = splitNode.parameters || {};
    splitNode.parameters.batchSize = 1; // Cambiado a 1 para ir fila por fila de forma controlada
    console.log('✅ Batch size cambiado a 1');
  }

  // 2. Corregir las conexiones de "split-batches" (De a 1 fila)
  // La conexión main[0] (el loop) debe ir a "AI Agent" (65ea1876-e955-4a6f-92e7-cc7e68592b1e)
  // y main[1] (cuando termina) debe ir a "Construir Resumen"
  workflow.connections['De a 1 fila'] = {
    main: [
      // loop (index 0) -> AI Agent
      [{ node: 'AI Agent', type: 'main', index: 0 }],
      // done (index 1) -> Construir Resumen
      [{ node: 'Construir Resumen', type: 'main', index: 0 }]
    ]
  };

  console.log('✅ Conexiones de "De a 1 fila" re-enrutadas correctamente al AI Agent');

  // Guardar cambios
  const updateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH',
    headers: h,
    body: JSON.stringify(workflow),
  });

  if (updateRes.ok) {
    console.log('✅ Workflow guardado exitosamente');
    await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
      method: 'PATCH', headers: h, body: JSON.stringify({ active: true }),
    });
    console.log('🟢 Reactivado');
  } else {
    console.error('❌ Error al guardar:', await updateRes.text());
  }
}

main().catch(e => console.error(e.message));
