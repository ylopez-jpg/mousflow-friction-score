import dotenv from 'dotenv';
import { readFileSync } from 'fs';
import { google } from 'googleapis';

dotenv.config();

const auth = new google.auth.GoogleAuth({
  credentials: JSON.parse(readFileSync(process.env.GOOGLE_SERVICE_ACCOUNT_FILE, 'utf8')),
  scopes: ['https://www.googleapis.com/auth/spreadsheets']
});
const sheets = google.sheets({ version: 'v4', auth });

const resp = await sheets.spreadsheets.values.get({
  spreadsheetId: process.env.GOOGLE_SHEETS_ID,
  range: `${process.env.GOOGLE_SHEETS_TAB}!A237:L239`
});

console.log('=== Filas 237-239 ===');
for (let i = 0; i < (resp.data.values || []).length; i++) {
  const row = resp.data.values[i];
  console.log(`\n--- Fila ${237 + i} ---`);
  for (let j = 0; j < row.length; j++) {
    const headers = ['Fecha','Producto','Plataforma','SO','Etapa','# pages','Tipo de fricción','Origen','Campaña','Tiempo real','Detalles','RecordingUrl'];
    const val = (row[j] || '').toString();
    console.log(`  ${headers[j] || `col${j}`}: ${val.length > 200 ? val.substring(0, 200) + '...' : val}`);
  }
}
