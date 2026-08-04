import dotenv from 'dotenv';
import { readFileSync } from 'fs';
import { google } from 'googleapis';

dotenv.config();

const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_ID;
const SHEET_NAME = process.env.GOOGLE_SHEETS_TAB;
const SERVICE_ACCOUNT_PATH = process.env.GOOGLE_SERVICE_ACCOUNT_FILE;

const credentials = JSON.parse(readFileSync(SERVICE_ACCOUNT_PATH, 'utf8'));
const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/spreadsheets']
});

const sheets = google.sheets({ version: 'v4', auth });

// Limpiar filas 16 a 26 (duplicados)
await sheets.spreadsheets.values.clear({
  spreadsheetId: SPREADSHEET_ID,
  range: `${SHEET_NAME}!A16:L26`
});

console.log('Filas 16-26 limpiadas (duplicados eliminados)');

// Verificar resultado
const result = await sheets.spreadsheets.values.get({
  spreadsheetId: SPREADSHEET_ID,
  range: `${SHEET_NAME}!A1:L30`
});

const values = result.data.values || [];
console.log(`\nTotal filas después de limpieza: ${values.length}`);
values.forEach((row, i) => {
  const num = (i + 1).toString().padStart(2, '0');
  const fecha = row[0] || '(vacía)';
  const producto = (row[1] || '').substring(0, 40);
  console.log(`Fila ${num}: ${fecha} | ${producto}`);
});
