import dotenv from 'dotenv';
import { normalizeMouseflowSessions } from './normalizeMouseflow.js';
import { writeFileSync } from 'fs';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
dotenv.config();

const API_URL    = process.env.MOUSEFLOW_API_URL    || process.env.API_URL;
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID || process.env.WEBSIDE_ID;
const EMAIL      = process.env.MOUSEFLOW_EMAIL;
const API_KEY    = process.env.MOUSEFLOW_API_KEY;

// --- 1. Validar variables ---
const required = { MOUSEFLOW_API_URL: API_URL, MOUSEFLOW_WEBSITE_ID: WEBSITE_ID, MOUSEFLOW_EMAIL: EMAIL, MOUSEFLOW_API_KEY: API_KEY };
const missing = Object.entries(required).filter(([_, v]) => !v).map(([k]) => k);
if (missing.length) {
  console.error('Error: faltan variables en .env:', missing.join(', '));
  process.exit(1);
}

// --- 2. Calcular fecha en formato YYYY-MM-DD (zona horaria de Mexico, UTC-6) ---
// Acepta --date YYYY-MM-DD como argumento. Si no se pasa, usa AYER en México
// (las sesiones del día anterior se consolidan y analizan al día siguiente).
function getYesterdayMX() {
  const now = new Date();
  const mxOffset = -6 * 60; // minutos
  const localOffset = now.getTimezoneOffset();
  const diffMinutes = (localOffset - mxOffset);
  const mxTime = new Date(now.getTime() + diffMinutes * 60 * 1000);
  mxTime.setDate(mxTime.getDate() - 1);
  return mxTime.toISOString().split('T')[0];
}

const dateArg = process.argv.find(a => a.startsWith('--date='));
const dateArgValue = dateArg ? dateArg.split('=')[1] : process.argv[process.argv.indexOf('--date') + 1];
const dateStr = (dateArgValue && /^\d{4}-\d{2}-\d{2}$/.test(dateArgValue)) ? dateArgValue : getYesterdayMX();

// Calcular todate (exclusivo): día siguiente a ayer
const toDate = new Date(dateStr + 'T00:00:00-06:00');
toDate.setDate(toDate.getDate() + 1);
const toDateStr = toDate.toISOString().split('T')[0];

// --- 3. Construir URL y Auth ---
const baseUrl = API_URL.replace(/\/$/, '');
const endpoint = `${baseUrl}/websites/${WEBSITE_ID}/recordings?fromdate=${dateStr}&todate=${toDateStr}`;
const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');

console.log('========================================');
console.log('Mouseflow UX Analyzer - Paso 6');
console.log('Extracción de sesiones Mouseflow');
console.log('========================================\n');
console.log('Rango de fechas:', `${dateStr} hasta ${toDateStr} (exclusivo)`);
console.log('URL consultada:', endpoint.replace(API_KEY, '***'));
console.log('Método de autenticación: HTTP Basic Auth (email + API Key)\n');

// --- 4. Consultar Mouseflow ---
try {
  const response = await fetch(endpoint, {
    headers: {
      'Authorization': basicAuth,
      'Content-Type': 'application/json'
    }
  });

  console.log('Status code:', response.status, response.statusText);

  if (!response.ok) {
    const errorBody = await response.text();
    console.error('\n--- ERROR ---');
    console.error('Status code:', response.status);
    console.error('Respuesta completa:', errorBody);
    process.exit(1);
  }

  const rawData = await response.json();
  const sessions = normalizeMouseflowSessions(rawData);

  console.log('\nCantidad total de sesiones:', sessions.length);

  if (sessions.length > 0) {
    console.log('\nPrimeros 3 registros crudos:');
    const rawSlice = Array.isArray(rawData) ? rawData.slice(0, 3) : (rawData.recordings || rawData.sessions || rawData.data || rawData.results || rawData.items || []).slice(0, 3);
    console.log(JSON.stringify(rawSlice, null, 2));
  } else {
    console.log('\nNo se encontraron sesiones para la fecha:', dateStr);
  }

  // --- 5. Guardar resultado normalizado ---
  const output = {
    fetchedAt: new Date().toISOString(),
    dateQuery: dateStr,
    count: sessions.length,
    sessions
  };

  writeFileSync('mouseflow_sessions_raw.json', JSON.stringify(output, null, 2));
  console.log('\nGuardado en: mouseflow_sessions_raw.json');

} catch (err) {
  console.error('\n--- ERROR DE RED ---');
  console.error('Mensaje:', err.message);
  if (err.cause) console.error('Causa:', err.cause.message);
  process.exit(1);
}
