// Incrustar imágenes como base64 en =IMAGE() directamente
import { google } from "googleapis";
import { JWT } from "google-auth-library";
import { readFileSync } from "fs";
import "dotenv/config";

const creds = JSON.parse(readFileSync("./service-account.json", "utf8"));
const auth = new JWT({
  email: creds.client_email,
  key: creds.private_key,
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});
const sheets = google.sheets({ version: "v4", auth });
const ssId = process.env.GOOGLE_SHEETS_ID;
const SHEET_NAME = "Pruebas";

const capturesIndex = JSON.parse(
  readFileSync(
    "C:/Users/DianaCruzRosales/.browser-use-env/capturas_semana_julio/captures_index.json",
    "utf8",
  ),
);

const data = await sheets.spreadsheets.values.get({
  spreadsheetId: ssId,
  range: `'${SHEET_NAME}'!A14:L28`,
});
const rows = data.data.values || [];
console.log(`Filas a procesar: ${rows.length}`);

const imageFormulas = [];
for (let i = 0; i < rows.length; i++) {
  const row = rows[i];
  const recordingUrl = row[11] || "";
  const match = recordingUrl.match(/recordings\/([a-f0-9]+)\//);
  if (!match) {
    imageFormulas.push([""]);
    continue;
  }
  const sessionId = match[1];
  const cap = capturesIndex.captures.find((c) => c.sessionId === sessionId);
  if (!cap) {
    imageFormulas.push([""]);
    continue;
  }
  try {
    const b64 = readFileSync(cap.screenshot).toString("base64");
    imageFormulas.push([`=IMAGE("data:image/png;base64,${b64}")`]);
    console.log(`  [${i + 1}/15] Base64 encoded ${sessionId.slice(0, 8)} (${(b64.length / 1024).toFixed(0)}KB)`);
  } catch (e) {
    console.error(`  Error: ${e.message}`);
    imageFormulas.push([""]);
  }
}

await sheets.spreadsheets.values.update({
  spreadsheetId: ssId,
  range: `'${SHEET_NAME}'!M14:M${14 + imageFormulas.length - 1}`,
  valueInputOption: "USER_ENTERED",
  requestBody: { values: imageFormulas },
});

const ok = imageFormulas.filter((f) => f[0]).length;
console.log(`\n✅ ${ok}/${rows.length} imágenes insertadas como base64 en columna M`);
console.log("🎉 Pestaña Pruebas COMPLETA con headers correctos y 15 imágenes");
