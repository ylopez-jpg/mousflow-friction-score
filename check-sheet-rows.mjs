import dotenv from 'dotenv';
import { readFileSync } from 'fs';
import { google } from 'googleapis';

dotenv.config();

const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_ID;
const SHEET_NAME = process.env.GOOGLE_SHEETS_TAB || 'Tabla gral';
const SERVICE_ACCOUNT_PATH = process.env.GOOGLE_SERVICE_ACCOUNT_FILE || './service-account.json';

const credentials = JSON.parse(readFileSync(SERVICE_ACCOUNT_PATH, 'utf8'));
const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/spreadsheets']
});
const sheets = google.sheets({ version: 'v4', auth });

// Contar todas las filas con contenido
const res = await sheets.spreadsheets.values.get({
  spreadsheetId: SPREADSHEET_ID,
  range: `${SHEET_NAME}!A1:A1000`
});

const rows = res.data.values || [];
const lastNonEmpty = rows.length;
const lastA = rows[rows.length - 1]?.[0] || '(vacía)';

console.log('Spreadsheet ID :', SPREADSHEET_ID);
console.log('Pestaña        :', SHEET_NAME);
console.log('Filas con datos:', lastNonEmpty);
console.log('Última fila A  :', `fila ${lastNonEmpty} -> "${lastA}"`);
console.log('Siguiente libre:', `fila ${lastNonEmpty + 1}`);

// Mostrar últimas 3 filas para inspección
console.log('\nÚltimas 3 filas (columna A):');
for (let i = Math.max(0, rows.length - 3); i < rows.length; i++) {
  console.log(`  fila ${i + 1}: ${JSON.stringify(rows[i])}`);
}
