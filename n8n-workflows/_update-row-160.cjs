const { google } = require('googleapis');
const creds = require('../service-account.json');
const auth = new google.auth.GoogleAuth({
  credentials: creds,
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });
const SHEET_ID = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';

async function main() {
  const rowData = [
    '2026-08-04',                   // A: Fecha
    'Proteccion Celular',            // B: Producto
    'Desktop',                      // C: Plataforma
    'Windows / Chrome',             // D: SO
    'Después de registro',          // E: Etapa
    '7',                            // F: # pages
    'Dead click',                   // G: Tipo de fricción
    'Google Ads (PMax)',            // H: Origen
    'PMax Celular',                 // I: Campaña
    '4m 0s',                        // J: Tiempo real
    'Usuario ingresó desde PMax. Intentó loguearse/registrarse usando Apple SSO (provider=apple). Retornó a la landing y finalmente completó el registro exitosamente en app.woowtodobien.com/gracias_registro con el correo moremorales131026@gmail.com.', // K: Detalles
  ];

  console.log('Actualizando Fila 160 con la metadata correcta...');
  
  await sheets.spreadsheets.values.update({
    spreadsheetId: SHEET_ID,
    range: `'Tabla gral'!A160:K160`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [rowData] },
  });

  console.log('✅ Fila 160 actualizada exitosamente.');
}

main().catch(e => console.error(e.message));
