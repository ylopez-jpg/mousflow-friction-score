const dotenv = require('dotenv');
dotenv.config();

const API_URL = process.env.MOUSEFLOW_API_URL;
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID;
const EMAIL = process.env.MOUSEFLOW_EMAIL;
const API_KEY = process.env.MOUSEFLOW_API_KEY;

async function main() {
  const sessionId = 'ef9a176af83bf24fe6e9b451407b02ec';
  const url = `${API_URL.replace(/\/$/, '')}/websites/${WEBSITE_ID}/recordings/${sessionId}`;
  const auth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');

  console.log('Consultando API de Mouseflow para la sesión:', sessionId);
  const res = await fetch(url, {
    headers: { 'Authorization': auth, 'Content-Type': 'application/json' }
  });

  if (!res.ok) {
    console.error('Error al obtener la sesión:', res.status, await res.text());
    return;
  }

  const data = await res.json();
  console.log('\n=== METADATA DE MOUSEFLOW ===');
  console.log(`Fecha: ${data.created || '(No definida)'}`);
  console.log(`Duración: ${Math.round((data.duration || 0) / 1000)}s`);
  console.log(`Páginas: ${data.pagesCount || 0}`);
  console.log(`Dispositivo/SO/Navegador: ${data.device || ''} / ${data.os || ''} / ${data.browser || ''}`);
  console.log(`Friction Score: ${data.frictionScore || 0}`);
  console.log(`Tags: ${JSON.stringify(data.tags || [])}`);
  console.log(`Visited Pages:`, (data.pageViews || []).map(p => p.uri || p.websitePage));
  console.log(`Friction Events:`, (data.frictionEvents || []).map(e => e.type));
}

main().catch(e => console.error(e.message));
