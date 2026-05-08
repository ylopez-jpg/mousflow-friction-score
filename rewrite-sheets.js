import { google } from 'googleapis';
import { readFileSync, existsSync } from 'fs';
import dotenv from 'dotenv';

dotenv.config();

const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_ID;
const SHEET_NAME = process.env.GOOGLE_SHEETS_TAB || 'reporte_diario';
const REPORT_FILE = 'report_rows_enriched.json';

if (!existsSync(REPORT_FILE)) {
  console.error(`Error: no existe ${REPORT_FILE}`);
  process.exit(1);
}

const credentials = JSON.parse(readFileSync('./service-account.json', 'utf8'));
const auth = new google.auth.GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
const sheets = google.sheets({ version: 'v4', auth });

const headers = [
  'Fecha', 'Producto', 'Plataforma', 'SO', 'Etapa', '# pages',
  'Tipo de fricción', 'Detalles', 'SessionId', 'RecordingUrl',
  'FrictionScore', 'VisualSummary', 'Confidence'
];

async function main() {
  console.log('='.repeat(60));
  console.log('Reescribir reporte_diario con datos enriquecidos');
  console.log('='.repeat(60));

  // 1. Leer reporte enriquecido
  const report = JSON.parse(readFileSync(REPORT_FILE, 'utf8'));
  const rows = report.rows || [];

  console.log(`Filas en reporte enriquecido: ${rows.length}`);

  // 2. Preparar datos
  const dataRows = rows.map(r => [
    r.Fecha || '',
    r.Producto || '',
    r.Plataforma || '',
    r.SO || '',
    r.Etapa || '',
    r['# pages'] ?? 0,
    r['Tipo de fricción'] || '',
    r.Detalles || '',
    r.SessionId || '',
    r.RecordingUrl || '',
    r.FrictionScore ?? 0,
    r.VisualSummary || '',
    r.Confidence || ''
  ]);

  const allRows = [headers, ...dataRows];

  // 3. Obtener sheetId
  const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
  const sheet = spreadsheet.data.sheets?.find(s => s.properties?.title === SHEET_NAME);

  if (!sheet) {
    console.error(`La pestaña "${SHEET_NAME}" no existe.`);
    process.exit(1);
  }

  const sheetId = sheet.properties?.sheetId;

  // 4. BORRAR todas las filas excepto encabezado (si hay mas de 1 fila)
  const current = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A1:A1`
  });

  if (current.data.values && current.data.values.length > 0) {
    console.log('Borrando datos antiguos...');
    // Borrar filas 2 en adelante - limpiar range grande
    await sheets.spreadsheets.values.clear({
      spreadsheetId: SPREADSHEET_ID,
      range: `${SHEET_NAME}!A2:M1000`
    });
    console.log('Datos antiguos borrados.');
  }

  // 5. Escribir nuevo reporte (header + datos)
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A1:M${allRows.length}`,
    valueInputOption: 'RAW',
    requestBody: { values: allRows }
  });

  // 6. Formatear encabezado
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: [{
        repeatCell: {
          range: {
            sheetId,
            startRowIndex: 0,
            endRowIndex: 1,
            startColumnIndex: 0,
            endColumnIndex: 13
          },
          cell: {
            userEnteredFormat: {
              textFormat: { bold: true },
              backgroundColor: { red: 0.1, green: 0.45, blue: 0.91 }
            }
          },
          fields: 'userEnteredFormat(textFormat,backgroundColor)'
        }
      }]
    }
  });

  console.log(`\nEscritas ${dataRows.length} filas + encabezado.`);
  console.log(`URL: https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit#gid=${sheetId}`);
  console.log('='.repeat(60));
}

main().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
