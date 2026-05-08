import dotenv from 'dotenv';
import { readFileSync } from 'fs';
import { google } from 'googleapis';

dotenv.config();

// Permitir sobreescribir el archivo de entrada via argumento
const REPORT_FILE = process.argv[2] || 'report_rows.json';

// --- 1. Validar variables de entorno ---
const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_ID;
const SHEET_NAME = process.env.GOOGLE_SHEETS_TAB || 'reporte_diario';
const SERVICE_ACCOUNT_PATH = process.env.GOOGLE_SERVICE_ACCOUNT_FILE || './service-account.json';

const required = { GOOGLE_SHEETS_ID: SPREADSHEET_ID };
const missing = Object.entries(required).filter(([_, v]) => !v).map(([k]) => k);
if (missing.length) {
  console.error('Error: faltan variables en .env:', missing.join(', '));
  process.exit(1);
}

// --- 2. Validar service account ---
let credentials;
try {
  credentials = JSON.parse(readFileSync(SERVICE_ACCOUNT_PATH, 'utf8'));
} catch (err) {
  if (err.code === 'ENOENT') {
    console.error(`Error: no existe el archivo de cuenta de servicio: ${SERVICE_ACCOUNT_PATH}`);
    console.error('');
    console.error('Para obtenerlo:');
    console.error('  1. Ve a https://console.cloud.google.com/');
    console.error('  2. Crea un proyecto (o usa uno existente)');
    console.error('  3. Ve a IAM y administración > Cuentas de servicio');
    console.error('  4. Crea una cuenta de servicio y descarga el JSON');
    console.error('  5. Copia el archivo a:', SERVICE_ACCOUNT_PATH);
    console.error('  6. Comparte tu Google Sheet con el email de la cuenta de servicio');
  } else {
    console.error('Error al leer la cuenta de servicio:', err.message);
  }
  process.exit(1);
}

// --- 3. Leer reporte ---
let report;
try {
  report = JSON.parse(readFileSync(REPORT_FILE, 'utf8'));
} catch (err) {
  if (err.code === 'ENOENT') {
    console.error(`Error: no existe ${REPORT_FILE}. Ejecuta primero: npm run build:report o npm run build:report:visual`);
  } else {
    console.error('Error al leer el reporte:', err.message);
  }
  process.exit(1);
}

const rows = report.rows || [];
if (rows.length === 0) {
  console.error('Error: no hay filas para exportar.');
  process.exit(1);
}

// --- 4. Autenticar con Google Sheets ---
const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/spreadsheets']
});

const sheets = google.sheets({ version: 'v4', auth });

// --- 5. Preparar datos ---
const headers = [
  'Fecha',
  'Producto',
  'Plataforma',
  'SO',
  'Etapa',
  '# pages',
  'Tipo de fricción',
  'Detalles',
  'SessionId',
  'RecordingUrl',
  'FrictionScore',
  'VisualSummary',
  'Confidence'
];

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

// --- 6. Escribir en Google Sheets ---
console.log('========================================');
console.log('Mouseflow UX Analyzer - Paso 10');
console.log('Exportar a Google Sheets');
console.log('========================================\n');
console.log('Spreadsheet ID:', SPREADSHEET_ID);
console.log('Pestaña:', SHEET_NAME);
console.log('Filas a escribir:', dataRows.length);
console.log('');

try {
  // Verificar que la hoja existe
  const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
  const sheetExists = spreadsheet.data.sheets?.some(
    s => s.properties?.title === SHEET_NAME
  );

  if (!sheetExists) {
    console.log(`La pestaña "${SHEET_NAME}" no existe. Creándola...`);
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [{
          addSheet: {
            properties: { title: SHEET_NAME }
          }
        }]
      }
    });
    console.log(`Pestaña "${SHEET_NAME}" creada.\n`);
  }

  // Verificar si ya hay datos en la hoja
  const currentValues = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A1:A1`
  });

  const hasHeader = currentValues.data.values && currentValues.data.values.length > 0;

  if (hasHeader) {
    // --- APPEND MODE: agregar filas después de las existentes ---
    const existingData = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${SHEET_NAME}!A1:Z1000`
    });
    const existingRows = existingData.data.values || [];
    const startRow = existingRows.length + 1;
    const endRow = startRow + dataRows.length - 1;

    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `${SHEET_NAME}!A${startRow}:M${endRow}`,
      valueInputOption: 'RAW',
      requestBody: { values: dataRows }
    });

    console.log(`✅ ${dataRows.length} filas agregadas a partir de la fila ${startRow}`);
  } else {
    // --- WRITE MODE: primera escritura, incluir header ---
    const range = `${SHEET_NAME}!A1:M${allRows.length}`;

    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range,
      valueInputOption: 'RAW',
      requestBody: { values: allRows }
    });

    // Obtener sheetId para formatear encabezados
    const updatedSpreadsheet = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
    const sheetId = updatedSpreadsheet.data.sheets?.find(s => s.properties?.title === SHEET_NAME)?.properties?.sheetId;

    if (sheetId !== undefined) {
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
    }

    console.log(`✅ Primera escritura: ${dataRows.length} filas + encabezado`);
  }

  console.log('✅ Exportación completada');
  console.log(`URL: https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit#gid=0`);
  console.log('\nResumen:');
  console.log('  Encabezados:', headers.length);
  console.log('  Filas nuevas:', dataRows.length);
  console.log('  Total columnas:', headers.length);

} catch (err) {
  console.error('\n--- ERROR ---');
  if (err.code === 403) {
    console.error('Permiso denegado. Asegúrate de compartir el Google Sheet');
    console.error('con el email de la cuenta de servicio:', credentials.client_email);
  } else if (err.code === 404) {
    console.error('Spreadsheet no encontrado. Verifica el GOOGLE_SHEETS_ID.');
  } else {
    console.error('Error:', err.message);
  }
  process.exit(1);
}
