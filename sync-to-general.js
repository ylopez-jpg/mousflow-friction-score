import { google } from 'googleapis';
import { readFileSync } from 'fs';

const SPREADSHEET_ID = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';
const SOURCE_TAB = 'reporte_diario';
const TARGET_TAB = 'Tabla gral';

// --- 1. Autenticar ---
const credentials = JSON.parse(readFileSync('./service-account.json', 'utf8'));
const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/spreadsheets']
});
const sheets = google.sheets({ version: 'v4', auth });

console.log('========================================');
console.log('Sync: reporte_diario → Tabla gral');
console.log('========================================\n');

try {
  // --- 2. Leer datos de reporte_diario (sin encabezado) ---
  const sourceData = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SOURCE_TAB}!A2:Z1000`
  });

  const sourceRows = sourceData.data.values || [];
  if (sourceRows.length === 0) {
    console.error('No hay datos en reporte_diario para copiar.');
    process.exit(1);
  }

  console.log(`Datos en ${SOURCE_TAB}: ${sourceRows.length} filas (sin encabezado)`);

  // --- 3. Verificar última fila en Tabla gral ---
  const targetData = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${TARGET_TAB}!A1:Z1000`
  });

  const targetRows = targetData.data.values || [];
  const lastRow = targetRows.length;
  const startRow = lastRow + 1;
  const endRow = startRow + sourceRows.length - 1;

  console.log(`Datos actuales en ${TARGET_TAB}: ${lastRow} filas`);
  console.log(`Se agregarán filas ${startRow} a ${endRow}\n`);

  // --- 4. Escribir datos en Tabla gral ---
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${TARGET_TAB}!A${startRow}:M${endRow}`,
    valueInputOption: 'RAW',
    requestBody: { values: sourceRows }
  });

  console.log('✅ Sincronización completada');
  console.log(`URL: https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit#gid=0`);
  console.log(`\nResumen:`);
  console.log(`  Filas copiadas: ${sourceRows.length}`);
  console.log(`  Destino: ${TARGET_TAB}!A${startRow}:M${endRow}`);

} catch (err) {
  console.error('\n--- ERROR ---');
  console.error('Mensaje:', err.message);
  if (err.code === 403) {
    console.error('Permiso denegado. Verifica que la cuenta de servicio tenga acceso.');
  }
  process.exit(1);
}
