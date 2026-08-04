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

  // Invertir el mapeo de conexiones de "De a 1 fila" (split-batches)
  // En n8n split-batches v3:
  // - Output Index 0: Loop (para cada elemento)
  // - Output Index 1: Done (cuando ya no quedan elementos)
  // En tu captura de pantalla, 'done' está arriba (debería ser index 1) y 'loop' abajo (index 0) o viceversa.
  // Vamos a forzar a que el puerto que dice "loop" vaya a "AI Agent" y "done" vaya a "Construir Resumen".
  // Para estar 100% seguros, n8n asocia las conexiones por índice de array en "main".
  
  workflow.connections['De a 1 fila'] = {
    main: [
      // Index 0 es la salida "loop" (en v3, el primer puerto de salida) -> AI Agent
      [{ node: 'AI Agent', type: 'main', index: 0 }],
      // Index 1 es la salida "done" -> Construir Resumen
      [{ node: 'Construir Resumen', type: 'main', index: 0 }]
    ]
  };

  console.log('✅ Conexiones de Split in Batches corregidas en base a los índices de n8n v3');

  const updateRes = await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
    method: 'PATCH',
    headers: h,
    body: JSON.stringify(workflow),
  });

  if (updateRes.ok) {
    console.log('✅ Workflow guardado con éxito');
    await fetch(`${N8N_URL}/rest/workflows/${WORKFLOW_ID}`, {
      method: 'PATCH', headers: h, body: JSON.stringify({ active: true }),
    });
    console.log('🟢 Reactivado');
  } else {
    console.error('❌ Error:', await updateRes.text());
  }
}

main().catch(e => console.error(e.message));
