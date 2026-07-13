import { google } from "googleapis";
import { JWT } from "google-auth-library";
import { readFileSync } from "fs";
import "dotenv/config";
const creds = JSON.parse(readFileSync("./service-account.json", "utf8"));
const auth = new JWT({ email: creds.client_email, key: creds.private_key, scopes: ["https://www.googleapis.com/auth/spreadsheets"]});
const sheets = google.sheets({ version: "v4", auth });
const data = await sheets.spreadsheets.values.get({
  spreadsheetId: process.env.GOOGLE_SHEETS_ID,
  range: "'Pruebas'!A13:M27",
});
const rows = data.data.values || [];
console.log(`\n=== Pestaña "Pruebas" - Filas 13-27 (15 sesiones insertadas) ===\n`);
for (let i = 0; i < rows.length; i++) {
  const r = rows[i];
  const num = i + 13;
  if (i === 0) {
    console.log(`ENCABEZADOS: ${r.join(' | ')}`);
    continue;
  }
  const fecha = r[0] || '';
  const producto = r[1] || '';
  const plataforma = r[2] || '';
  const so = r[3] || '';
  const etapa = r[4] || '';
  const pages = r[5] || '';
  const tipoFriccion = r[6] || '';
  const origen = r[7] || '';
  const campana = r[8] || '';
  const tiempo = r[9] || '';
  const ciudad = r[11] || '';
  const imgOk = r[12] && r[12].toString().startsWith('=IMAGE') ? 'IMAGEN_OK' : 'NO_IMG';
  console.log(`Fila ${num}: ${fecha} | ${producto.padEnd(20)} | ${plataforma.padEnd(8)} | ${so.padEnd(10)} | ${etapa.padEnd(20)} | ${pages}p | ${tipoFriccion.padEnd(12)} | ${origen.padEnd(8)} | ${campana.padEnd(20)} | ${tiempo}s | ${ciudad} | ${imgOk}`);
}
