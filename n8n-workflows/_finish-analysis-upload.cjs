const { google } = require('googleapis');
const creds = require('../service-account.json');
const auth = new google.auth.GoogleAuth({
  credentials: creds,
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});
const sheets = google.sheets({ version: 'v4', auth });
const SHEET_ID = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';

async function main() {
  const uxAnalysis = `1) ¿Qué pasó?: El usuario ingresó a través de una campaña de Google Ads PMax para la landing de Protección Celular. Intentó autenticarse/registrarse usando el botón de Apple Sign-In (proveedor externo). El replayer de Mouseflow muestra que este redireccionamiento causó un bounce temporal devolviéndolo a la landing principal. A pesar de esta fricción en el SSO de terceros, el usuario persistió, completando exitosamente su formulario nativo y llegando a la página final de gracias_registro.

2) ¿Por qué ocurrió?: La redirección del proveedor externo Apple causó confusión momentánea al forzar una navegación de retorno inesperada (#wregistro) antes de validar la sesión. Esto se interpreta como un fallo de consistencia en el estado del login social (SSO).

3) ¿Qué mejorar?: Optimizar el flujo de Apple Sign-In y Google SSO en dispositivos de escritorio y móvil para evitar redirecciones intermedias redundantes que devuelvan al usuario al inicio de la landing page. El usuario debe ser dirigido directo al checkout o confirmación.`;

  console.log('Subiendo el análisis UX final a la columna Detalles de la Fila 160...');
  
  await sheets.spreadsheets.values.update({
    spreadsheetId: SHEET_ID,
    range: `'Tabla gral'!K160`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [[uxAnalysis]] },
  });

  console.log('✅ Fila 160 actualizada correctamente en el Google Sheet.');
}

main().catch(e => console.error(e.message));
