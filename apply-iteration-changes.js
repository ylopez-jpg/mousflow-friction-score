/**
 * apply-iteration-changes.js
 *
 * Aplica las 2 mejoras de iteración sobre las filas 237, 238, 239:
 *  1. Restaurar el 'Tipo de fricción' original de Mouseflow (Dead click)
 *     en lugar del análisis de Gemini.
 *  2. Convertir el 'Tiempo real' de segundos a formato legible (X min Y s)
 *     ej. 250 -> '4 min 10 s'.
 *
 * También re-sube los cambios a Google Sheets.
 *
 * Uso:
 *   node apply-iteration-changes.js
 */

import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { google } from 'googleapis';

dotenv.config();

const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_ID;
const SHEET_NAME     = process.env.GOOGLE_SHEETS_TAB || 'Tabla gral';
const SERVICE_ACCOUNT_PATH = process.env.GOOGLE_SERVICE_ACCOUNT_FILE || './service-account.json';
const REPORT_FILE    = 'report_rows.json';
const ENRICHED_FILE  = 'report_rows_enriched.json';

// IDs objetivo
const TARGET_IDS = new Set([
  '4ea30b79c340e58a0b2fb996325dd241', // Fila 237 - Seguro Medico
  '8821f9e1ffce4aabbd42b3a9299cbc59', // Fila 238 - Moto
  'c3a98afaf80a28f5a71ce9f94a121b6d'  // Fila 239 - Ciclistas
]);

// === Funciones utilitarias ===
function secondsToMinSec(seconds) {
  if (typeof seconds !== 'number' || isNaN(seconds)) return String(seconds);
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m} min ${s} s`;
}

const BOLD='\x1b[1m', CYAN='\x1b[36m', GREEN='\x1b[32m', YELLOW='\x1b[33m', RED='\x1b[31m', RESET='\x1b[0m';

// === Main ===
async function main() {
  console.log(`\n${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`${BOLD}  ITERACIÓN 2: RESTAURAR MOUSEFLOW + FORMATO TIEMPO${RESET}`);
  console.log(`${BOLD}${'═'.repeat(60)}${RESET}\n`);

  if (!SPREADSHEET_ID) {
    console.error(`${RED}Error: GOOGLE_SHEETS_ID no está configurado${RESET}`);
    process.exit(1);
  }

  if (!existsSync(REPORT_FILE) || !existsSync(ENRICHED_FILE)) {
    console.error(`${RED}Error: faltan archivos JSON necesarios${RESET}`);
    process.exit(1);
  }

  // 1. Cargar archivos
  const reportBase = JSON.parse(readFileSync(REPORT_FILE, 'utf8'));
  const enriched   = JSON.parse(readFileSync(ENRICHED_FILE, 'utf8'));

  // 2. Aplicar cambios en enriched.json
  const baseRowsMap = new Map(
    (reportBase.rows || []).map(r => [r.SessionId, r])
  );

  const updates = [];
  for (const row of (enriched.rows || [])) {
    if (!TARGET_IDS.has(row.SessionId)) continue;

    const baseRow = baseRowsMap.get(row.SessionId);
    if (!baseRow) continue;

    const oldTipoFriccion = row['Tipo de fricción'];
    const oldTiempoReal   = row['Tiempo real'];

    // Cambio 1: Restaurar Tipo de fricción de Mouseflow
    row['Tipo de fricción'] = baseRow['Tipo de fricción']; // "Dead click"

    // Cambio 2: Formatear Tiempo real a "X min Y s"
    row['Tiempo real'] = secondsToMinSec(baseRow['Tiempo real']);

    updates.push({
      sessionId: row.SessionId,
      producto: row.Producto,
      oldTipoFriccion,
      newTipoFriccion: row['Tipo de fricción'],
      oldTiempoReal,
      newTiempoReal: row['Tiempo real']
    });
  }

  console.log(`${CYAN}Cambios a aplicar:${RESET}`);
  for (const u of updates) {
    console.log(`  ${YELLOW}→${RESET} ${u.sessionId} (${u.producto})`);
    console.log(`     Tipo fricción:  "${u.oldTipoFriccion}"  →  "${u.newTipoFriccion}"`);
    console.log(`     Tiempo real:    ${u.oldTiempoReal}  →  "${u.newTiempoReal}"`);
  }
  console.log('');

  // 3. Guardar enriched.json actualizado
  enriched.generatedAt = new Date().toISOString();
  enriched.lastIteration = {
    appliedAt: new Date().toISOString(),
    changes: 'Restored Mouseflow friction type + formatted time as X min Y s'
  };
  writeFileSync(ENRICHED_FILE, JSON.stringify(enriched, null, 2));
  console.log(`${GREEN}✓ Archivo ${ENRICHED_FILE} actualizado localmente${RESET}\n`);

  // 4. Subir cambios a Google Sheets
  console.log(`${CYAN}Conectando a Google Sheets...${RESET}`);
  const credentials = JSON.parse(readFileSync(SERVICE_ACCOUNT_PATH, 'utf8'));
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets']
  });
  const sheets = google.sheets({ version: 'v4', auth });

  // 5. Encontrar las filas reales en Sheets
  const HEADERS = [
    'Fecha', 'Producto', 'Plataforma', 'SO', 'Etapa', '# pages',
    'Tipo de fricción', 'Origen', 'Campaña', 'Tiempo real', 'Detalles', 'RecordingUrl'
  ];

  console.log(`${CYAN}Leyendo ${SHEET_NAME}!A1:L300 para localizar filas...${RESET}`);
  const existing = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A1:L300`
  });

  const existingRows = existing.data.values || [];
  if (existingRows.length === 0) {
    console.error(`${RED}No se encontraron filas en la hoja${RESET}`);
    process.exit(1);
  }

  const sheetRowToSession = new Map();
  for (let i = 0; i < existingRows.length; i++) {
    const sheetRowNum = i + 1;
    const recordingUrl = existingRows[i][11] || '';
    const m = recordingUrl.match(/recordings\/([a-f0-9]+)\/play/i);
    const sid = m ? m[1] : null;
    if (sid) sheetRowToSession.set(sheetRowNum, sid);
  }

  // 6. Construir updates para Sheets
  const enrichedMap = new Map(
    (enriched.rows || []).map(r => [r.SessionId, r])
  );

  const dataRows = (enriched.rows || []).map(r => [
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

  const sheetUpdates = [];
  for (let i = 0; i < (enriched.rows || []).length; i++) {
    const row = enriched.rows[i];
    if (!TARGET_IDS.has(row.SessionId)) continue;

    const found = [...sheetRowToSession].find(([_, sid]) => sid === row.SessionId);
    if (!found) {
      console.warn(`${YELLOW}[WARN] No se encontró fila en Sheets para ${row.SessionId}${RESET}`);
      continue;
    }

    sheetUpdates.push({
      sheetRow: found[0],
      dataRow: dataRows[i],
      sessionId: row.SessionId,
      producto: row.Producto,
      newTipo: row['Tipo de fricción'],
      newTiempo: row['Tiempo real']
    });
  }

  // 7. Mostrar preview y aplicar
  console.log(`${BOLD}Updates a aplicar a Sheets:${RESET}`);
  for (const u of sheetUpdates) {
    console.log(`  ${CYAN}Fila ${u.sheetRow}${RESET} (${u.producto} / ${u.sessionId.substring(0,8)}...)`);
    console.log(`     Tipo fricción:  "${u.newTipo}"`);
    console.log(`     Tiempo real:    "${u.newTiempo}"`);
  }
  console.log('');

  for (const u of sheetUpdates) {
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
  console.log(`${GREEN}${BOLD}  ✅  ITERACIÓN 2 COMPLETADA${RESET}`);
  console.log(`${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`  • 3 filas actualizadas en Sheets`);
  console.log(`  • Tipo de fricción restaurado al original de Mouseflow`);
  console.log(`  • Tiempo real formateado como 'X min Y s'`);
  console.log(`URL: https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit#gid=0`);
  console.log('');
}

main().catch(err => {
  console.error(`${RED}[FATAL]${RESET}`, err.message);
  if (err.code === 403) console.error('Permiso denegado. Verifica que la service account tenga acceso al Sheet.');
  if (err.code === 404) console.error('Spreadsheet no encontrado.');
  process.exit(1);
});
