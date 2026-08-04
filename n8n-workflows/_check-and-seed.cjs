const dotenv = require('dotenv');
dotenv.config();
const { google } = require('googleapis');
const creds = require('../service-account.json');
const auth = new google.auth.GoogleAuth({
  credentials: creds,
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });

const SHEET_ID = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';

async function main() {
  // 1. Leer todas las filas
  const r = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: "'Tabla gral'!A1:P10000",
  });
  const rows = r.data.values || [];
  const header = rows[0];

  const nIdx = header.findIndex(h => h && h.toLowerCase().includes('comentario'));
  const pIdx = header.findIndex(h => h && h.toLowerCase().includes('estado'));
  console.log('Col Comentarios:', nIdx, '('+header[nIdx]+')');
  console.log('Col Estado:', pIdx, '('+header[pIdx]+')');

  // 2. Buscar filas con comentarios pendientes
  let pending = 0;
  rows.slice(1).forEach((row, i) => {
    const comment = (row[nIdx] || '').trim();
    const estado = pIdx >= 0 ? (row[pIdx] || '').trim() : '';
    if (comment && !estado.includes('Revisado')) {
      pending++;
      const producto = row[1] || '?';
      console.log(`  Fila ${i+2}: [${producto}] "${comment.substring(0, 60)}" | Estado: "${estado || '(vacío)'}"`);
    }
  });

  console.log('\nTotal pendientes:', pending);

  // 3. Si no hay pendientes, crear uno de prueba
  if (pending === 0) {
    console.log('\nNo hay comentarios pendientes. Creando uno de prueba en fila 2...');
    // Escribir un comentario de prueba en la fila 2, columna N (nIdx)
    const col = String.fromCharCode(65 + nIdx);
    await sheets.spreadsheets.values.update({
      spreadsheetId: SHEET_ID,
      range: `'Tabla gral'!${col}2`,
      valueInputOption: 'RAW',
      requestBody: { values: [['[PRUEBA n8n] Revisar si el dead click ocurre en el botón de cotizar o en el formulario']] },
    });
    console.log(`✅ Comentario de prueba escrito en ${col}2`);

    // Limpiar estado si existe
    if (pIdx >= 0) {
      const estadoCol = String.fromCharCode(65 + pIdx);
      await sheets.spreadsheets.values.update({
        spreadsheetId: SHEET_ID,
        range: `'Tabla gral'!${estadoCol}2`,
        valueInputOption: 'RAW',
        requestBody: { values: [['']] },
      });
      console.log(`✅ Estado limpiado en ${estadoCol}2`);
    }
    console.log('\nListo para disparar el workflow.');
  }
}

main().catch(e => console.error(e.message));
