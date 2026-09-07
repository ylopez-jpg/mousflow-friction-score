/**
 * reprocess-failed-sessions.js
 *
 * Re-analiza con Gemini solo las sesiones que fallaron en el consolidado previo
 * y actualiza report_rows_enriched.json in-place (sin tocar Google Sheets).
 *
 * Uso:
 *   node reprocess-failed-sessions.js
 */

import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const REPORT_FILE       = 'report_rows.json';
const VISUAL_FILE       = 'gemini_visual_results.json';
const ENRICHED_FILE     = 'report_rows_enriched.json';

// Sesiones que fallaron en la corrida anterior
const FAILED_SESSION_IDS = [
  '8821f9e1ffce4aabbd42b3a9299cbc59', // Moto - rate limit 429
  '396eb2936f78d708020f3722116e93fc'  // Phone sin timestamps - parse error
];

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY) {
  console.error('Error: GEMINI_API_KEY no está configurada en .env');
  process.exit(1);
}

if (!existsSync(REPORT_FILE) || !existsSync(ENRICHED_FILE)) {
  console.error('Error: faltan report_rows.json o report_rows_enriched.json');
  process.exit(1);
}

const reportBase  = JSON.parse(readFileSync(REPORT_FILE, 'utf8'));
const enrichedOld = JSON.parse(readFileSync(ENRICHED_FILE, 'utf8'));
const visualFile  = existsSync(VISUAL_FILE) ? JSON.parse(readFileSync(VISUAL_FILE, 'utf8')) : { results: [] };

const visualMap = new Map();
for (const item of visualFile.results || []) {
  if (item.sessionId) visualMap.set(item.sessionId, item.geminiOutput);
}

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
const genAI = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

const SYSTEM_PROMPT = `Eres un analista de experiencia de usuario (UX) senior y optimización de tasa de conversión (CRO) experto.
Tu tarea es consolidar la metadata técnica de la sesión de Mouseflow con los hallazgos visuales previos (si los hay) para generar un análisis UX final extremadamente preciso, profesional y útil para el equipo de desarrollo.

REGLAS DE NEGOCIO E INSTRUCCIONES DE CONTEXTO (MUY IMPORTANTE):
1. **Regresos al Inicio**: Si el usuario regresa a la pantalla de inicio (por ejemplo: "/", "/clupp", o URLs marcadas como "home", "inicio" o "landing principal"), NO debes considerarlo bajo ninguna circunstancia como un "Retroceso" problemático ni como una "mala experiencia de usuario". Volver al inicio es una navegación natural esperada para reorientarse o buscar más productos.
2. **Fricción Real**: Clasifica como fricción únicamente cuando haya patrones reales de frustración, como dead clicks repetitivos (hacer clic en elementos no clickeables), rage clicks (clics de enojo en un mismo sitio), alternancia excesiva y confusa en formularios de registro, abandono en campos críticos, o errores visuales/bugs confirmados en las capturas de pantalla.
3. **Redacción en Español**: Toda la respuesta y los campos descriptivos deben estar redactados en un español impecable, profesional, claro y accionable.

FORMATO DE RETORNO:
Debes responder ÚNICAMENTE con un objeto JSON válido que contenga esta estructura:
{
  "tipoFriccion": "",
  "confidence": "",
  "detalles": ""
}

REGLAS DE LOS CAMPOS:
- **tipoFriccion**: Elige una de estas categorías: "Dead click", "Reintento", "Retroceso", "Abandono", "Scroll excesivo", "Error visual", "Formulario confuso", o "No concluyente" (si no hay fricción). Recuerda omitir "Retroceso" si solo volvió al inicio.
- **confidence**: "alta", "media" o "baja".
- **detalles**: Debe ser una explicación estructurada de máximo 120 palabras que contenga exactamente estas 3 secciones separadas por saltos de línea:
  1. ¿Qué pasó? (Qué hizo el usuario en la sesión y qué se observó visualmente)
  2. Hipótesis (Por qué ocurrió la fricción o la confusión real del usuario)
  3. Recomendación (Qué cambios de diseño, copy o desarrollo técnico deben implementarse para solucionarlo)
`;

function buildUserPrompt(row, visualInsight) {
  const visualText = visualInsight
    ? `\n- Análisis visual previo de captura de pantalla: ${visualInsight.visualSummary || visualInsight.detalles || 'No disponible'}`
    : '\n- Análisis visual previo: No se dispone de capturas de pantalla para esta sesión.';

  return `Analiza y consolida la siguiente sesión de usuario:

METADATA DE MOUSEFLOW:
- SessionId: ${row.SessionId}
- Producto: ${row.Producto}
- Plataforma: ${row.Plataforma} (${row.SO})
- Etapa: ${row.Etapa}
- Número de páginas visitadas: ${row['# pages']}
- Tipo de fricción inicial: ${row['Tipo de fricción']}
- Origen de tráfico: ${row.Origen}
- Campaña: ${row.Campaña}
- Tiempo de interacción: ${row['Tiempo real']} segundos
- Friction Score de Mouseflow: ${row.FrictionScore}
- Detalles iniciales del flujo:
${row.Detalles}
${visualText}

Por favor, genera el JSON unificado refinado aplicando las reglas de negocio (especialmente la de no penalizar el regreso al inicio). Devuelve solo el JSON.`;
}

function extractJson(text) {
  if (!text) return null;
  const codeBlockMatch = text.match(/```json\s*([\s\S]*?)\s*```/);
  if (codeBlockMatch) {
    try { return JSON.parse(codeBlockMatch[1].trim()); } catch { /* ignore */ }
  }
  const genericBlockMatch = text.match(/```\s*([\s\S]*?)\s*```/);
  if (genericBlockMatch) {
    try { return JSON.parse(genericBlockMatch[1].trim()); } catch { /* ignore */ }
  }
  try { return JSON.parse(text.trim()); } catch { return null; }
}

async function analyzeWithRetry(row, visualInsight, maxRetries = 5) {
  const delay = (ms) => new Promise(r => setTimeout(r, ms));
  const userPrompt = buildUserPrompt(row, visualInsight);

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await genAI.models.generateContent({
        model: GEMINI_MODEL,
        contents: [{ role: 'user', parts: [{ text: SYSTEM_PROMPT + '\n\n' + userPrompt }] }]
      });

      const text = response?.text || '';
      const parsed = extractJson(text);

      if (!parsed) {
        if (attempt < maxRetries) {
          const wait = 2000 * attempt;
          process.stdout.write(`[parse-fail, retry ${attempt}/${maxRetries} en ${wait}ms] `);
          await delay(wait);
          continue;
        }
        return { success: false, error: 'La respuesta no pudo ser parseada como JSON', rawText: text };
      }

      return { success: true, geminiOutput: parsed };
    } catch (err) {
      const msg = err?.message || String(err);
      const isRetryable = msg.includes('503') || msg.includes('429') || msg.includes('quota') || msg.includes('demand');

      if (isRetryable && attempt < maxRetries) {
        const wait = Math.min(3000 * Math.pow(2, attempt - 1), 30000);
        process.stdout.write(`[429, retry ${attempt}/${maxRetries} en ${wait}ms] `);
        await delay(wait);
        continue;
      }
      return { success: false, error: msg };
    }
  }
  return { success: false, error: 'Máximo número de reintentos alcanzado' };
}

const BOLD='\x1b[1m', CYAN='\x1b[36m', GREEN='\x1b[32m', YELLOW='\x1b[33m', RED='\x1b[31m', RESET='\x1b[0m';

async function main() {
  console.log(`\n${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`${BOLD}  RE-PROCESAMIENTO SELECTIVO: ${FAILED_SESSION_IDS.length} SESIONES${RESET}`);
  console.log(`${BOLD}${'═'.repeat(60)}${RESET}\n`);

  // Filtrar filas base que coincidan con los IDs fallidos
  const baseRows = reportBase.rows || [];
  const targets = baseRows.filter(r => FAILED_SESSION_IDS.includes(r.SessionId));

  if (targets.length === 0) {
    console.error(`${RED}No se encontraron las sesiones objetivo en report_rows.json${RESET}`);
    process.exit(1);
  }

  console.log(`${CYAN}Modelo:${RESET} ${GEMINI_MODEL}`);
  console.log(`${CYAN}Sesiones a re-procesar:${RESET}`);
  for (const t of targets) {
    console.log(`  • ${t.SessionId} (${t.Producto} - ${t.Plataforma})`);
  }
  console.log('');

  const updates = new Map();
  let okCount = 0, failCount = 0;

  for (let i = 0; i < targets.length; i++) {
    const row = targets[i];
    const sid = row.SessionId;
    const visualInsight = visualMap.get(sid);

    process.stdout.write(`[${i + 1}/${targets.length}] ${sid}... `);

    const result = await analyzeWithRetry(row, visualInsight);

    if (result.success) {
      okCount++;
      const out = result.geminiOutput;
      updates.set(sid, {
        ...row,
        'Tipo de fricción': out.tipoFriccion || row['Tipo de fricción'],
        Confidence: out.confidence || row.Confidence,
        Detalles: out.detalles || row.Detalles,
        VisualSummary: visualInsight ? (visualInsight.visualSummary || row.VisualSummary) : row.VisualSummary
      });
      console.log(`${GREEN}OK${RESET} (${out.tipoFriccion} / ${out.confidence})`);
    } else {
      failCount++;
      // Conservar fallback estático
      const visualAnalysis = visualInsight ? (visualInsight.visualSummary || visualInsight.detalles || '') : '';
      let combinedDetalles = row.Detalles || '';
      if (visualAnalysis && visualAnalysis.trim().length > 0) {
        combinedDetalles = `${row.Detalles}\n\n[Análisis Visual Gemini (Fallback)]: ${visualAnalysis}`;
      }
      updates.set(sid, {
        ...row,
        Detalles: combinedDetalles,
        VisualSummary: visualInsight ? (visualInsight.visualSummary || row.VisualSummary) : row.VisualSummary
      });
      console.log(`${RED}ERROR${RESET} (fallback): ${result.error.substring(0, 60)}`);
    }

    // Delay entre llamadas
    if (i < targets.length - 1) {
      await new Promise(r => setTimeout(r, 1500));
    }
  }

  // Aplicar updates al archivo enriched (preservando el resto intacto)
  const updatedRows = (enrichedOld.rows || []).map(r => updates.get(r.SessionId) || r);
  const newStats = {
    ...enrichedOld,
    generatedAt: new Date().toISOString(),
    reprocessed: {
      attemptedAt: new Date().toISOString(),
      targetSessions: FAILED_SESSION_IDS,
      reprocessedOk: okCount,
      reprocessedFailed: failCount
    },
    totalRows: updatedRows.length,
    success: (enrichedOld.success || 0) + okCount,
    failed: failCount,
    rows: updatedRows
  };

  writeFileSync(ENRICHED_FILE, JSON.stringify(newStats, null, 2));

  console.log(`\n${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`${GREEN}${BOLD}  ✅  RE-PROCESAMIENTO COMPLETADO${RESET}`);
  console.log(`${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`  Re-procesados OK     : ${okCount}/${targets.length}`);
  console.log(`  Fallidos (fallback) : ${failCount}`);
  console.log(`  Archivo actualizado  : ${ENRICHED_FILE}`);
  console.log(`  ${YELLOW}Google Sheets NO se tocó.${RESET} Para subir los nuevos datos:`);
  console.log(`    ${CYAN}node google-sheets.js ${ENRICHED_FILE}${RESET}`);
  console.log(`    (con GOOGLE_SHEETS_MODE=replace-ranges o append según prefieras)`);
  console.log('');
}

main().catch(err => {
  console.error(`${RED}[FATAL]${RESET}`, err.message);
  process.exit(1);
});
