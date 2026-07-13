import { google } from 'googleapis';
import { readFileSync, existsSync } from 'fs';
import dotenv from 'dotenv';
import { normalizeMouseflowSessions } from './normalizeMouseflow.js';

dotenv.config();

const EMAIL = process.env.MOUSEFLOW_EMAIL;
const API_KEY = process.env.MOUSEFLOW_API_KEY;
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID;
const API_URL = (process.env.MOUSEFLOW_API_URL || 'https://api-us.mouseflow.com').replace(/\/$/, '');
const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');

// Copiamos las funciones actualizadas de build-report.js aquí para usarlas
function inferProducto(session) {
  const urls = session?.visitedUrls || [];
  const campaign = (session?.variables?.utm_campaign || session?.variables?.campaign || '').toLowerCase();

  const rules = [
    { name: 'Mascotas',  keywords: ['mascota', 'pet'] },
    { name: 'Moto',      keywords: ['moto'] },
    { name: 'Autos',     keywords: ['auto', 'car', 'vehiculo'] },
    { name: 'Vida',      keywords: ['vida'] },
    { name: 'Proteccion Celular', keywords: ['celular', 'maslow', 'proteccion'] },
    { name: 'Seguro Medico', keywords: ['medico', 'salud', 'hospitalario', 'gasto'] },
    { name: 'Ciclistas', keywords: ['ciclista', 'bici', 'bike'] }
  ];

  const counts = {};

  for (const url of urls) {
    try {
      const u = new URL(url);
      const path = (u.hostname + u.pathname + u.hash).toLowerCase();
      for (const rule of rules) {
        if (rule.keywords.some(k => path.includes(k))) {
          counts[rule.name] = (counts[rule.name] || 0) + 1;
          break;
        }
      }
    } catch {
      const path = url.toLowerCase();
      for (const rule of rules) {
        if (rule.keywords.some(k => path.includes(k))) {
          counts[rule.name] = (counts[rule.name] || 0) + 1;
          break;
        }
      }
    }
  }

  if (Object.keys(counts).length > 0) {
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return sorted[0][0];
  }

  if (campaign) {
    for (const rule of rules) {
      const matches = rule.keywords.some(k => {
        if (['pet', 'auto', 'vida', 'moto'].includes(k)) {
          const regex = new RegExp('\\b' + k + '\\b', 'i');
          return regex.test(campaign);
        }
        return campaign.includes(k);
      });
      if (matches) {
        return rule.name;
      }
    }
  }

  return 'No identificado';
}

function inferTipoFriccion(session) {
  const events = session?.frictionEvents || [];
  const tags = session?.tags || [];

  const searchString = [
    ...events.map(e => typeof e === 'string' ? e : (e?.type || '')),
    ...tags.map(t => String(t))
  ].join(' ').toLowerCase();

  if (searchString.includes('dead click') || searchString.includes('dead-click') || searchString.includes('click-dead')) return 'Dead click';
  if (searchString.includes('rage click') || searchString.includes('rage-click') || searchString.includes('click-rage') || searchString.includes('retry') || searchString.includes('reintento')) return 'Reintento';
  if (searchString.includes('mouse out') || searchString.includes('mouse-out') || searchString.includes('mouseout')) return 'Mouse out';
  if (searchString.includes('back') || searchString.includes('back button') || searchString.includes('retroceso')) return 'Retroceso';
  if (searchString.includes('abandon') || searchString.includes('exit') || searchString.includes('bounce')) return 'Abandono';
  if (searchString.includes('scroll')) return 'Scroll excesivo';
  if (searchString.includes('error')) return 'Error visual';
  return 'No concluyente';
}

// Cargar archivos locales para indexar sesiones
const sessionsIndex = new Map();

function loadLocalSessions(filePath) {
  if (!existsSync(filePath)) return;
  try {
    const data = JSON.parse(readFileSync(filePath, 'utf8'));
    let arr = [];
    if (Array.isArray(data)) arr = data;
    else if (data.sessions) arr = data.sessions;
    else if (data.recordings) arr = data.recordings;
    else if (data.data) arr = data.data;

    for (const s of arr) {
      const id = s.id || s.sessionId;
      if (id) {
        sessionsIndex.set(id, s);
      }
    }
  } catch (err) {
    console.error(`Error al cargar ${filePath}:`, err.message);
  }
}

// Cargar todos los archivos
loadLocalSessions('last_sessions.json');
loadLocalSessions('mouseflow_sessions_raw.json');
loadLocalSessions('mouseflow_raw_only.json');
console.log(`Sesiones indexadas localmente: ${sessionsIndex.size}`);

async function fetchFromMouseflow(id) {
  const url = `${API_URL}/websites/${WEBSITE_ID}/recordings/${id}`;
  try {
    const response = await fetch(url, {
      headers: {
        'Authorization': basicAuth,
        'Content-Type': 'application/json'
      }
    });
    if (response.ok) {
      return await response.json();
    }
  } catch (err) {
    console.error(`Error al obtener sesión ${id} desde Mouseflow:`, err.message);
  }
  return null;
}

const creds = JSON.parse(readFileSync('./service-account.json', 'utf8'));
const auth = new google.auth.GoogleAuth({ credentials: creds, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
const sheets = google.sheets({ version: 'v4', auth });
const SPREADSHEET_ID = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';

async function main() {
  console.log('Reading Google Sheet "Tabla gral" starting from Row 74...');
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: 'Tabla gral!A74:N300'
  });

  const rows = res.data.values || [];
  console.log(`Leídas ${rows.length} filas.`);

  const differences = [];
  let fetchedCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowIndex = 74 + i;

    if (!row || !row[0]) continue; // Fila vacía o separador

    const recordingUrl = row[11] || '';
    if (!recordingUrl) continue;

    // Extraer Session ID
    const match = recordingUrl.match(/\/recordings\/([a-f0-9]{32})\/play/);
    if (!match) continue;

    const id = match[1];
    let rawSession = sessionsIndex.get(id);

    if (!rawSession) {
      fetchedCount++;
      // console.log(`[Fetch] Obteniendo sesión ${id} desde la API...`);
      rawSession = await fetchFromMouseflow(id);
      if (rawSession) {
        sessionsIndex.set(id, rawSession);
      }
      await new Promise(r => setTimeout(r, 400)); // Delay para rate limit
    }

    if (!rawSession) {
      // console.log(`No se pudo obtener la sesión ${id}`);
      continue;
    }

    // Normalizar
    // normalizeMouseflowSessions espera un array o envoltorio
    const normalized = normalizeMouseflowSessions([rawSession]);
    if (!normalized || normalized.length === 0) continue;

    const normSession = normalized[0];

    const newProduct = inferProducto(normSession);
    const newFriction = inferTipoFriccion(normSession);

    const oldProduct = row[1] || '';
    const oldFriction = row[6] || '';

    const productChanged = newProduct !== oldProduct;
    const frictionChanged = newFriction !== oldFriction;

    if (productChanged || frictionChanged) {
      differences.push({
        rowIndex,
        id,
        fecha: row[0],
        oldProduct,
        newProduct,
        oldFriction,
        newFriction,
        productChanged,
        frictionChanged
      });
    }
  }

  console.log(`\n=== ANÁLISIS DE DIFERENCIAS COMPLETADO ===`);
  console.log(`Filas analizadas: ${rows.filter(r => r && r[0]).length}`);
  console.log(`Peticiones a la API de Mouseflow: ${fetchedCount}`);
  console.log(`Total de filas con cambios detectados: ${differences.length}`);
  console.log(`==========================================\n`);

  if (differences.length > 0) {
    for (const diff of differences) {
      console.log(`Fila ${diff.rowIndex} (${diff.fecha} | ID: ${diff.id}):`);
      if (diff.productChanged) {
        console.log(`  - Producto:          "${diff.oldProduct}" -> "${diff.newProduct}"`);
      }
      if (diff.frictionChanged) {
        console.log(`  - Tipo de Fricción:  "${diff.oldFriction}" -> "${diff.newFriction}"`);
      }
    }
  } else {
    console.log('No se detectaron diferencias entre la hoja actual y la nueva lógica.');
  }
}

main().catch(console.error);
