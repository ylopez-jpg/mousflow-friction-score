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

  const wfRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, { headers: h });
  const workflow = (await wfRes.json()).data;

  // ── FIX "Leer Tabla gral": cambiar mode de "url" a "id" ──
  const readNode = workflow.nodes.find(n => n.id === 'read-sheets');
  if (readNode) {
    console.log('✏️  Fixing "Leer Tabla gral"...');
    console.log('  Before:', JSON.stringify(readNode.parameters.documentId).substring(0, 100));
    
    readNode.parameters = {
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
      options: {},
    };
    
    // Asegurar que NO está disabled
    delete readNode.disabled;
    
    readNode.credentials = {
      googleSheetsOAuth2Api: {
        id: 'Upg7Ij5qRbdmLA1p',
        name: 'Google Sheets (ovargas@woowtodobien.com)',
      },
    };
    
    console.log('  After: mode=id, value=' + SHEET_ID);
    console.log('  ✅ Fixed');
  }

  // ── Habilitar guardado de datos de ejecución ──
  workflow.settings = workflow.settings || {};
  workflow.settings.saveDataSuccessExecution = 'all';
  workflow.settings.saveDataErrorExecution = 'all';
  console.log('✅ Execution data saving enabled');

  // Guardar
  const updateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify(workflow),
  });
  console.log('Save:', updateRes.ok ? '✅' : '❌ ' + await updateRes.text());

  // Reactivar
  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify({ active: true }),
  });
  console.log('🟢 Reactivado');

  // Disparar webhook
  console.log('\n🔔 Disparando webhook...');
  const wr = await fetch(`${N8N_URL}/webhook/mouseflow-comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 'test_fix', ts: Date.now() }),
  });
  console.log('Webhook:', wr.status, await wr.text());

  // Esperar 45s para Claude
  console.log('\n⏳ Esperando 45s para que Claude procese...');
  await new Promise(r => setTimeout(r, 45000));

  // Verificar ejecución
  console.log('\n📊 Verificando ejecución...');
  const exRes = await fetch(`${N8N_URL}/rest/executions?limit=5`, { headers: h });
  const exBody = await exRes.json();
  const mine = (exBody.data?.results || []).filter(e => e.workflowId === WORKFLOW_ID);
  mine.forEach(e => console.log(' ', e.id, e.status, e.startedAt?.substring(11, 19), '->', e.stoppedAt?.substring(11, 19)));

  // Intentar leer datos de la última ejecución
  if (mine[0]) {
    const detRes = await fetch(`${N8N_URL}/rest/executions/${mine[0].id}?includeData=true`, { headers: h });
    const det = await detRes.json();
    const rd = det.data?.data?.resultData?.runData || {};
    console.log('\nNodos ejecutados en', mine[0].id + ':');
    Object.entries(rd).forEach(([name, runs]) => {
      const run = runs[0];
      const items = run?.data?.main?.[0]?.length || 0;
      const err = run?.error;
      console.log(err ? '  ❌' : '  ✅', name, '| items:', items, err ? '| ' + err.message?.substring(0, 150) : '');
    });
    if (Object.keys(rd).length === 0) {
      console.log('  (no execution data saved)');
    }
  }

  // Verificar Google Sheets
  console.log('\n📄 Verificando Sheet...');
  const { google } = require('googleapis');
  const creds = require('../service-account.json');
  const auth = new google.auth.GoogleAuth({ credentials: creds, scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
  const sheets = google.sheets({ version: 'v4', auth });
  const revRes = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID, range: "'Revisiones'!A1:A1",
  });
  const revRows = revRes.data.values?.length || 0;
  
  const tabRes = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID, range: "'Tabla gral'!P2:P6",
  });
  console.log('Revisiones total filas:', revRows);
  console.log('Estado filas 2-6:', (tabRes.data.values || []).map((r, i) => `F${i+2}:${r[0] || '(vacio)'}`).join(', '));
}

main().catch(e => console.error('[FATAL]', e.message));
