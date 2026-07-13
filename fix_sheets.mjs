// Corregir headers de Pruebas y reinsertar imágenes
import { google } from "googleapis";
import { JWT } from "google-auth-library";
import { readFileSync, createReadStream } from "fs";
import "dotenv/config";

const creds = JSON.parse(readFileSync("./service-account.json", "utf8"));
const auth = new JWT({
  email: creds.client_email,
  key: creds.private_key,
  scopes: [
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/drive.file",
  ],
});
const sheets = google.sheets({ version: "v4", auth });
const drive = google.drive({ version: "v3", auth });
const ssId = process.env.GOOGLE_SHEETS_ID;
const SHEET_NAME = "Pruebas";

// Headers correctos (formato Tabla gral)
const HEADERS = [
  "Fecha",
  "Producto",
  "Plataforma",
  "SO",
  "Etapa",
  "# pages",
  "Tipo de fricción",
  "Origen",
  "Campaña",
  "Tiempo real",
  "Detalles",
  "Ciudad",
  "Imagen",
];
await sheets.spreadsheets.values.update({
  spreadsheetId: ssId,
  range: `'${SHEET_NAME}'!A13:M13`,
  valueInputOption: "USER_ENTERED",
  requestBody: { values: [HEADERS] },
});
console.log("✅ Headers corregidos en fila 13");

// Cargar índice de capturas
const capturesIndex = JSON.parse(
  readFileSync(
    "C:/Users/DianaCruzRosales/.browser-use-env/capturas_semana_julio/captures_index.json",
    "utf8",
  ),
);

// Cargar datos de la fila
const data = await sheets.spreadsheets.values.get({
  spreadsheetId: ssId,
  range: `'${SHEET_NAME}'!A14:L28`,
});
const rows = data.data.values || [];
console.log(`Filas existentes: ${rows.length}`);

// Construir mapeo de sessionId -> posición de fila
const sessionsMeta = JSON.parse(
  readFileSync(
    "C:/Users/DianaCruzRosales/.browser-use-env/sessions_week_api.json",
    "utf8",
  ),
);
const sessionById = {};
for (const s of sessionsMeta.sessions) {
  sessionById[s.sessionId] = s;
}

// Subir imágenes y construir fórmulas =IMAGE()
async function uploadImage(filePath) {
  const fileName = `mf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`;
  const res = await drive.files.create({
    requestBody: { name: fileName, mimeType: "image/png" },
    media: { mimeType: "image/png", body: createReadStream(filePath) },
  });
  await drive.permissions.create({
    fileId: res.data.id,
    requestBody: { role: "reader", type: "anyone" },
  });
  return `https://lh3.googleusercontent.com/d/${res.data.id}`;
}

const imageFormulas = [];
for (let i = 0; i < rows.length; i++) {
  const row = rows[i];
  // Find matching capture by sessionId
  const recordingUrl = row[11] || "";
  // Extract sessionId from URL
  const match = recordingUrl.match(/recordings\/([a-f0-9]+)\//);
  if (!match) {
    imageFormulas.push([""]);
    continue;
  }
  const sessionId = match[1];
  const cap = capturesIndex.captures.find((c) => c.sessionId === sessionId);
  if (!cap) {
    console.log(`  No se encontró captura para ${sessionId}`);
    imageFormulas.push([""]);
    continue;
  }
  try {
    const url = await uploadImage(cap.screenshot);
    imageFormulas.push([`=IMAGE("${url}")`]);
    console.log(`  [${i + 1}/15] Imagen subida para ${sessionId.slice(0, 8)}`);
  } catch (e) {
    console.error(`  Error subiendo ${sessionId}: ${e.message}`);
    imageFormulas.push([""]);
  }
}

// Insertar imágenes en columna M filas 14-28
await sheets.spreadsheets.values.update({
  spreadsheetId: ssId,
  range: `'${SHEET_NAME}'!M14:M${14 + imageFormulas.length - 1}`,
  valueInputOption: "USER_ENTERED",
  requestBody: { values: imageFormulas },
});
console.log(`✅ ${imageFormulas.filter((f) => f[0]).length} imágenes insertadas en columna M`);

// Ajustar tamaño de filas
const meta = await sheets.spreadsheets.get({ spreadsheetId: ssId });
const sheet = meta.data.sheets.find((s) => s.properties.title === SHEET_NAME);
const sheetId = sheet.properties.sheetId;

const rowResizeRequests = imageFormulas.map((_, i) => ({
  updateDimensionProperties: {
    range: {
      sheetId,
      dimension: "ROWS",
      startIndex: 13 + i,
      endIndex: 14 + i,
    },
    properties: { pixelSize: 280 },
    fields: "pixelSize",
  },
}));
await sheets.spreadsheets.batchUpdate({
  spreadsheetId: ssId,
  requestBody: { requests: rowResizeRequests },
});
console.log("✅ Filas redimensionadas a 280px");

// Ajustar ancho columna M
await sheets.spreadsheets.batchUpdate({
  spreadsheetId: ssId,
  requestBody: {
    requests: [
      {
        updateDimensionProperties: {
          range: { sheetId, dimension: "COLUMNS", startIndex: 12, endIndex: 13 },
          properties: { pixelSize: 320 },
          fields: "pixelSize",
        },
      },
    ],
  },
});
console.log("✅ Columna M redimensionada a 320px");

console.log("\n🎉 Pestaña Pruebas corregida con headers y 15 imágenes");
