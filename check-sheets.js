import { google } from 'googleapis';
import { readFileSync } from 'fs';

const creds = JSON.parse(readFileSync('./service-account.json', 'utf8'));
const auth = new google.auth.GoogleAuth({ credentials: creds, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
const sheets = google.sheets({ version: 'v4', auth });

async function check() {
  const SPREADSHEET_ID = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';

  // Leer Tabla gral
  const gral = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: 'Tabla gral!A1:L140'
  });
  console.log('=== TABLA GRAL ===');
  console.log('Filas:', gral.data.values ? gral.data.values.length : 0);
  if (gral.data.values) {
    const countsByDate = {};
    for (let i = 1; i < gral.data.values.length; i++) {
      const row = gral.data.values[i];
      if (row && row[0]) {
        const date = row[0];
        countsByDate[date] = (countsByDate[date] || 0) + 1;
      }
    }
    console.log('Cantidad de sesiones por fecha en la hoja:', countsByDate);
  }

  // Leer reporte_diario commented out
  /*
  const reporte = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: 'reporte_diario!A1:Z50'
  });
  console.log('\n=== REPORTE_DIARIO ===');
  console.log('Filas:', reporte.data.values ? reporte.data.values.length : 0);
  if (reporte.data.values) {
    for (let i = 0; i < Math.min(reporte.data.values.length, 5); i++) {
      console.log(`Fila ${i + 1}:`, reporte.data.values[i].slice(0, 8).join(' | '));
    }
  }
  */
}

check().catch(e => console.error('Error:', e.message));
