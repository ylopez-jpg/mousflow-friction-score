/**
 * Crea un workflow de diagnóstico mínimo en n8n:
 * Webhook → Leer Sheet → Code (logea lo que leyó) → Respond
 */
const dotenv = require('dotenv');
dotenv.config();

const N8N_URL = process.env.N8N.replace(/\/$/, '');

async function main() {
  const lr = await fetch(`${N8N_URL}/rest/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ emailOrLdapLoginId: process.env.N8N_EMAIL, password: process.env.N8N_TOKEN }),
  });
  const cookies = lr.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const h = { Cookie: cookies, 'Content-Type': 'application/json' };

  const testWorkflow = {
    name: '[TEST] Diagnóstico Sheets Reader',
    active: true,
    nodes: [
      {
        id: 'test-webhook',
        name: 'Test Webhook',
        type: 'n8n-nodes-base.webhook',
        typeVersion: 2,
        position: [0, 0],
        webhookId: crypto.randomUUID(),
        parameters: {
          path: 'test-sheets-read',
          httpMethod: 'GET',
          responseMode: 'lastNode',
          options: {},
        },
      },
      {
        id: 'test-read',
        name: 'Read Sheet',
        type: 'n8n-nodes-base.googleSheets',
        typeVersion: 4.5,
        position: [220, 0],
        parameters: {
          operation: 'read',
          documentId: {
            __rl: true,
            mode: 'id',
            value: '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A',
          },
          sheetName: {
            __rl: true,
            mode: 'name',
            value: 'Tabla gral',
          },
          options: {},
        },
        credentials: {
          googleSheetsOAuth2Api: {
            id: 'Upg7Ij5qRbdmLA1p',
            name: 'Google Sheets (ovargas@woowtodobien.com)',
          },
        },
      },
      {
        id: 'test-code',
        name: 'Count & Return',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [440, 0],
        parameters: {
          jsCode: `const items = $input.all();
const total = items.length;
const sample = items.length > 0 ? Object.keys(items[0].json) : [];
const withComment = items.filter(it => {
  const keys = Object.keys(it.json);
  const commentKey = keys.find(k => k.toLowerCase().includes('comentario'));
  return commentKey && String(it.json[commentKey]).trim().length > 0;
}).length;
return [{ json: { totalRows: total, columnsDetected: sample, rowsWithComments: withComment, status: total > 0 ? 'SHEET_OK' : 'SHEET_EMPTY' } }];`,
        },
      },
    ],
    connections: {
      'Test Webhook': { main: [[{ node: 'Read Sheet', type: 'main', index: 0 }]] },
      'Read Sheet': { main: [[{ node: 'Count & Return', type: 'main', index: 0 }]] },
    },
    settings: { executionOrder: 'v1' },
  };

  console.log('Creando workflow de diagnóstico...');
  const createRes = await fetch(`${N8N_URL}/rest/workflows`, {
    method: 'POST', headers: h, body: JSON.stringify(testWorkflow),
  });
  const created = await createRes.json();
  const wfId = created.data?.id || created.id;
  console.log('Workflow creado:', wfId);

  // Activar
  await fetch(`${N8N_URL}/rest/workflows/${wfId}`, {
    method: 'PATCH', headers: h, body: JSON.stringify({ active: true }),
  });
  console.log('Activado');

  // Llamar al webhook GET
  console.log('\n🔔 Llamando webhook de diagnóstico...');
  const testUrl = `${N8N_URL}/webhook/test-sheets-read`;
  console.log('URL:', testUrl);
  const testRes = await fetch(testUrl);
  console.log('Status:', testRes.status);
  const body = await testRes.text();
  console.log('Respuesta:', body.substring(0, 500));

  // Limpiar: desactivar workflow de test
  await fetch(`${N8N_URL}/rest/workflows/${wfId}`, {
    method: 'PATCH', headers: h, body: JSON.stringify({ active: false }),
  });
  console.log('\nWorkflow de test desactivado');
}

main().catch(e => console.error('[FATAL]', e.message));
