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

  // Desactivar workflow para edición limpia
  await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH', headers: h, body: JSON.stringify({ active: false }),
  });

  const wfRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, { headers: h });
  const workflow = (await wfRes.json()).data;

  // Modificar conexiones asegurando mapear explícitamente el loop del split-batches:
  // En n8n v3:
  // split-batches tiene dos outputs principales.
  // Vamos a conectar el split-batches index 0 (que es Loop Branch) a AI Agent.
  // Y el split-batches index 1 (que es Done Branch) a Construir Resumen.
  workflow.connections['De a 1 fila'] = {
    main: [
      [
        {
          node: 'AI Agent',
          type: 'main',
          index: 0
        }
      ],
      [
        {
          node: 'Construir Resumen',
          type: 'main',
          index: 0
        }
      ]
    ]
  };

  // Asegurarnos de que no haya conexiones huérfanas de Simple Memory o Anthropic Model apuntando a lugares incorrectos
  workflow.connections['Simple Memory'] = {
    ai_memory: [
      [
        {
          node: 'AI Agent',
          type: 'ai_memory',
          index: 0
        }
      ]
    ]
  };

  workflow.connections['Anthropic Chat Model'] = {
    ai_languageModel: [
      [
        {
          node: 'AI Agent',
          type: 'ai_languageModel',
          index: 0
        }
      ]
    ]
  };

  // Forzar cambio en el split-batches para que el Batch Size sea 1
  const splitNode = workflow.nodes.find(n => n.id === 'split-batches');
  if (splitNode) {
    splitNode.parameters = splitNode.parameters || {};
    splitNode.parameters.batchSize = 1;
  }

  const updateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH',
    headers: h,
    body: JSON.stringify(workflow),
  });

  if (updateRes.ok) {
    console.log('✅ Workflow conexiones forzadas y guardadas');
    await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
      method: 'PATCH', headers: h, body: JSON.stringify({ active: true }),
    });
    console.log('🟢 Reactivado');
  } else {
    console.error('❌ Error al actualizar:', await updateRes.text());
  }
}

main().catch(e => console.error(e.message));
