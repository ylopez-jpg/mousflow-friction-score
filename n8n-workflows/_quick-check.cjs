const { google } = require('googleapis');
const creds = require('../service-account.json');
const auth = new google.auth.GoogleAuth({ credentials: creds, scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
const sheets = google.sheets({ version: 'v4', auth });

async function main() {
  const r = await sheets.spreadsheets.values.get({
    spreadsheetId: '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A',
    range: "'Tabla gral'!A2:P10",
  });
  console.log('=== FILAS CON COMENTARIOS ===');
  (r.data.values || []).forEach((row, i) => {
    const comentario = String(row[13] || '').trim();
    const estado = String(row[15] || '').trim();
    if (comentario) {
      console.log(`Fila ${i+2}: [${row[1]}] Comentario="${comentario.substring(0,50)}" Estado="${estado || '(vacio)'}"`);
    }
  });

  // Check Revisiones too
  const rev = await sheets.spreadsheets.values.get({
    spreadsheetId: '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A',
    range: "'Revisiones'!A:A",
  });
  console.log('\nRevisiones total filas:', (rev.data.values || []).length);
}

main().catch(e => console.error(e.message));
