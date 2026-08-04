const dotenv = require('dotenv');
dotenv.config();
const { google } = require('googleapis');
const creds = require('../service-account.json');
const auth = new google.auth.GoogleAuth({
  credentials: creds,
  scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly']
});
const sheets = google.sheets({ version: 'v4', auth });

async function main() {
  // Leer headers
  const r = await sheets.spreadsheets.values.get({
    spreadsheetId: '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A',
    range: "'Tabla gral'!A1:Z1"
  });
  const headers = r.data.values[0];
  console.log('=== HEADERS ===');
  headers.forEach((h, i) => {
    const col = String.fromCharCode(65 + i);
    console.log(`${col} (${i}): ${h}`);
  });
  console.log('\nTotal columnas:', headers.length);

  // Leer un par de filas de ejemplo
  const r2 = await sheets.spreadsheets.values.get({
    spreadsheetId: '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A',
    range: "'Tabla gral'!A2:Z3"
  });
  console.log('\n=== MUESTRA (filas 2-3) ===');
  if (r2.data.values) {
    r2.data.values.forEach((row, ri) => {
      console.log(`\nFila ${ri + 2}:`);
      row.forEach((val, ci) => {
        if (val) console.log(`  ${headers[ci] || `Col${ci}`}: ${String(val).substring(0, 80)}`);
      });
    });
  }

  // Contar total filas
  const rA = await sheets.spreadsheets.values.get({
    spreadsheetId: '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A',
    range: "'Tabla gral'!A:A"
  });
  console.log('\nTotal filas (con header):', rA.data.values?.length || 0);
}

main().catch(e => console.error(e.message));
