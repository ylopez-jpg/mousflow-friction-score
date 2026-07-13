import dotenv from 'dotenv';
import { readFileSync, existsSync } from 'fs';
import { google } from 'googleapis';
import { GoogleGenAI } from '@google/genai';
import path from 'path';

dotenv.config();

// Configuración de rutas y variables
const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_ID;
const SHEET_NAME = process.env.GOOGLE_SHEETS_TAB || 'Tabla gral';
const SERVICE_ACCOUNT_PATH = './service-account.json';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
const META_FILE = 'capturas/capturas_metadata.json'; // Metadata de screenshots

if (!SPREADSHEET_ID || !GEMINI_API_KEY) {
  console.error('Error: Las variables GOOGLE_SHEETS_ID y GEMINI_API_KEY son requeridas en el .env');
  process.exit(1);
}

if (!existsSync(SERVICE_ACCOUNT_PATH)) {
  console.error(`Error: No se encontró el archivo de cuenta de servicio en '${SERVICE_ACCOUNT_PATH}'`);
  process.exit(1);
}

if (!existsSync(META_FILE)) {
  console.error(`Error: No existe el archivo de capturas en '${META_FILE}'. Debes capturar las pantallas primero.`);
  process.exit(1);
}

const genAI = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
const credentials = JSON.parse(readFileSync(SERVICE_ACCOUNT_PATH, 'utf8'));

const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/spreadsheets']
});
const sheets = google.sheets({ version: 'v4', auth });

// Leer capturas y mapear por sessionId
const metaData = JSON.parse(readFileSync(META_FILE, 'utf8'));
const capturesList = metaData.captures || [];
const capturesMap = new Map();
for (const cap of capturesList) {
  if (cap.sessionId) {
    capturesMap.set(cap.sessionId, cap);
  }
}

async function analyzeSessionVisual(row, sessionId, captureInfo) {
  const date = row[0] || 'N/A';
  const product = row[1] || 'No identificado';
  const platform = row[2] || 'No concluido';
  const os = row[3] || 'N/A';
  const pages = row[5] || '0';
  const friction = row[6] || 'Dead click';

  const screenshotPath = captureInfo.collagePath || captureInfo.screenshot;
  
  if (!screenshotPath || !existsSync(screenshotPath)) {
    console.warn(`  ⚠️  No se encontró la imagen en: ${screenshotPath}. Saltando visual y usando fallback de metadatos...`);
    return null;
  }

  // Leer imagen como base64
  let imageBase64;
  try {
    const imageBuffer = readFileSync(screenshotPath);
    imageBase64 = imageBuffer.toString('base64');
  } catch (err) {
    console.error(`  ❌ Error leyendo imagen: ${err.message}`);
    return null;
  }

  const systemPrompt = `Eres un analista experto en UX, CRO y comportamiento de usuarios.
Analiza la captura de pantalla adjunta (collage de la grabación) junto con la metadata de la sesión de Mouseflow.
Genera un análisis breve en español.
Devuelve ÚNICAMENTE un JSON válido con esta estructura:
{
  "quePaso": "Describe qué pasó de forma extremadamente concisa usando términos técnicos.",
  "porQue": "Describe la hipótesis de por qué ocurrió de forma extremadamente concisa fundamentada en el diseño visual de la captura.",
  "queMejorar": "Describe la recomendación de mejora directa de forma extremadamente concisa."
}

REGLAS DE ORO:
1. Usa obligatoriamente el término técnico exacto de la fricción de Mouseflow ("dead click", "mouse out", "retroceso", "scroll excesivo", "rage click") en minúsculas en tu análisis de "quePaso" o "porQue". NO lo traduzcas al español (no uses 'clic muerto', 'toque muerto', 'salida de cursor', 'volver', etc.). Escribe exactamente "${friction.toLowerCase()}".
2. Tu análisis en "quePaso", "porQue" y "queMejorar" DEBE ser 100% congruente con la plataforma de la sesión, la cual es de tipo ${platform} (sistema operativo: ${os}).
- Si la plataforma es Movil: describe la interacción vinculada al dispositivo móvil (pantalla táctil, taps, gestos móviles) pero empleando el término técnico de fricción (por ejemplo: "el usuario experimentó un ${friction.toLowerCase()} en su pantalla móvil"). No uses nunca palabras como 'escritorio', 'desktop', 'mouse' o 'computadora'.
- Si la plataforma es Desktop: describe la interacción vinculada a la computadora (cursor, mouse, teclado) empleando el término técnico de fricción (por ejemplo: "el usuario experimentó un ${friction.toLowerCase()} con su cursor"). No uses nunca palabras como 'móvil', 'celular' o 'toques táctiles'.
3. Basa tu hipótesis ("porQue") específicamente en lo que observas visualmente en la captura (elementos de interfaz, botones, formularios, diseño general de la pantalla).
4. Sé extremadamente conciso. Cada campo del JSON debe contener máximo 15 palabras.
5. No inventes datos.`;

  const userPrompt = `Datos de la sesión:
SessionId: ${sessionId}
Producto: ${product}
Plataforma: ${platform}
Sistema Operativo: ${os}
Páginas visitadas: ${pages}
Tipo de Fricción: ${friction}`;

  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const response = await genAI.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              { text: systemPrompt + '\n\n' + userPrompt },
              { inlineData: { mimeType: 'image/png', data: imageBase64 } }
            ]
          }
        ]
      });

      const text = response?.text || '';
      
      let parsed = null;
      const jsonMatch = text.match(/```json\s*([\s\S]*?)\s*```/) || text.match(/```\s*([\s\S]*?)\s*```/);
      try {
        parsed = JSON.parse(jsonMatch ? jsonMatch[1].trim() : text.trim());
      } catch {
        // Ignorar
      }

      if (parsed && parsed.quePaso && parsed.porQue && parsed.queMejorar) {
        return `1. ¿Qué pasó? ${parsed.quePaso}\n\n2. ¿Por qué ocurrió? ${parsed.porQue}\n\n3. ¿Qué mejorar? ${parsed.queMejorar}`;
      }

      throw new Error('Respuesta de Gemini vacía o inválida.');

    } catch (err) {
      const msg = err?.message || String(err);
      const isQuota = msg.includes('429') || msg.includes('quota') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('demand') || msg.includes('503');

      if (isQuota && attempt < 4) {
        const waitTimeSec = 30;
        console.log(`\n    [Quota] Excedido límite (${msg}). Esperando ${waitTimeSec} segundos antes de reintentar (Intento ${attempt}/4)...`);
        await new Promise(r => setTimeout(r, waitTimeSec * 1000));
        continue;
      }

      console.error(`\n    [Error] Intento ${attempt} fallido para sesión ${sessionId}:`, msg);
      if (attempt === 4) {
        return null;
      }
    }
  }
}

async function main() {
  try {
    // Definir rango amplio para buscar y corregir
    let startRow = 95;
    let endRow = 118;

    const args = process.argv.slice(2);
    const startIdx = args.indexOf('--start');
    if (startIdx !== -1 && args[startIdx + 1]) {
      startRow = parseInt(args[startIdx + 1], 10);
    }
    const endIdx = args.indexOf('--end');
    if (endIdx !== -1 && args[endIdx + 1]) {
      endRow = parseInt(args[endIdx + 1], 10);
    }

    console.log(`1. Conectando a Google Sheets, cargando rango A${startRow}:N${endRow}...`);
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${SHEET_NAME}!A${startRow}:N${endRow}`
    });

    const rows = response.data.values || [];
    console.log(`Leídas ${rows.length} filas.`);
    console.log(`Iniciando análisis multimodal (Visual + Metadata) con ${GEMINI_MODEL}...`);

    let processed = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = startRow + i;
      const recordingUrl = row[11] || '';

      // Extraer sessionId de RecordingUrl
      let sessionId = `row-${rowNum}`;
      try {
        const parts = recordingUrl.split('/');
        const recIdx = parts.indexOf('recordings');
        if (recIdx !== -1 && parts[recIdx + 1]) {
          sessionId = parts[recIdx + 1];
        }
      } catch {
        // Fallback
      }

      const captureInfo = capturesMap.get(sessionId);

      if (!captureInfo) {
        console.log(`\nFila ${rowNum} (${sessionId}): No se encontraron capturas registradas en metadata. Saltando.`);
        continue;
      }

      console.log(`\nFila ${rowNum} (${sessionId}): Procesando con captura visual...`);
      console.log(`  Collage: ${captureInfo.collagePath || captureInfo.screenshot}`);

      const newDetails = await analyzeSessionVisual(row, sessionId, captureInfo);

      if (newDetails) {
        console.log(`  Escribiendo análisis visual en la hoja...`);
        await sheets.spreadsheets.values.update({
          spreadsheetId: SPREADSHEET_ID,
          range: `${SHEET_NAME}!K${rowNum}`,
          valueInputOption: 'RAW',
          requestBody: { values: [[newDetails]] }
        });
        console.log(`  ✅ Fila ${rowNum} procesada visualmente con éxito.`);
        processed++;
      } else {
        console.error(`  ❌ No se pudo analizar visualmente la Fila ${rowNum}.`);
      }

      // Esperar 12 segundos para respetar límites de llamadas API
      if (i < rows.length - 1) {
        console.log('  Esperando 12 segundos para respetar límites de llamadas...');
        await new Promise(r => setTimeout(r, 12000));
      }
    }

    console.log(`\n🎉 Análisis multimodal finalizado. Se actualizaron ${processed} filas.`);

  } catch (err) {
    console.error('Error durante el análisis visual:', err);
  }
}

main();
