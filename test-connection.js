require('dotenv').config();

const EMAIL = 'ylopez@tiprotec.com';
const API_KEY = process.env.MOUSEFLOW_API_KEY;
const WEBSITE_ID = process.env.WEBSITE_ID || process.env.WEBSIDE_ID;
const API_URL = (process.env.API_URL || 'https://api-us.mouseflow.com').replace(/\/$/, '');

if (!API_KEY) {
  console.error('Error: MOUSEFLOW_API_KEY no encontrada en .env');
  process.exit(1);
}

console.log('Probando conexión con Mouseflow API...');
console.log('API URL:', API_URL);
console.log('Email:', EMAIL);
console.log('API Key:', API_KEY.substring(0, 4) + '****');

// Basic Auth: email como usuario, API key como password
const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');

async function testEndpoint(url, desc) {
  console.log(`\n--- ${desc} ---`);
  console.log('URL:', url);
  try {
    const response = await fetch(url, {
      headers: {
        'Authorization': basicAuth,
        'Content-Type': 'application/json'
      }
    });
    console.log('Status:', response.status, response.statusText);
    const body = await response.text();
    if (body) console.log('Body:', body.substring(0, 500));
    return response.ok;
  } catch (error) {
    console.error('Error:', error.message);
    return false;
  }
}

async function testAll() {
  const success = await testEndpoint(`${API_URL}/websites`, 'GET /websites');

  if (success && WEBSITE_ID) {
    await testEndpoint(`${API_URL}/websites/${WEBSITE_ID}`, `GET /websites/{id}`);
  }
}

testAll();
