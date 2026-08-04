/**
 * update-sheets-detalles.js
 *
 * Actualiza in-place las 3 filas 237, 238, 239 de Google Sheets con los
 * nuevos análisis UX (post-auth, sin fricción en login/registro) generados
 * por el script reanalyze-rows-237-239.js
 *
 * Estrategia:
 *   1. Lee la hoja "Tabla gral" rango A1:L300
 *   2. Identifica la fila real de cada SessionId objetivo
 *   3. Sobrescribe solo las celdas A:L de las filas encontradas
 */

import dotenv from 'dotenv';
import { readFileSync } from 'fs';
import { google } from 'googleapis';

dotenv.config();

const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_ID;
const SHEET_NAME     = process.env.GOOGLE_SHEETS_TAB || 'Tabla gral';
const SERVICE_ACCOUNT_PATH = process.env.GOOGLE_SERVICE_ACCOUNT_FILE || './service-account.json';

if (!SPREADSHEET_ID) {
  console.error('Error: GOOGLE_SHEETS_ID no está configurado');
  process.exit(1);
}

const credentials = JSON.parse(readFileSync(SERVICE_ACCOUNT_PATH, 'utf8'));
const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/spreadsheets']
});
const sheets = google.sheets({ version: 'v4', auth });

const enriched = JSON.parse(readFileSync('report_rows_enriched.json', 'utf8'));
const rows = enriched.rows || [];

// Columnas a escribir (mismas que google-sheets.js)
const HEADERS = [
  'Fecha', 'Producto', 'Plataforma', 'SO', 'Etapa', '# pages',
  'Tipo de fricción', 'Origen', 'Campaña', 'Tiempo real', 'Detalles', 'RecordingUrl'
];

const dataRows = rows.map(r => [
  r.Fecha || '',
  r.Producto || '',
  r.Plataforma || '',
  r.SO || '',
  r.Etapa || '',
  r['# pages'] ?? 0,
  r['Tipo de fricción'] || '',
  r.Origen || '',
  r.Campaña || '',
  r['Tiempo real'] ?? 0,
  r.Detalles || '',
  r.RecordingUrl || ''
]);

// IDs objetivo (filas 237, 238, 239)
const TARGET_IDS = new Set([
  '4ea30b79c340e58a0b2fb996325dd241', // Fila 237 - Seguro Medico
  '8821f9e1ffce4aabbd42b3a9299cbc59', // Fila 238 - Moto
  'c3a98afaf80a28f5a71ce9f94a121b6d'  // Fila 239 - Ciclistas
]);

const BOLD='\x1b[1m', CYAN='\x1b[36m', GREEN='\x1b[32m', YELLOW='\x1b[33m', RED='\x1b[31m', RESET='\x1b[0m';

async function main() {
  console.log(`\n${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`${BOLD}  ACTUALIZAR FILAS 237-239 EN GOOGLE SHEETS${RESET}`);
  console.log(`${BOLD}${'═'.repeat(60)}${RESET}\n`);

  // 1. Leer un rango amplio para encontrar las filas objetivo
  console.log(`${CYAN}Leyendo ${SHEET_NAME}!A1:L300 para mapear SessionIds...${RESET}`);
  const existing = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A1:L300`
  });

  const existingRows = existing.data.values || [];
  if (existingRows.length === 0) {
    console.error(`${RED}No se encontraron filas en ${SHEET_NAME}!A1:L300${RESET}`);
    process.exit(1);
  }

  console.log(`${GREEN}  Filas leídas: ${existingRows.length}${RESET}\n`);

  // 2. Mapear: número de fila real -> SessionId detectado desde la columna L (RecordingUrl)
  const sheetRowToSession = new Map();
  for (let i = 0; i < existingRows.length; i++) {
    const sheetRowNum = i + 1; // porque leí desde A1
    const recordingUrl = existingRows[i][11] || ''; // columna L (índice 11)
    const m = recordingUrl.match(/recordings\/([a-f0-9]+)\/play/i);
    const sid = m ? m[1] : null;
    if (sid) sheetRowToSession.set(sheetRowNum, sid);
  }

  console.log(`${CYAN}Buscando filas objetivo (237, 238, 239)...${RESET}`);
  const targetRowsFound = [];
  for (const [rowNum, sid] of sheetRowToSession) {
    if (TARGET_IDS.has(sid)) {
      targetRowsFound.push({ rowNum, sid });
      console.log(`  ${YELLOW}✓${RESET} Encontrada en fila ${rowNum}: ${sid}`);
    }
  }
  console.log('');

  if (targetRowsFound.length === 0) {
    console.error(`${RED}No se encontraron las sesiones objetivo en la hoja${RESET}`);
    process.exit(1);
  }

  // 3. Para cada TARGET_ID, buscar la fila en la hoja y el índice en dataRows
  const updates = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!TARGET_IDS.has(row.SessionId)) continue;

    // Buscar la fila en Sheets que tenga este SessionId
    const found = targetRowsFound.find(t => t.sid === row.SessionId);
    if (!found) {
      console.warn(`${YELLOW}[WARN] No se encontró fila en Sheets para ${row.SessionId}${RESET}`);
      continue;
    }

    updates.push({
      sheetRow: found.rowNum,
      dataRow: dataRows[i],
      sessionId: row.SessionId,
      producto: row.Producto
    });
  }

  if (updates.length === 0) {
    console.error(`${RED}No hay updates que aplicar.${RESET}`);
    process.exit(1);
  }

  // 4. Confirmar antes de escribir
  console.log(`${BOLD}Updates a aplicar:${RESET}`);
  for (const u of updates) {
    const newTipoFriccion = u.dataRow[6];
    const newDetalles = (u.dataRow[10] || '').substring(0, 80) + '...';
    console.log(`  ${CYAN}Fila ${u.sheetRow}${RESET} (${u.producto} / ${u.sessionId.substring(0,8)}...)`);
    console.log(`     Tipo fricción: ${newTipoFriccion}`);
    console.log(`     Detalles (preview): ${newDetalles}`);
  }
  console.log('');

  // 5. Escribir cada fila con values.update
  for (const u of updates) {
    const range = `${SHEET_NAME}!A${u.sheetRow}:L${u.sheetRow}`;
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range,
      valueInputOption: 'RAW',
      requestBody: { values: [u.dataRow] }
    });
    console.log(`${GREEN}  ✓ Fila ${u.sheetRow} actualizada${RESET} (${u.sessionId.substring(0,8)}...)`);
  }

  console.log(`\n${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`${GREEN}${BOLD}  ✅  ${updates.length} FILAS ACTUALIZADAS EN SHEETS${RESET}`);
  console.log(`${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`URL: https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit#gid=0`);
  console.log('');
}

main().catch(err => {
  console.error(`${RED}[FATAL]${RESET}`, err.message);
  if (err.code === 403) console.error('Permiso denegado. Verifica que la service account tenga acceso al Sheet.');
  if (err.code === 404) console.error('Spreadsheet no encontrado.');
  process.exit(1);
});
