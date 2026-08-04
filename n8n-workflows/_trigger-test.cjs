const dotenv = require('dotenv');
dotenv.config();
const { google } = require('googleapis');
const creds = require('../service-account.json');
const auth = new google.auth.GoogleAuth({ credentials: creds, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
const sheets = google.sheets({ version: 'v4', auth });
const SID = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';

async function main() {
  // Limpiar estado
  await sheets.spreadsheets.values.update({
    spreadsheetId: SID, range: "'Tabla gral'!P2",
    valueInputOption: 'RAW', requestBody: { values: [['']] }
  });
  // Escribir comentario fresco
  await sheets.spreadsheets.values.update({
    spreadsheetId: SID, range: "'Tabla gral'!N2",
    valueInputOption: 'RAW',
    requestBody: { values: [['[TEST] El dead click parece ser en el menu hamburguesa, no en cotizar']] }
  });
  console.log('✅ Test: N2 con comentario, P2 limpio');
  
  // Disparar webhook manualmente
  console.log('🔔 Disparando webhook...');
  const r = await fetch('https://kernel-ai-n8n.poweredbywoow.com/webhook/mouseflow-comment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 'comment_added', row: 2, comentario: 'test' }),
  });
  console.log('Webhook status:', r.status, await r.text());
}

main().catch(e => console.error(e.message));
