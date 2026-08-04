const { google } = require('googleapis');
const creds = require('../service-account.json');
const auth = new google.auth.GoogleAuth({
  credentials: creds,
  scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
});
const sheets = google.sheets({ version: 'v4', auth });
const SHEET_ID = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';

async function main() {
  const r = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: "'Tabla gral'!A1:P10000",
  });
  const rows = r.data.values || [];
  const header = rows[0];

  // Buscar columna de RecordingUrl (L) o buscar en toda la fila por el id de sesión
  const targetId = 'ef9a176af83bf24fe6e9b451407b02ec';
  
  let foundRow = null;
  let rowIndex = -1;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const match = row.some(cell => String(cell).includes(targetId));
    if (match) {
      foundRow = row;
      rowIndex = i + 1;
      break;
    }
  }

  if (foundRow) {
    console.log(`\n✅ Sesión encontrada en la Fila ${rowIndex} del Google Sheet!\n`);
    header.forEach((h, idx) => {
      console.log(`  ${h || 'Columna ' + String.fromCharCode(65 + idx)}: ${foundRow[idx] || ''}`);
    });
  } else {
    console.log(`❌ No se encontró la sesión con ID ${targetId} en el Google Sheet.`);
  }
}

main().catch(e => console.error(e.message));
