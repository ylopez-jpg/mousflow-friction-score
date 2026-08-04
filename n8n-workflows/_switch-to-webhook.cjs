/**
 * Reemplaza el Schedule Trigger por un Webhook Trigger en el workflow de n8n
 * y actualiza las conexiones para que el flujo siga funcionando.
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

  // 2. Desactivar workflow para editarlo
  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ active: false }),
  });
  console.log('Workflow desactivado para edición');

  // 3. Obtener workflow actual
  const wfRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    headers: authHeaders,
  });
  const wfBody = await wfRes.json();
  const workflow = wfBody.data || wfBody;
  console.log('Workflow:', workflow.name);

  // 4. Reemplazar Schedule Trigger por Webhook
  const oldTriggerName = '⏰ Cada 15 min';
  const newTriggerName = '🔔 Webhook (Google Sheets)';

  // Encontrar y reemplazar el nodo trigger
  const triggerIdx = workflow.nodes.findIndex(n => n.id === 'schedule-trigger');
  if (triggerIdx >= 0) {
    const oldPos = workflow.nodes[triggerIdx].position;
    workflow.nodes[triggerIdx] = {
      id: 'webhook-trigger',
      name: newTriggerName,
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: oldPos,
      webhookId: crypto.randomUUID(),
      parameters: {
        path: 'mouseflow-comment',
        httpMethod: 'POST',
        responseMode: 'onReceived',
        responseData: 'allEntries',
        options: {},
      },
    };
    console.log('✅ Schedule Trigger → Webhook Trigger');
  }

  // 5. Actualizar conexiones (renombrar el trigger)
  if (workflow.connections[oldTriggerName]) {
    workflow.connections[newTriggerName] = workflow.connections[oldTriggerName];
    delete workflow.connections[oldTriggerName];
    console.log('✅ Conexiones actualizadas');
  }

  // 6. Guardar workflow
  const updateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify(workflow),
  });

  if (!updateRes.ok) {
    console.error('Error guardando:', (await updateRes.text()).substring(0, 500));
    return;
  }
  console.log('✅ Workflow guardado con Webhook Trigger');

  // 7. Reactivar workflow
  const activateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ active: true }),
  });
  const activated = await activateRes.json();
  console.log('✅ Workflow reactivado');

  // 8. Obtener la URL del webhook
  // n8n genera la URL como: {N8N_URL}/webhook/{path}
  const webhookUrl = `${N8N_URL}/webhook/mouseflow-comment`;
  const webhookTestUrl = `${N8N_URL}/webhook-test/mouseflow-comment`;

  console.log('\n' + '='.repeat(60));
  console.log('WEBHOOK CONFIGURADO');
  console.log('='.repeat(60));
  console.log(`\nURL Producción: ${webhookUrl}`);
  console.log(`URL Test:       ${webhookTestUrl}`);
  console.log(`Método:         POST`);
  console.log('\nEsta URL debe configurarse en Google Apps Script.');
  console.log('='.repeat(60));

  // 9. Probar el webhook
  console.log('\n🧪 Probando webhook...');
  const testRes = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: 'test',
      row: 2,
      column: 'N',
      value: 'Prueba de webhook',
      timestamp: new Date().toISOString(),
    }),
  });
  console.log('Test status:', testRes.status);
  const testBody = await testRes.text();
  console.log('Test response:', testBody.substring(0, 300));
}

main().catch(e => console.error('[FATAL]', e.message));
