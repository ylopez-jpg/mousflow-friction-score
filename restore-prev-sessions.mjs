import dotenv from 'dotenv';
import { readFileSync, writeFileSync } from 'fs';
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

const result = await sheets.spreadsheets.values.get({
  spreadsheetId: SPREADSHEET_ID,
  range: `${SHEET_NAME}!A2:L1000`
});

const rows = result.data.values || [];
console.log(`Filas leídas: ${rows.length}`);

const todayRows = rows.map((r) => ({
  Fecha: r[0] || '',
  Producto: r[1] || '',
  Plataforma: r[2] || '',
  SO: r[3] || '',
  Etapa: r[4] || '',
  '# pages': Number(r[5]) || 0,
  'Tipo de fricción': r[6] || '',
  Origen: r[7] || '',
  Campaña: r[8] || '',
  'Tiempo real': Number(r[9]) || 0,
  Detalles: r[10] || '',
  SessionId: '',
  RecordingUrl: r[11] || '',
  FrictionScore: 0,
  VisualSummary: '',
  Confidence: ''
}));

const previousReport = JSON.parse(readFileSync('prev_report_backup.json', 'utf8'));

const combined = {
  generatedAt: new Date().toISOString(),
  totalRows: previousReport.rows.length + 1 + todayRows.length,
  previousRows: previousReport.rows.length,
  blankRow: true,
  newRows: todayRows.length,
  success: previousReport.rows.length + todayRows.length,
  failed: 0,
  rows: [
    ...previousReport.rows,
    {
      separator: true,
      Fecha: '',
      Producto: '— Sesiones de ' + (todayRows[0]?.Fecha || 'hoy') + ' —',
      Plataforma: '',
      SO: '',
      Etapa: '',
      '# pages': 0,
      'Tipo de fricción': '',
      Origen: '',
      Campaña: '',
      'Tiempo real': 0,
      Detalles: '',
      SessionId: '',
      RecordingUrl: '',
      FrictionScore: 0,
      VisualSummary: '',
      Confidence: ''
    },
    ...todayRows
  ]
};

writeFileSync('report_rows_enriched.json', JSON.stringify(combined, null, 2), 'utf8');
console.log('Archivo combinado guardado: ' + combined.rows.length + ' filas totales');
console.log('  - ' + previousReport.rows.length + ' sesiones previas');
console.log('  - 1 fila en blanco (separador)');
console.log('  - ' + todayRows.length + ' sesiones nuevas');
