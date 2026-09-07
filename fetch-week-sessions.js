import dotenv from 'dotenv';
import { writeFileSync } from 'fs';

dotenv.config();

const API_URL    = process.env.MOUSEFLOW_API_URL    || 'https://api-us.mouseflow.com/';
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID || '24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19';
const EMAIL      = process.env.MOUSEFLOW_EMAIL      || 'ylopez@tiprotec.com';
const API_KEY    = process.env.MOUSEFLOW_API_KEY    || '67EB452A143340EEA75B706D75F327A7';

const required = { MOUSEFLOW_API_URL: API_URL, MOUSEFLOW_WEBSITE_ID: WEBSITE_ID, MOUSEFLOW_EMAIL: EMAIL, MOUSEFLOW_API_KEY: API_KEY };
const missing = Object.entries(required).filter(([_, v]) => !v).map(([k]) => k);
if (missing.length) {
  console.error('Error: faltan variables en .env:', missing.join(', '));
  process.exit(1);
}

// Helper para formatear fechas a YYYY-MM-DD en la zona horaria local (MX)
function formatDate(date) {
  return date.toISOString().split('T')[0];
}

async function fetchDay(dateStr) {
  const nextDate = new Date(dateStr + 'T00:00:00-06:00');
  nextDate.setDate(nextDate.getDate() + 1);
  const toDateStr = nextDate.toISOString().split('T')[0];

  const baseUrl = API_URL.replace(/\/$/, '');
  const endpoint = `${baseUrl}/websites/${WEBSITE_ID}/recordings?fromdate=${dateStr}&todate=${toDateStr}`;
  const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');

  console.log(`Consultando fecha ${dateStr} hasta ${toDateStr} (exclusivo)...`);
  
  try {
    const response = await fetch(endpoint, {
      headers: {
        'Authorization': basicAuth,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
      console.error(`Error en HTTP ${response.status} para fecha ${dateStr}`);
      return [];
    }

    const rawData = await response.json();
    // Extraer grabaciones
    const recordings = rawData.recordings || rawData.sessions || rawData.data || rawData.results || rawData.items || [];
    return Array.isArray(rawData) ? rawData : recordings;
  } catch (err) {
    console.error(`Error de red para fecha ${dateStr}:`, err.message);
    return [];
  }
}

async function main() {
  console.log('============================================================');
  console.log('Extractor Semanal de Sesiones de Mouseflow');
  console.log('============================================================\n');

  // Calcular las fechas de los últimos 5 días
  const today = new Date();
  const daysToFetch = [];
  
  for (let i = 0; i < 5; i++) {
    const d = new Date();
    d.setDate(today.getDate() - i);
    daysToFetch.push(d.toISOString().split('T')[0]);
  }

  console.log('Fechas a consultar:', daysToFetch.join(', '));
  
  let allRecordings = [];
  
  for (const dateStr of daysToFetch) {
    const recs = await fetchDay(dateStr);
    console.log(`  -> Obtenidas ${recs.length} grabaciones.`);
    allRecordings = allRecordings.concat(recs);
    // Pequeña pausa
    await new Promise(r => setTimeout(r, 500));
  }

  // Filtrar duplicados por id
  const seenIds = new Set();
  const uniqueRecordings = allRecordings.filter(r => {
    const id = r.id || r.sessionId;
    if (!id || seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });

  const output = {
    fetchedAt: new Date().toISOString(),
    daysQueried: daysToFetch,
    count: uniqueRecordings.length,
    recordings: uniqueRecordings
  };

  writeFileSync('mouseflow_sessions_raw.json', JSON.stringify(output, null, 2));
  
  console.log('\n============================================================');
  console.log('Resultados de la Extracción');
  console.log('============================================================');
  console.log(`Total grabaciones (duplicados eliminados): ${uniqueRecordings.length}`);
  console.log('Guardado en: mouseflow_sessions_raw.json\n');
}

main().catch(err => {
  console.error('Error crítico:', err.message);
  process.exit(1);
});
