/**
 * Actualiza los nodos de Google Sheets del workflow en n8n
 * para apuntar al Sheet correcto con la pestaña "Tabla gral"
 */
const dotenv = require('dotenv');
dotenv.config();

const N8N_URL = process.env.N8N.replace(/\/$/, '');
const WORKFLOW_ID = 'RA1FzFmdlbGIdHpA';
const SHEET_ID = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit?gid=1375055310#gid=1375055310`;

async function main() {
  // 1. Login
  const loginRes = await fetch(`${N8N_URL}/rest/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      emailOrLdapLoginId: process.env.N8N_EMAIL,
      password: process.env.N8N_TOKEN,
    }),
  });
  
  if (!loginRes.ok) {
    console.error('Login falló:', await loginRes.text());
    process.exit(1);
  }

  const cookies = loginRes.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const authHeaders = { 'Cookie': cookies, 'Content-Type': 'application/json' };

  // 2. Obtener workflow actual
  const wfRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    headers: authHeaders,
  });
  const wfBody = await wfRes.json();
  const workflow = wfBody.data || wfBody;

  console.log('Workflow actual:', workflow.name);
  console.log('Nodos:', workflow.nodes.length);

  // 3. Actualizar nodos de Google Sheets
  const googleSheetsCredential = {
    googleSheetsOAuth2Api: {
      id: 'Upg7Ij5qRbdmLA1p',
      name: 'Google Sheets (ovargas@woowtodobien.com)',
    },
  };

  workflow.nodes = workflow.nodes.map(node => {
    // ── Nodo: Leer Tabla gral ──
    if (node.id === 'read-sheets') {
      console.log('\n✏️  Actualizando "Leer Tabla gral"...');
      node.parameters = {
        operation: 'read',
        documentId: {
          __rl: true,
          mode: 'url',
          value: SHEET_URL,
        },
        sheetName: {
          __rl: true,
          mode: 'name',
          value: 'Tabla gral',
        },
        options: {
          range: 'A1:P10000',
        },
      };
      node.credentials = googleSheetsCredential;
      console.log('  ✅ Sheet ID:', SHEET_ID);
      console.log('  ✅ Pestaña: Tabla gral');
      console.log('  ✅ Rango: A1:P10000 (16 columnas: A-P)');
    }

    // ── Nodo: Escribir en Revisiones ──
    if (node.id === 'write-revisiones') {
      console.log('\n✏️  Actualizando "Escribir en Revisiones"...');
      node.parameters.documentId = {
        __rl: true,
        mode: 'id',
        value: SHEET_ID,
      };
      node.parameters.sheetName = {
        __rl: true,
        mode: 'name',
        value: 'Revisiones',
      };
      node.credentials = googleSheetsCredential;
      console.log('  ✅ Sheet ID:', SHEET_ID);
      console.log('  ✅ Pestaña: Revisiones');
    }

    // ── Nodo: Marcar Revisado ──
    if (node.id === 'mark-reviewed') {
      console.log('\n✏️  Actualizando "Marcar Revisado"...');
      node.parameters.documentId = {
        __rl: true,
        mode: 'id',
        value: SHEET_ID,
      };
      node.parameters.sheetName = {
        __rl: true,
        mode: 'name',
        value: 'Tabla gral',
      };
      // Actualizar la columna Estado (P = columna 16)
      node.parameters.columns = {
        mappingMode: 'defineBelow',
        value: {
          'Estado ': '✅ Revisado',
        },
      };
      node.credentials = googleSheetsCredential;
      console.log('  ✅ Sheet ID:', SHEET_ID);
      console.log('  ✅ Pestaña: Tabla gral');
      console.log('  ✅ Columna Estado: P');
    }

    return node;
  });

  // 4. Guardar workflow actualizado
  console.log('\n📤 Guardando workflow actualizado...');
  
  const updateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify(workflow),
  });

  if (updateRes.ok) {
    const updated = await updateRes.json();
    console.log('✅ Workflow actualizado exitosamente');
    console.log(`🔗 ${N8N_URL}/workflow/${WORKFLOW_ID}`);
  } else {
    const err = await updateRes.text();
    console.error('❌ Error al actualizar:', err.substring(0, 500));
  }
}

main().catch(e => console.error('[FATAL]', e.message));
