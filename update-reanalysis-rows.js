/**
 * update-reanalysis-rows.js
 *
 * Actualiza in-place solo las 2 filas corregidas (8821f9e1... y 396eb2936...)
 * en Google Sheets, preservando todas las demás.
 *
 * Estrategia:
 *   1. Lee la hoja "Tabla gral" rango A265:L279
 *   2. Identifica el SessionId de cada fila comparando con report_rows_enriched.json
 *   3. Sobrescribe solo las celdas A:L de las filas objetivo con los datos nuevos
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

const BOLD='\x1b[1m', CYAN='\x1b[36m', GREEN='\x1b[32m', YELLOW='\x1b[33m', RED='\x1b[31m', RESET='\x1b[0m';

const TARGET_IDS = new Set([
  '8821f9e1ffce4aabbd42b3a9299cbc59', // Moto
  '396eb2936f78d708020f3722116e93fc'  // Mascotas
]);

async function main() {
  console.log(`\n${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`${BOLD}  UPDATE IN-PLACE: FILAS CORREGIDAS EN SHEETS${RESET}`);
  console.log(`${BOLD}${'═'.repeat(60)}${RESET}\n`);

  // 1. Leer el rango escrito previamente (filas 265-279)
  const expectedEndRow = 265 + dataRows.length - 1;
  console.log(`${CYAN}Leyendo ${SHEET_NAME}!A265:L${expectedEndRow} para mapear SessionIds...${RESET}`);
  const existing = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A265:L${expectedEndRow}`
  });

  const existingRows = existing.data.values || [];
  if (existingRows.length === 0) {
    console.error(`${RED}No se encontraron filas en A265:L${expectedEndRow}. Verifica que el export previo se haya hecho.${RESET}`);
    process.exit(1);
  }

  console.log(`${GREEN}  Filas leídas: ${existingRows.length}${RESET}\n`);

  // El RecordingUrl contiene el SessionId en su última parte: .../recordings/{sessionId}/play
  // Pero también podemos leer la columna L (RecordingUrl) directamente
  // Mapeamos: fila_real -> SessionId detectado
  const sheetRowToSession = new Map();
  for (let i = 0; i < existingRows.length; i++) {
    const sheetRowNum = 265 + i;
    const recordingUrl = existingRows[i][11] || ''; // columna L (índice 11)
    const m = recordingUrl.match(/recordings\/([a-f0-9]+)\/play/i);
    const sid = m ? m[1] : null;
    if (sid) sheetRowToSession.set(sheetRowNum, sid);
  }

  console.log(`${CYAN}Mapeo de filas:${RESET}`);
  for (const [rowNum, sid] of sheetRowToSession) {
    const mark = TARGET_IDS.has(sid) ? `${YELLOW}← TARGET${RESET}` : '';
    console.log(`  Fila ${rowNum}: ${sid} ${mark}`);
  }
  console.log('');

  // 2. Para cada TARGET_ID, buscar la fila en la hoja y el índice en dataRows
  const updates = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!TARGET_IDS.has(row.SessionId)) continue;

    // Buscar la fila en Sheets que tenga este SessionId
    let targetSheetRow = null;
    for (const [r, sid] of sheetRowToSession) {
      if (sid === row.SessionId) { targetSheetRow = r; break; }
    }

    if (!targetSheetRow) {
      console.warn(`${YELLOW}[WARN] No se encontró fila en Sheets para ${row.SessionId}${RESET}`);
      continue;
    }

    updates.push({
      sheetRow: targetSheetRow,
      dataRow: dataRows[i],
      sessionId: row.SessionId,
      producto: row.Producto
    });
  }

  if (updates.length === 0) {
    console.error(`${RED}No hay updates que aplicar.${RESET}`);
    process.exit(1);
  }

  // 3. Confirmar antes de escribir
  console.log(`${BOLD}Updates a aplicar:${RESET}`);
  for (const u of updates) {
    const newTipoFriccion = u.dataRow[6];
    const newDetalles = (u.dataRow[10] || '').substring(0, 80) + '...';
    console.log(`  ${CYAN}Fila ${u.sheetRow}${RESET} (${u.producto} / ${u.sessionId.substring(0,8)}...)`);
    console.log(`     Tipo fricción: ${newTipoFriccion}`);
    console.log(`     Detalles (preview): ${newDetalles}`);
  }
  console.log('');

  // 4. Escribir cada fila con values.update (rango exacto A{row}:L{row})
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
