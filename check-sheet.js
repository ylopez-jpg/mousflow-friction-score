import { google } from 'googleapis';
import { readFileSync } from 'fs';

const creds = JSON.parse(readFileSync('./service-account.json', 'utf8'));
const auth = new google.auth.GoogleAuth({ credentials: creds, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
const sheets = google.sheets({ version: 'v4', auth });
const SPREADSHEET_ID = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';

async function check() {
  const result = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: 'reporte_diario!A1:M10'
  });
  const rows = result.data.values || [];

  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const r = rows[i];
    const visual = r[11] || '';
    const detalles = r[7] || '';
    console.log(`\nFila ${i + 1}: SessionId=${r[8] || 'header'}`);
    console.log(`  Detalles:    ${detalles.substring(0, 100)}${detalles.length > 100 ? '...' : ''}`);
    console.log(`  VisualSummary: ${visual.substring(0, 120)}${visual.length > 120 ? '...' : ''}`);
  }
}

check().catch(e => console.error('Error:', e.message));
