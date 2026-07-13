import dotenv from 'dotenv';
import { readFileSync } from 'fs';
import { google } from 'googleapis';

dotenv.config();

const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_ID;
const SERVICE_ACCOUNT_PATH = './service-account.json';

const credentials = JSON.parse(readFileSync(SERVICE_ACCOUNT_PATH, 'utf8'));

const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/spreadsheets']
});

const sheets = google.sheets({ version: 'v4', auth });

async function run() {
  console.log('Clearing rows 119-135 on Tabla gral...');
  await sheets.spreadsheets.values.clear({
    spreadsheetId: SPREADSHEET_ID,
    range: 'Tabla gral!A119:Z135'
  });
  console.log('Cleared successfully!');
}

run().catch(console.error);
