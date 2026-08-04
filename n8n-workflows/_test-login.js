import dotenv from 'dotenv';
dotenv.config();

const N8N_URL = process.env.N8N.replace(/\/$/, '');
const TOKEN = process.env.TOKEN;
const EMAIL = process.env.MOUSEFLOW_EMAIL;

console.log('n8n URL:', N8N_URL);
console.log('Token length:', TOKEN?.length);
console.log('Email:', EMAIL);

// Intentar login con cookie session
async function tryLogin() {
  console.log('\n--- Intentando login con sesión ---');
  const res = await fetch(`${N8N_URL}/rest/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      emailOrLdapLoginId: EMAIL,
      password: TOKEN,
    }),
  });

  console.log('Status:', res.status);
  const body = await res.text();
  console.log('Body:', body.substring(0, 600));

  if (res.ok) {
    // Extraer cookie de sesión
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    console.log('Set-Cookie headers:', setCookies.length);
    
    const parsed = JSON.parse(body);
    console.log('\n✅ Login exitoso!');
    console.log('User:', parsed.data?.firstName, parsed.data?.lastName);
    
    // Intentar listar workflows con la cookie
    const cookieStr = setCookies.join('; ');
    const wfRes = await fetch(`${N8N_URL}/rest/workflows?limit=5`, {
      headers: { 'Cookie': cookieStr },
    });
    console.log('\nWorkflows status:', wfRes.status);
    if (wfRes.ok) {
      const wfData = await wfRes.json();
      const wfs = wfData.data || wfData;
      console.log(`Workflows encontrados: ${wfs.length || '?'}`);
      if (Array.isArray(wfs)) {
        wfs.forEach(w => console.log(`  - [${w.id}] ${w.name} (${w.active ? 'activo' : 'inactivo'})`));
      }
    }
  }
}

// También intentar con API Key directo
async function tryApiKey() {
  console.log('\n--- Intentando con API Key ---');
  const res = await fetch(`${N8N_URL}/api/v1/workflows?limit=1`, {
    headers: { 'X-N8N-API-KEY': TOKEN },
  });
  console.log('Status:', res.status);
  const body = await res.text();
  console.log('Body:', body.substring(0, 200));
}

await tryApiKey();
await tryLogin();
