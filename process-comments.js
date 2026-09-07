/**
 * process-comments.js
 *
 * Paso de Retroalimentación Humana (Human-in-the-Loop).
 *
 * Lee la columna "Comentarios" (N) de la pestaña "Tabla gral" en Google Sheets.
 * Si una fila tiene comentario pero NO tiene marca en la columna "Estado" (P),
 * re-analiza esa sesión con Gemini incorporando el feedback humano y escribe
 * el resultado en la pestaña "Revisiones".
 *
 * Uso:
 *   node process-comments.js
 */

import dotenv from 'dotenv';
import { readFileSync } from 'fs';
import { google } from 'googleapis';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

// ─── Configuración ───────────────────────────────────────────────
const SPREADSHEET_ID        = process.env.GOOGLE_SHEETS_ID;
const SOURCE_TAB            = process.env.GOOGLE_SHEETS_TAB || 'Tabla gral';
const REVIEWS_TAB           = 'Revisiones';
const SERVICE_ACCOUNT_PATH  = process.env.GOOGLE_SERVICE_ACCOUNT_FILE || './service-account.json';
const GEMINI_API_KEY        = process.env.GEMINI_API_KEY;
const GEMINI_MODEL          = process.env.GEMINI_MODEL || 'gemini-3.6-flash';

// Las columnas se detectan DINÁMICAMENTE desde el header de la hoja.
// Mapeo de nombres esperados → alias posibles (case-insensitive).
const COLUMN_ALIASES = {
  FECHA:         ['fecha'],
  PRODUCTO:      ['producto'],
  PLATAFORMA:    ['plataforma'],
  SO:            ['so', 'sistema operativo'],
  ETAPA:         ['etapa'],
  PAGES:         ['# pages', 'pages', 'paginas', 'páginas'],
  TIPO_FRICCION: ['tipo de fricción', 'tipo de friccion', 'tipo friccion'],
  ORIGEN:        ['origen'],
  CAMPANA:       ['campaña', 'campana', 'campaign'],
  TIEMPO_REAL:   ['tiempo real', 'tiempo'],
  DETALLES:      ['detalles', 'detalle'],
  RECORDING_URL: ['recordingurl', 'recording url', 'recording', 'url grabación'],
  REVISION:      ['revisión', 'revision', 'estado revisión'],
  COMENTARIOS:   ['comentarios', 'comentario'],
  RESPONSABLE:   ['responsable', 'revisor'],
};

// Se llenarán dinámicamente al leer el header
let COL = {};

function detectColumns(headerRow) {
  for (const [key, aliases] of Object.entries(COLUMN_ALIASES)) {
    const idx = headerRow.findIndex(h => {
      if (!h) return false;
      const hLower = h.toLowerCase().trim();
      return aliases.some(a => hLower === a || hLower.includes(a));
    });
    COL[key] = idx >= 0 ? idx : -1;
  }

  // La columna L a veces no tiene encabezado pero contiene URLs de Mouseflow
  if (COL.RECORDING_URL === -1) {
    // Buscar por posición 11 (L) si contiene URLs de mouseflow
    COL.RECORDING_URL = 11;
  }

  // Columna de estado: puede ser "Revisión" (M=12) o una columna P (15)
  // Usamos la columna siguiente a "Responsable" si existe
  if (COL.RESPONSABLE >= 0) {
    COL.ESTADO = COL.RESPONSABLE + 1;
  } else {
    COL.ESTADO = 15; // fallback a P
  }

  console.log('\nColumnas detectadas:');
  for (const [key, idx] of Object.entries(COL)) {
    const col = idx >= 0 ? String.fromCharCode(65 + idx) : '?';
    console.log(`  ${key}: columna ${col} (${idx})`);
  }
  console.log('');
}

// ─── Validaciones ────────────────────────────────────────────────
if (!SPREADSHEET_ID) { console.error('Error: GOOGLE_SHEETS_ID no configurada.'); process.exit(1); }
if (!GEMINI_API_KEY) { console.error('Error: GEMINI_API_KEY no configurada.'); process.exit(1); }

let credentials;
try {
  credentials = JSON.parse(readFileSync(SERVICE_ACCOUNT_PATH, 'utf8'));
} catch (err) {
  console.error(`Error: No se pudo leer ${SERVICE_ACCOUNT_PATH}:`, err.message);
  process.exit(1);
}

// ─── Auth Google Sheets ──────────────────────────────────────────
const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/spreadsheets']
});
const sheets = google.sheets({ version: 'v4', auth });

// ─── Auth Gemini ─────────────────────────────────────────────────
const genAI = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

// ─── Prompt para re-análisis con feedback humano ─────────────────
const SYSTEM_PROMPT = `Eres un analista de experiencia de usuario (UX) senior especializado en optimización de conversión.

Un analista humano ha revisado el análisis previo de una sesión de Mouseflow y ha dejado un COMENTARIO con observaciones, correcciones o preguntas adicionales.

Tu tarea es generar un ANÁLISIS REVISADO que:
1. Incorpore el feedback del humano como contexto adicional obligatorio.
2. Mantenga el enfoque POST-REGISTRO: qué hizo el usuario después de registrarse, por qué abandonó, y qué se puede mejorar.
3. Use la METADATA como base sólida de verdad (producto, URLs, dispositivo).
4. NO contradiga la metadata con las capturas.
5. Sea técnico, profesional y dirigido a un equipo de TI.
6. Sea CONCISO: máximo 150 palabras. No repitas lo que el humano ya sabe.

FORMATO: Responde ÚNICAMENTE con un objeto JSON:
{
  "analisisRevisado": "Texto conciso del análisis revisado. Máximo 150 palabras. Las 3 secciones deben ser breves: 1) ¿Qué pasó? (1-2 oraciones) 2) Hipótesis UX (1-2 oraciones) 3) Recomendación (1-2 oraciones)"
}`;

function buildPrompt(row, comment, responsable) {
  const get = (key) => (COL[key] >= 0 && row[COL[key]]) ? row[COL[key]] : '';

  return `SESIÓN A RE-ANALIZAR:

METADATA:
- Fecha: ${get('FECHA')}
- Producto: ${get('PRODUCTO')}
- Plataforma: ${get('PLATAFORMA')} (${get('SO')})
- Etapa: ${get('ETAPA')}
- Páginas: ${get('PAGES')}
- Tipo de fricción: ${get('TIPO_FRICCION')}
- Origen: ${get('ORIGEN')}
- Campaña: ${get('CAMPANA')}
- Tiempo real: ${get('TIEMPO_REAL')}
- Recording URL: ${get('RECORDING_URL')}

ANÁLISIS PREVIO (generado por IA):
${get('DETALLES') || 'No disponible'}

COMENTARIO DEL REVISOR HUMANO (${responsable || 'Anónimo'}):
"${comment}"

Genera el JSON con el análisis revisado CONCISO (máximo 150 palabras) incorporando el feedback humano. Devuelve solo el JSON.`;
}

function extractJson(text) {
  if (!text) return null;
  const codeBlock = text.match(/```json\s*([\s\S]*?)\s*```/);
  if (codeBlock) { try { return JSON.parse(codeBlock[1].trim()); } catch { /* */ } }
  const generic = text.match(/```\s*([\s\S]*?)\s*```/);
  if (generic) { try { return JSON.parse(generic[1].trim()); } catch { /* */ } }
  try { return JSON.parse(text.trim()); } catch { return null; }
}

// ─── Main ────────────────────────────────────────────────────────
async function main() {
  console.log('='.repeat(60));
  console.log('Paso de Retroalimentación Humana (Human-in-the-Loop)');
  console.log('='.repeat(60));
  console.log(`Pestaña origen: ${SOURCE_TAB}`);
  console.log(`Pestaña destino: ${REVIEWS_TAB}`);
  console.log(`Modelo: ${GEMINI_MODEL}`);

  // ── 1. Leer todas las filas de "Tabla gral" ──────────────────
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${SOURCE_TAB}'!A1:Z10000`
  });

  const allRows = response.data.values || [];
  if (allRows.length <= 1) {
    console.log('No hay datos en la hoja.');
    process.exit(0);
  }

  const headerRow = allRows[0];
  console.log(`\nFilas totales (con header): ${allRows.length}`);
  console.log(`Columnas en header: ${headerRow.length}`);

  // Detectar columnas dinámicamente
  detectColumns(headerRow);

  if (COL.COMENTARIOS === -1) {
    console.error('Error: No se encontró la columna "Comentarios" en el header.');
    process.exit(1);
  }

  // ── 2. Identificar filas con comentario pero sin "✅ Revisado" ─
  const pendingRows = [];

  for (let i = 1; i < allRows.length; i++) {
    const row = allRows[i];
    const comment = COL.COMENTARIOS >= 0 ? (row[COL.COMENTARIOS] || '').trim() : '';
    const estado  = COL.ESTADO >= 0 ? (row[COL.ESTADO] || '').trim() : '';

    if (comment.length > 0 && !estado.includes('✅') && !estado.toLowerCase().includes('revisado')) {
      const responsable = COL.RESPONSABLE >= 0 ? (row[COL.RESPONSABLE] || '').trim() : '';
      const recordingUrl = COL.RECORDING_URL >= 0 ? (row[COL.RECORDING_URL] || '').trim() : '';

      pendingRows.push({
        rowIndex: i,
        sheetRow: i + 1,
        row,
        comment,
        responsable,
        recordingUrl,
      });
    }
  }

  console.log(`\nComentarios pendientes de revisión: ${pendingRows.length}`);

  if (pendingRows.length === 0) {
    console.log('\n✅ No hay comentarios nuevos por procesar.');
    console.log('   Escribe un comentario en la columna N ("Comentarios") de "Tabla gral"');
    console.log('   y vuelve a ejecutar este script.');
    process.exit(0);
  }

  for (const p of pendingRows) {
    const producto = COL.PRODUCTO >= 0 ? (p.row[COL.PRODUCTO] || '?') : '?';
    console.log(`  - Fila ${p.sheetRow}: ${producto} | "${p.comment.substring(0, 50)}..."`);
  }

  // ── 3. Re-analizar cada sesión con Gemini ────────────────────
  console.log(`\nRe-analizando con feedback humano...\n`);

  const reviewResults = [];

  for (let i = 0; i < pendingRows.length; i++) {
    const p = pendingRows[i];
    const producto = COL.PRODUCTO >= 0 ? (p.row[COL.PRODUCTO] || '?') : '?';
    process.stdout.write(`[${i + 1}/${pendingRows.length}] Fila ${p.sheetRow} (${producto})... `);

    // Esperar entre llamadas
    if (i > 0) await new Promise(r => setTimeout(r, 2000));

    try {
      const userPrompt = buildPrompt(p.row, p.comment, p.responsable);
      const result = await genAI.models.generateContent({
        model: GEMINI_MODEL,
        contents: [{ role: 'user', parts: [{ text: SYSTEM_PROMPT + '\n\n' + userPrompt }] }]
      });

      const text = result?.text || '';
      const parsed = extractJson(text);

      if (parsed && parsed.analisisRevisado) {
        const get = (key) => (COL[key] >= 0 && p.row[COL[key]]) ? p.row[COL[key]] : '';
        reviewResults.push({
          filaOrigen:       p.sheetRow,
          fecha:            get('FECHA'),
          producto:         get('PRODUCTO'),
          plataforma:       get('PLATAFORMA'),
          recordingUrl:     p.recordingUrl,
          comentarioHumano: p.comment,
          analisisRevisado: parsed.analisisRevisado,
          responsable:      p.responsable,
          fechaRevision:    new Date().toISOString().split('T')[0],
          success:          true
        });
        console.log('OK ✅');
      } else {
        console.log('ERROR (JSON no válido)');
        const get2 = (key) => (COL[key] >= 0 && p.row[COL[key]]) ? p.row[COL[key]] : '';
        reviewResults.push({
          filaOrigen: p.sheetRow, fecha: get2('FECHA'), producto: get2('PRODUCTO'),
          plataforma: get2('PLATAFORMA'), recordingUrl: p.recordingUrl,
          comentarioHumano: p.comment,
          analisisRevisado: `[Error] No se pudo generar el análisis revisado. Respuesta cruda: ${text.substring(0, 200)}`,
          responsable: p.responsable, fechaRevision: new Date().toISOString().split('T')[0], success: false
        });
      }
    } catch (err) {
      console.log(`ERROR: ${(err.message || '').substring(0, 60)}`);
      const get3 = (key) => (COL[key] >= 0 && p.row[COL[key]]) ? p.row[COL[key]] : '';
      reviewResults.push({
        filaOrigen: p.sheetRow, fecha: get3('FECHA'), producto: get3('PRODUCTO'),
        plataforma: get3('PLATAFORMA'), recordingUrl: p.recordingUrl,
        comentarioHumano: p.comment,
        analisisRevisado: `[Error] ${err.message}`,
        responsable: p.responsable, fechaRevision: new Date().toISOString().split('T')[0], success: false
      });
    }
  }

  // ── 4. Escribir en pestaña "Revisiones" ──────────────────────
  console.log(`\nEscribiendo ${reviewResults.length} revisiones en pestaña "${REVIEWS_TAB}"...`);

  // Verificar/crear la pestaña
  const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
  const tabExists = spreadsheet.data.sheets?.some(s => s.properties?.title === REVIEWS_TAB);

  if (!tabExists) {
    console.log(`  Creando pestaña "${REVIEWS_TAB}"...`);
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [{ addSheet: { properties: { title: REVIEWS_TAB } } }]
      }
    });

    // Escribir encabezados
    const reviewHeaders = [
      'Fila Origen', 'Fecha', 'Producto', 'Plataforma',
      'RecordingUrl', 'Comentario Humano', 'Análisis Revisado',
      'Revisado por', 'Fecha de Revisión'
    ];
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${REVIEWS_TAB}'!A1:I1`,
      valueInputOption: 'RAW',
      requestBody: { values: [reviewHeaders] }
    });

    // Formatear encabezados
    const updatedSpreadsheet = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
    const sheetId = updatedSpreadsheet.data.sheets?.find(s => s.properties?.title === REVIEWS_TAB)?.properties?.sheetId;
    if (sheetId !== undefined) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [{
            repeatCell: {
              range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 9 },
              cell: {
                userEnteredFormat: {
                  textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
                  backgroundColor: { red: 0.38, green: 0.58, blue: 0.58 }
                }
              },
              fields: 'userEnteredFormat(textFormat,backgroundColor)'
            }
          }]
        }
      });
    }
    console.log(`  Pestaña "${REVIEWS_TAB}" creada con encabezados.`);
  }

  // Encontrar última fila con datos en "Revisiones"
  const existingReviews = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${REVIEWS_TAB}'!A1:A10000`
  });
  const lastReviewRow = (existingReviews.data.values || []).length;
  const startRow = lastReviewRow + 1;

  // Escribir resultados
  const reviewRows = reviewResults.map(r => [
    r.filaOrigen,
    r.fecha,
    r.producto,
    r.plataforma,
    r.recordingUrl,
    r.comentarioHumano,
    r.analisisRevisado,
    r.responsable,
    r.fechaRevision
  ]);

  const endRow = startRow + reviewRows.length - 1;
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${REVIEWS_TAB}'!A${startRow}:I${endRow}`,
    valueInputOption: 'RAW',
    requestBody: { values: reviewRows }
  });

  console.log(`  ✅ ${reviewRows.length} filas escritas en "${REVIEWS_TAB}" (filas ${startRow}-${endRow})`);

  // ── 5. Marcar como "✅ Revisado" en "Tabla gral" ───
  const estadoCol = String.fromCharCode(65 + COL.ESTADO);
  console.log(`\nMarcando como "✅ Revisado" en "${SOURCE_TAB}" columna ${estadoCol}...`);

  for (const p of pendingRows) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${SOURCE_TAB}'!${estadoCol}${p.sheetRow}`,
      valueInputOption: 'RAW',
      requestBody: { values: [['✅ Revisado']] }
    });
  }

  console.log(`  ✅ ${pendingRows.length} filas marcadas como revisadas.`);

  // ── Resumen ──────────────────────────────────────────────────
  const successCount = reviewResults.filter(r => r.success).length;
  const failCount = reviewResults.filter(r => !r.success).length;

  console.log(`\n${'='.repeat(60)}`);
  console.log('Resumen de Retroalimentación Humana');
  console.log('='.repeat(60));
  console.log(`Comentarios procesados: ${reviewResults.length}`);
  console.log(`Exitosos: ${successCount}`);
  console.log(`Fallidos: ${failCount}`);
  console.log(`Escritos en: "${REVIEWS_TAB}"`);
  console.log(`URL: https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit`);
  console.log('='.repeat(60));
}

main().catch(err => {
  console.error('\n[FATAL] Error:', err.message);
  process.exit(1);
});
