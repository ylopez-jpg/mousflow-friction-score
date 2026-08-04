const { google } = require('googleapis');
const creds = require('../service-account.json');
const auth = new google.auth.GoogleAuth({ credentials: creds, scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
const sheets = google.sheets({ version: 'v4', auth });

async function main() {
  const r = await sheets.spreadsheets.values.get({
    spreadsheetId: '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A',
    range: "'Tabla gral'!N1:P200",
  });
  const rows = r.data.values || [];
  console.log('Header:', rows[0]);
  console.log('\n=== TODAS las filas con comentarios ===');
  let pending = 0;
  rows.slice(1).forEach((row, i) => {
    const comment = String(row[0] || '').trim();
    const responsable = String(row[1] || '').trim();
    const estado = String(row[2] || '').trim();
    if (comment) {
      const isPending = !estado.includes('✅') && !estado.toLowerCase().includes('revisado');
      console.log(`Fila ${i+2}: Comment="${comment.substring(0,50)}" | Estado="${estado}" | ${isPending ? '⏳ PENDIENTE' : '✅ YA REVISADO'}`);
      if (isPending) pending++;
    }
  });
  console.log('\nTotal con comentario:', rows.slice(1).filter(r => String(r[0] || '').trim()).length);
  console.log('Pendientes reales:', pending);
}

main().catch(e => console.error(e.message));
