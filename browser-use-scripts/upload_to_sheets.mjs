// Reinsertar 15 sesiones en Pruebas con formato Tabla gral correcto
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

// 1) Borrar contenido erróneo (filas 13-28) y restaurar headers originales
console.log("Paso 1: Limpiando contenido erróneo (filas 13-28)...");

// Borrar contenido de filas 13-28, columnas A:N
await sheets.spreadsheets.values.clear({
  spreadsheetId: ssId,
  range: `'${SHEET_NAME}'!A13:N28`,
});
console.log("  ✅ Filas 13-28 limpiadas");

// Restaurar headers originales de Tabla gral en fila 1
// Ya existen, sólo verificamos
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
  "RecordingUrl",
  "Imagen", // M: imagen inline
  "Revisión", // N: dropdown
];
await sheets.spreadsheets.values.update({
  spreadsheetId: ssId,
  range: `'${SHEET_NAME}'!A1:N1`,
  valueInputOption: "USER_ENTERED",
  requestBody: { values: [HEADERS] },
});
console.log("  ✅ Headers restaurados en A1:N1");

// 2) Cargar metadata de las sesiones
console.log("\nPaso 2: Cargando sesiones...");
const sessions = JSON.parse(
  readFileSync(
    "C:/Users/DianaCruzRosales/.browser-use-env/sessions_week_api.json",
    "utf8",
  ),
);
const capturesIndex = JSON.parse(
  readFileSync(
    "C:/Users/DianaCruzRosales/.browser-use-env/capturas_semana_julio/captures_index.json",
    "utf8",
  ),
);
const sessionsById = {};
for (const s of sessions.sessions) {
  sessionsById[s.sessionId] = s;
}

// 3) Mapeo Producto (URL → categoría Tabla gral)
function mapProducto(entryPage) {
  if (!entryPage) return "Mascotas";
  const ep = entryPage.toLowerCase();
  if (ep.includes("mascota")) return "Mascotas";
  if (ep.includes("moto")) return "Moto";
  if (ep.includes("auto")) return "Autos";
  if (ep.includes("ciclista")) return "Ciclistas";
  if (ep.includes("vida")) return "Vida";
  if (ep.includes("celular") || ep.includes("maslow") || ep.includes("proteccion")) return "Proteccion Celular";
  if (ep.includes("medic") || ep.includes("salud") || ep.includes("hospital") || ep.includes("gasto")) return "Seguro Medico";
  return "Mascotas";
}

function mapPlataforma(device) {
  if (!device) return "Desktop";
  return device.toLowerCase().includes("mobile") || device.toLowerCase().includes("phone") || device.toLowerCase().includes("android") || device.toLowerCase().includes("iphone") || device.toLowerCase().includes("ipad")
    ? "Movil"
    : "Desktop";
}

function mapSO(os) {
  if (!os) return "Windows";
  const o = os.toLowerCase();
  if (o.includes("android")) return "Android";
  if (o.includes("ios") || o.includes("iphone") || o.includes("ipad") || o.includes("mac os") || o.includes("macos")) return "iOS";
  if (o.includes("windows")) return "Windows";
  if (o.includes("mac")) return "macOS";
  if (o.includes("linux")) return "Linux";
  return "Windows";
}

function mapEtapa(pagesCount) {
  return (pagesCount && pagesCount > 1) ? "Después de registro" : "Antes de registro";
}

function mapOrigen(referrer, referrerType) {
  const r = (referrer || "").toLowerCase();
  const rt = (referrerType || "").toLowerCase();
  if (rt.includes("search") || r.includes("google") || r.includes("bing")) return "Search";
  if (rt.includes("social") || r.includes("facebook") || r.includes("instagram") || r.includes("twitter")) return "Social";
  if (rt.includes("direct") || r === "" || r === "(no referrer)") return "Direct";
  if (rt.includes("referral") || rt.includes("link")) return "Link";
  if (rt.includes("internal")) return "Internal";
  if (rt.includes("email") || rt.includes("mail")) return "Email";
  if (rt.includes("paid")) return "Search";
  if (rt === "unknown" || rt === "unknown referrer") return "unknown";
  return "Direct";
}

function mapTipoFriccion(session) {
  if (!session) return "";
  const fs = session.frictionScore || 0;
  if (fs >= 4) return "Retroceso";
  if (fs >= 2) return "Dead click";
  if (fs >= 1) return "Mouse out";
  if (fs === 0) return "";
  return "";
}

function buildDetalles(session) {
  if (!session) return "";
  const s = session;
  const fscore = s.frictionScore || 0;
  const cityCountry = [s.city, s.country].filter(Boolean).join(", ");
  const entry = s.entryPage || "?";

  let detalles = `1. ¿Qué pasó? El usuario llegó a "${mapProducto(entry)}" desde ${mapPlataforma(s.device)} ${mapSO(s.os)} vía ${mapOrigen(s.referrer, s.referrerType)}`;
  if (s.variables && s.variables.utm_campaign) {
    detalles += `, campaña "${s.variables.utm_campaign}"`;
  }
  detalles += `. En etapa "${mapEtapa(s.pagesCount)}" visitó ${s.pagesCount || 1} páginas durante ${Math.round((s.duration || 0) / 1000)}s`;
  if (fscore === 0) {
    detalles += " sin fricción detectada.";
  } else {
    detalles += `, friction score: ${fscore}.`;
  }

  detalles += `\n\n2. ¿Por qué ocurrió? `;
  if (fscore === 0) {
    detalles += "Sesión sin eventos de fricción significativos según Mouseflow.";
  } else if (fscore >= 4) {
    detalles += "Fricción alta. El usuario mostró signos de abandono o confusión significativa. ";
    detalles += "Hipótesis: puede ser UX bloqueante, contenido confuso, o problema técnico.";
  } else {
    detalles += "Fricción moderada. El usuario interactuó de forma subóptima. ";
    detalles += "Hipótesis: revisar el flujo específico de URLs en Mouseflow playback para identificar puntos de duda.";
  }

  detalles += `\n\n3. ¿Qué mejorar? Recomendación: `;
  if (fscore === 0) {
    detalles += "Sesión limpia. No requiere acción prioritaria. Considerar como benchmark de comportamiento exitoso.";
  } else {
    detalles += `Revisar el flujo de navegación completo de esta sesión en Mouseflow playback (SessionId: ${s.sessionId}). `;
    detalles += "Identificar el punto exacto donde el usuario pierde el rumbo. ";
    detalles += "Priorizar la reducción de friction score: mejorar feedback visual, simplificar el flujo, y agregar microcopy donde sea necesario.";
  }

  return detalles;
}

// 4) Subir imágenes a Drive y construir filas
console.log("\nPaso 3: Subiendo imágenes a Drive...");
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

const rows = [];
const images = [];
for (let i = 0; i < capturesIndex.captures.length; i++) {
  const cap = capturesIndex.captures[i];
  const session = sessionsById[cap.sessionId];
  if (!session) continue;
  const entry = session.entryPage || "";
  const producto = mapProducto(entry);
  const plataforma = mapPlataforma(session.device);
  const so = mapSO(session.os);
  const etapa = mapEtapa(session.pagesCount);
  const origen = mapOrigen(session.referrer, session.referrerType);
  const campana = (session.variables && session.variables.utm_campaign) || "No identificada";
  const tiempoReal = Math.round((session.duration || 0) / 1000);
  const detalles = buildDetalles(session);
  const recordingUrl = `https://app.mouseflow.com/websites/${process.env.MOUSEFLOW_WEBSITE_ID}/recordings/${session.sessionId}/play`;
  // Solo guardamos 12 columnas (A-L); la imagen M se inserta aparte
  rows.push([
    session.date,
    producto,
    plataforma,
    so,
    etapa,
    session.pagesCount || 1,
    mapTipoFriccion(session),
    origen,
    campana,
    tiempoReal,
    detalles,
    recordingUrl,
  ]);
  images.push(cap.screenshot);
  process.stdout.write(`  [${i + 1}/15] ${session.sessionId.slice(0, 12)}...\n`);
}

// 5) Insertar filas A13:L27
console.log("\nPaso 4: Insertando datos en filas 13-27...");
const START_ROW = 13;
await sheets.spreadsheets.values.update({
  spreadsheetId: ssId,
  range: `'${SHEET_NAME}'!A${START_ROW}:L${START_ROW + rows.length - 1}`,
  valueInputOption: "USER_ENTERED",
  requestBody: { values: rows },
});
console.log(`  ✅ ${rows.length} filas insertadas`);

// 6) Incrustar imágenes en columna M como =IMAGE("data:image/png;base64,...")
console.log("\nPaso 5: Incrustando imágenes en columna M como base64...");

const imageFormulas = [];
for (let i = 0; i < images.length; i++) {
  const b64 = readFileSync(images[i]).toString("base64");
  imageFormulas.push([`=IMAGE("data:image/png;base64,${b64}")`]);
  process.stdout.write(`  [${i + 1}/15] img encoded (${(b64.length / 1024).toFixed(1)}KB)\n`);
}

await sheets.spreadsheets.values.update({
  spreadsheetId: ssId,
  range: `'${SHEET_NAME}'!M${START_ROW}:M${START_ROW + imageFormulas.length - 1}`,
  valueInputOption: "USER_ENTERED",
  requestBody: { values: imageFormulas },
});
console.log(`  ✅ ${imageFormulas.length} imágenes insertadas como =IMAGE() base64`);

// Ajustar tamaño de filas a 280px
const meta = await sheets.spreadsheets.get({ spreadsheetId: ssId });
const sheet = meta.data.sheets.find((s) => s.properties.title === SHEET_NAME);
const sheetId = sheet.properties.sheetId;

const rowResizeRequests = imageFormulas.map((_, i) => ({
  updateDimensionProperties: {
    range: {
      sheetId,
      dimension: "ROWS",
      startIndex: START_ROW - 1 + i,
      endIndex: START_ROW + i,
    },
    properties: { pixelSize: 280 },
    fields: "pixelSize",
  },
}));
await sheets.spreadsheets.batchUpdate({
  spreadsheetId: ssId,
  requestBody: { requests: rowResizeRequests },
});

// Ajustar ancho columna M
await sheets.spreadsheets.batchUpdate({
  spreadsheetId: ssId,
  requestBody: {
    requests: [
      {
        updateDimensionProperties: {
          range: { sheetId, dimension: "COLUMNS", startIndex: 12, endIndex: 13 },
          properties: { pixelSize: 280 },
          fields: "pixelSize",
        },
      },
    ],
  },
});
console.log("  ✅ Filas y columna M redimensionadas");

console.log("\n🎉 15 sesiones insertadas con formato Tabla gral en Pruebas");
