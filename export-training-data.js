/**
 * export-training-data.js
 *
 * Exporta datos de entrenamiento para fine-tuning de Gemini desde el Google Sheet.
 *
 * Fuentes de datos:
 *   1. Pestaña "Revisiones": pares de (metadata original → análisis revisado con feedback humano)
 *   2. Pestaña "Tabla gral": filas SIN comentario se asumen como "aprobadas" (ejemplos positivos)
 *
 * Genera:
 *   - training_data.jsonl   (80% del dataset)
 *   - validation_data.jsonl (20% del dataset)
 *   - training_stats.json   (estadísticas del dataset)
 *
 * Uso:
 *   node export-training-data.js
 *   node export-training-data.js --include-approved   (incluye filas aprobadas sin comentario)
 *   node export-training-data.js --min-length=50       (longitud mínima de detalles)
 */

import dotenv from 'dotenv';
import { readFileSync, writeFileSync } from 'fs';
import { google } from 'googleapis';

dotenv.config();

// ─── Configuración ───────────────────────────────────────────────
const SPREADSHEET_ID       = process.env.GOOGLE_SHEETS_ID;
const SOURCE_TAB           = process.env.GOOGLE_SHEETS_TAB || 'Tabla gral';
const REVIEWS_TAB          = 'Revisiones';
const SERVICE_ACCOUNT_PATH = process.env.GOOGLE_SERVICE_ACCOUNT_FILE || './service-account.json';

const args = process.argv.slice(2);
const includeApproved = args.includes('--include-approved');
const minLengthArg = args.find(a => a.startsWith('--min-length='));
const MIN_DETAIL_LENGTH = minLengthArg ? parseInt(minLengthArg.split('=')[1], 10) : 50;
const VALIDATION_SPLIT = 0.2; // 20% para validación

// ─── System Prompt (idéntico al de analyze-consolidated.js) ──────
const SYSTEM_PROMPT = `Eres un analista de experiencia de usuario (UX) senior y optimización de tasa de conversión (CRO) experto.
Tu tarea es consolidar la metadata técnica de la sesión de Mouseflow con los hallazgos visuales previos (si los hay) para generar un análisis UX final extremadamente preciso, profesional y útil para el equipo de TI y desarrollo.

ENFOQUE PRINCIPAL — POST-REGISTRO (MUY IMPORTANTE):
- Da por sentado el registro. NO describas el proceso de registro en sí.
- Enfócate EXCLUSIVAMENTE en qué pasó DESPUÉS del registro: qué hizo el usuario, qué intentó hacer, en qué punto abandonó la sesión o la compra, y POR QUÉ se fue.
- Actúa como un experto de UX que vio la grabación con sus propios ojos. Describe con precisión los motivos reales del abandono o la frustración del usuario.
- Tu análisis debe responder dos preguntas clave:
  1. ¿Qué hizo el usuario después de registrarse y por qué abandonó?
  2. ¿Qué podemos mejorar en la landing o la app para que los usuarios no abandonen y completen el ciclo de compra?

CRUCE METADATA + CAPTURAS (CRÍTICO):
- La METADATA de Mouseflow (URLs visitadas, producto, dispositivo, eventos de fricción) es tu BASE SÓLIDA de contexto. Úsala como fuente de verdad para saber en qué vertical/producto está el usuario.
- Las CAPTURAS DE PANTALLA (análisis visual) son tu complemento para entender visualmente qué vio el usuario.
- NUNCA te contradigas: si la metadata dice que el usuario visitó "/vertical/autos", NO digas que estaba en "Seguro Médico". La metadata manda.
- Si NO hay capturas de pantalla disponibles para la sesión, menciónalo explícitamente en tu análisis.

REGLAS DE NEGOCIO:
1. **Regresos al Inicio**: Si el usuario regresa a la pantalla de inicio (por ejemplo: "/", "/clupp", o URLs marcadas como "home", "inicio" o "landing principal"), NO debes considerarlo bajo ninguna circunstancia como un "Retroceso" problemático ni como una "mala experiencia de usuario". Volver al inicio es una navegación natural esperada.
2. **Fricción Real**: Clasifica como fricción únicamente cuando haya patrones reales de frustración.
3. **No inventar datos**: Nunca inventes información que no esté respaldada por la metadata o las capturas.
4. **Redacción en Español**: Toda la respuesta debe estar en español profesional, técnico y accionable.

FORMATO DE RETORNO:
Debes responder ÚNICAMENTE con un objeto JSON válido que contenga esta estructura:
{
  "tipoFriccion": "", 
  "confidence": "", 
  "detalles": ""
}

REGLAS DE LOS CAMPOS:
- **tipoFriccion**: "Dead click", "Reintento", "Retroceso", "Abandono", "Scroll excesivo", "Error visual", "Formulario confuso", o "No concluyente".
- **confidence**: "alta", "media" o "baja".
- **detalles**: Explicación estructurada con 3 secciones: 1) ¿Qué pasó post-registro? 2) Hipótesis UX 3) Recomendación accionable.`;

// ─── Auth ────────────────────────────────────────────────────────
const credentials = JSON.parse(readFileSync(SERVICE_ACCOUNT_PATH, 'utf8'));
const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly']
});
const sheets = google.sheets({ version: 'v4', auth });

// ─── Columnas de Tabla gral ──────────────────────────────────────
const GRAL_COLS = {
  FECHA: 0, PRODUCTO: 1, PLATAFORMA: 2, SO: 3, ETAPA: 4,
  PAGES: 5, TIPO_FRICCION: 6, ORIGEN: 7, CAMPANA: 8,
  TIEMPO_REAL: 9, DETALLES: 10, RECORDING_URL: 11,
  COMENTARIOS: 13, ESTADO: 15
};

// ─── Columnas de Revisiones ──────────────────────────────────────
const REV_COLS = {
  FILA_ORIGEN: 0, FECHA: 1, PRODUCTO: 2, PLATAFORMA: 3,
  RECORDING_URL: 4, COMENTARIO: 5, ANALISIS_REVISADO: 6,
  REVISADO_POR: 7, FECHA_REVISION: 8
};

// ─── Construir prompt de usuario (igual que analyze-consolidated.js) ─
function buildUserPrompt(metadata) {
  return `Analiza y consolida la siguiente sesión de usuario:

METADATA DE MOUSEFLOW:
- Producto: ${metadata.producto}
- Plataforma: ${metadata.plataforma} (${metadata.so})
- Etapa: ${metadata.etapa}
- Número de páginas visitadas: ${metadata.pages}
- Tipo de fricción inicial: ${metadata.tipoFriccion}
- Origen de tráfico: ${metadata.origen}
- Campaña: ${metadata.campana}
- Tiempo de interacción: ${metadata.tiempoReal}

Por favor, genera el JSON unificado refinado aplicando las reglas de negocio. Devuelve solo el JSON.`;
}

// ─── Construir ejemplo JSONL ─────────────────────────────────────
function buildTrainingExample(userPrompt, modelResponse) {
  return JSON.stringify({
    systemInstruction: {
      parts: [{ text: SYSTEM_PROMPT }]
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }]
      },
      {
        role: 'model',
        parts: [{ text: modelResponse }]
      }
    ]
  });
}

// ─── Filtros de calidad ──────────────────────────────────────────
function isValidExample(text) {
  if (!text || text.trim().length < MIN_DETAIL_LENGTH) return false;
  if (text.includes('[Error]') || text.includes('[TEST]')) return false;
  if (text.toLowerCase().includes('error al generar')) return false;
  return true;
}

// ─── Intentar parsear el "Análisis Revisado" como JSON o texto ───
function buildModelResponse(analisisRevisado, tipoFriccion) {
  // Si el análisis revisado ya tiene estructura JSON, intentar parsearlo
  try {
    const parsed = JSON.parse(analisisRevisado);
    if (parsed.tipoFriccion && parsed.detalles) {
      return JSON.stringify(parsed);
    }
  } catch { /* no es JSON, es texto libre */ }

  // Convertir texto libre a formato JSON esperado
  return JSON.stringify({
    tipoFriccion: tipoFriccion || 'No concluyente',
    confidence: 'alta',
    detalles: analisisRevisado
  });
}

// ─── Main ────────────────────────────────────────────────────────
async function main() {
  console.log('='.repeat(60));
  console.log('Exportación de Dataset de Entrenamiento para Fine-Tuning');
  console.log('='.repeat(60));
  console.log(`Incluir aprobadas sin comentario: ${includeApproved ? 'SÍ' : 'NO'}`);
  console.log(`Longitud mínima de detalles: ${MIN_DETAIL_LENGTH} caracteres`);
  console.log(`Split validación: ${(VALIDATION_SPLIT * 100).toFixed(0)}%`);
  console.log('');

  const examples = [];
  const stats = {
    revisiones: { total: 0, valid: 0, filtered: 0 },
    aprobadas: { total: 0, valid: 0, filtered: 0 },
    byProducto: {},
    byTipoFriccion: {}
  };

  // ── 1. Leer "Revisiones" ─────────────────────────────────────
  console.log('Leyendo pestaña "Revisiones"...');
  const revRes = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${REVIEWS_TAB}'!A1:I10000`
  });
  const revRows = revRes.data.values || [];

  // ── 2. Leer "Tabla gral" para cruzar metadata ────────────────
  console.log('Leyendo pestaña "Tabla gral"...');
  const gralRes = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${SOURCE_TAB}'!A1:P10000`
  });
  const gralRows = gralRes.data.values || [];

  // Construir mapa de filas de Tabla gral por número de fila
  const gralMap = new Map();
  for (let i = 1; i < gralRows.length; i++) {
    gralMap.set(i + 1, gralRows[i]); // key = número de fila (1-indexed en sheet)
  }

  // ── 3. Procesar "Revisiones" ──────────────────────────────────
  console.log(`\nProcesando ${revRows.length - 1} entradas de "Revisiones"...`);

  for (let i = 1; i < revRows.length; i++) {
    const rev = revRows[i];
    if (!rev || !rev[REV_COLS.ANALISIS_REVISADO]) continue;
    stats.revisiones.total++;

    const analisisRevisado = (rev[REV_COLS.ANALISIS_REVISADO] || '').trim();
    const comentario = (rev[REV_COLS.COMENTARIO] || '').trim();

    // Validar calidad
    if (!isValidExample(analisisRevisado)) {
      stats.revisiones.filtered++;
      continue;
    }

    // Buscar metadata original en Tabla gral
    const filaOrigen = parseInt(rev[REV_COLS.FILA_ORIGEN], 10);
    const gralRow = gralMap.get(filaOrigen);

    let metadata;
    if (gralRow) {
      metadata = {
        producto: gralRow[GRAL_COLS.PRODUCTO] || rev[REV_COLS.PRODUCTO] || '',
        plataforma: gralRow[GRAL_COLS.PLATAFORMA] || rev[REV_COLS.PLATAFORMA] || '',
        so: gralRow[GRAL_COLS.SO] || '',
        etapa: gralRow[GRAL_COLS.ETAPA] || '',
        pages: gralRow[GRAL_COLS.PAGES] || '',
        tipoFriccion: gralRow[GRAL_COLS.TIPO_FRICCION] || '',
        origen: gralRow[GRAL_COLS.ORIGEN] || '',
        campana: gralRow[GRAL_COLS.CAMPANA] || '',
        tiempoReal: gralRow[GRAL_COLS.TIEMPO_REAL] || '',
      };
    } else {
      // Fallback: usar datos disponibles directamente de Revisiones
      metadata = {
        producto: rev[REV_COLS.PRODUCTO] || '',
        plataforma: rev[REV_COLS.PLATAFORMA] || '',
        so: '', etapa: '', pages: '',
        tipoFriccion: '', origen: '', campana: '', tiempoReal: '',
      };
    }

    const userPrompt = buildUserPrompt(metadata);
    const modelResponse = buildModelResponse(analisisRevisado, metadata.tipoFriccion);
    examples.push({
      source: 'revision',
      jsonl: buildTrainingExample(userPrompt, modelResponse),
      producto: metadata.producto,
      tipoFriccion: metadata.tipoFriccion
    });

    stats.revisiones.valid++;
    stats.byProducto[metadata.producto] = (stats.byProducto[metadata.producto] || 0) + 1;
    stats.byTipoFriccion[metadata.tipoFriccion || 'N/A'] = (stats.byTipoFriccion[metadata.tipoFriccion || 'N/A'] || 0) + 1;
  }

  // ── 4. Procesar filas "aprobadas" de Tabla gral (opcional) ────
  if (includeApproved) {
    console.log(`\nProcesando filas aprobadas de "Tabla gral"...`);

    for (let i = 1; i < gralRows.length; i++) {
      const row = gralRows[i];
      if (!row || !row[GRAL_COLS.FECHA] || row[GRAL_COLS.FECHA].trim() === '') continue;

      const detalles = (row[GRAL_COLS.DETALLES] || '').trim();
      const comentario = (row[GRAL_COLS.COMENTARIOS] || '').trim();

      // Solo incluir filas SIN comentario (se asumen aprobadas tal cual)
      if (comentario.length > 0) continue;
      stats.aprobadas.total++;

      if (!isValidExample(detalles)) {
        stats.aprobadas.filtered++;
        continue;
      }

      const metadata = {
        producto: row[GRAL_COLS.PRODUCTO] || '',
        plataforma: row[GRAL_COLS.PLATAFORMA] || '',
        so: row[GRAL_COLS.SO] || '',
        etapa: row[GRAL_COLS.ETAPA] || '',
        pages: row[GRAL_COLS.PAGES] || '',
        tipoFriccion: row[GRAL_COLS.TIPO_FRICCION] || '',
        origen: row[GRAL_COLS.ORIGEN] || '',
        campana: row[GRAL_COLS.CAMPANA] || '',
        tiempoReal: row[GRAL_COLS.TIEMPO_REAL] || '',
      };

      const userPrompt = buildUserPrompt(metadata);
      const modelResponse = buildModelResponse(detalles, metadata.tipoFriccion);
      examples.push({
        source: 'approved',
        jsonl: buildTrainingExample(userPrompt, modelResponse),
        producto: metadata.producto,
        tipoFriccion: metadata.tipoFriccion
      });

      stats.aprobadas.valid++;
      stats.byProducto[metadata.producto] = (stats.byProducto[metadata.producto] || 0) + 1;
      stats.byTipoFriccion[metadata.tipoFriccion || 'N/A'] = (stats.byTipoFriccion[metadata.tipoFriccion || 'N/A'] || 0) + 1;
    }
  }

  // ── 5. Shuffle y split ────────────────────────────────────────
  console.log(`\nTotal de ejemplos válidos: ${examples.length}`);

  if (examples.length < 10) {
    console.error('\n[ERROR] Se necesitan al menos 10 ejemplos para generar un dataset.');
    console.error('Ejecuta el paso 4 (process-comments.js) para generar más revisiones.');
    process.exit(1);
  }

  // Shuffle determinista (Fisher-Yates)
  const shuffled = [...examples];
  for (let i = shuffled.length - 1; i > 0; i--) {
    // Seed basado en contenido para reproducibilidad
    const j = Math.floor((i * 17 + 7) % (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const valCount = Math.max(Math.floor(shuffled.length * VALIDATION_SPLIT), 2);
  const trainExamples = shuffled.slice(0, shuffled.length - valCount);
  const valExamples = shuffled.slice(shuffled.length - valCount);

  // ── 6. Escribir archivos JSONL ────────────────────────────────
  const trainFile = 'training_data.jsonl';
  const valFile = 'validation_data.jsonl';
  const statsFile = 'training_stats.json';

  writeFileSync(trainFile, trainExamples.map(e => e.jsonl).join('\n') + '\n');
  writeFileSync(valFile, valExamples.map(e => e.jsonl).join('\n') + '\n');

  const finalStats = {
    generatedAt: new Date().toISOString(),
    totalExamples: examples.length,
    trainingExamples: trainExamples.length,
    validationExamples: valExamples.length,
    sources: {
      revisiones: stats.revisiones,
      aprobadas: stats.aprobadas
    },
    byProducto: stats.byProducto,
    byTipoFriccion: stats.byTipoFriccion,
    files: { training: trainFile, validation: valFile }
  };
  writeFileSync(statsFile, JSON.stringify(finalStats, null, 2));

  // ── 7. Resumen ────────────────────────────────────────────────
  console.log('\n' + '='.repeat(60));
  console.log('Resumen de Exportación');
  console.log('='.repeat(60));
  console.log(`Ejemplos totales: ${examples.length}`);
  console.log(`  → De "Revisiones": ${stats.revisiones.valid} (${stats.revisiones.filtered} filtradas)`);
  if (includeApproved) {
    console.log(`  → De "Aprobadas": ${stats.aprobadas.valid} (${stats.aprobadas.filtered} filtradas)`);
  }
  console.log(`\nSplit:`);
  console.log(`  → Entrenamiento: ${trainExamples.length} ejemplos → ${trainFile}`);
  console.log(`  → Validación:    ${valExamples.length} ejemplos → ${valFile}`);

  console.log(`\nDistribución por Producto:`);
  for (const [producto, count] of Object.entries(stats.byProducto).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${producto || 'N/A'}: ${count}`);
  }

  console.log(`\nDistribución por Tipo de Fricción:`);
  for (const [tipo, count] of Object.entries(stats.byTipoFriccion).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${tipo || 'N/A'}: ${count}`);
  }

  console.log(`\nEstadísticas: ${statsFile}`);
  console.log('='.repeat(60));

  // ── 8. Instrucciones de siguiente paso ────────────────────────
  console.log(`
╔══════════════════════════════════════════════════════════╗
║                  SIGUIENTES PASOS                        ║
╠══════════════════════════════════════════════════════════╣
║                                                          ║
║  1. Revisa los archivos generados:                       ║
║     - ${trainFile.padEnd(40)}       ║
║     - ${valFile.padEnd(40)}       ║
║                                                          ║
║  2. Sube los archivos a GCS:                             ║
║     gcloud storage cp ${trainFile} gs://TU-BUCKET/       ║
║     gcloud storage cp ${valFile} gs://TU-BUCKET/         ║
║                                                          ║
║  3. Lanza el job de fine-tuning:                         ║
║     node launch-finetuning.js                            ║
║                                                          ║
╚══════════════════════════════════════════════════════════╝
`);
}

main().catch(err => {
  console.error('\n[FATAL] Error:', err.message);
  process.exit(1);
});
