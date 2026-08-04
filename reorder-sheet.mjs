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

// 1. Leer las 3 sesiones anteriores (filas 13-15)
const prevResult = await sheets.spreadsheets.values.get({
  spreadsheetId: SPREADSHEET_ID,
  range: `${SHEET_NAME}!A13:L15`
});
const prevRows = prevResult.data.values || [];

// 2. Limpiar filas 12-15 (espacio + 3 anteriores)
await sheets.spreadsheets.values.clear({
  spreadsheetId: SPREADSHEET_ID,
  range: `${SHEET_NAME}!A12:L15`
});

// 3. Escribir línea en blanco en fila 12
await sheets.spreadsheets.values.update({
  spreadsheetId: SPREADSHEET_ID,
  range: `${SHEET_NAME}!A12:L12`,
  valueInputOption: 'RAW',
  requestBody: { values: [[]] }
});

// 4. Escribir las 3 sesiones anteriores en filas 13-15
if (prevRows.length > 0) {
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A13:L${12 + prevRows.length}`,
    valueInputOption: 'RAW',
    requestBody: { values: prevRows }
  });
}

console.log('Reordenamiento completado');

// Verificar
const result = await sheets.spreadsheets.values.get({
  spreadsheetId: SPREADSHEET_ID,
  range: `${SHEET_NAME}!A1:L30`
});

const values = result.data.values || [];
console.log(`\nTotal filas: ${values.length}`);
values.forEach((row, i) => {
  const num = (i + 1).toString().padStart(2, '0');
  const fecha = row[0] || '(vacía)';
  const producto = (row[1] || '').substring(0, 40);
  console.log(`Fila ${num}: ${fecha} | ${producto}`);
});
