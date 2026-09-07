import { google } from 'googleapis';
import path from 'path';

const auth = new google.auth.GoogleAuth({
  keyFile: 'service-account.json',
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});

const sheets = google.sheets({ version: 'v4', auth });
const spreadsheetId = '1K8Gajyxelg68ZlGbQskqE8LVTFW3MDXrPTEIzHtES4A';

async function main() {
  const metadata = await sheets.spreadsheets.get({ spreadsheetId });
  const sheetNames = metadata.data.sheets.map(s => s.properties.title);
  console.log('Available sheets:', sheetNames);

  // Intentar leer la primera fila de "Revisiones" si existe
  if (sheetNames.includes('Revisiones')) {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: 'Revisiones!1:1',
    });
    console.log('Headers in Revisiones:', res.data.values);
  } else {
    console.log('Revisiones sheet does NOT exist!');
  }
}

main().catch(console.error);
