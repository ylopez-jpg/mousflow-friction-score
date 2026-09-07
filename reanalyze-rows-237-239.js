/**
 * reanalyze-rows-237-239.js
 *
 * Re-analiza con Gemini las 3 sesiones de las filas 237, 238, 239 de Google Sheets
 * aplicando los nuevos criterios UX:
 *  - NO considerar dead clicks en pantallas de login/registro como fricción
 *  - El análisis se enfoca DESPUÉS del registro/login, en etapas como cotizador, formularios
 *    de datos, conversión, etc.
 *  - El analista debe actuar como experto en UX
 *
 * Actualiza report_rows_enriched.json in-place (sin tocar Google Sheets).
 *
 * Uso:
 *   node reanalyze-rows-237-239.js
 */

import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const REPORT_FILE       = 'report_rows.json';
const VISUAL_FILE       = 'gemini_visual_results.json';
const ENRICHED_FILE     = 'report_rows_enriched.json';

// IDs de las 3 sesiones a re-analizar (filas 237, 238, 239)
const TARGET_SESSION_IDS = [
  '4ea30b79c340e58a0b2fb996325dd241', // Fila 237 - Seguro Medico (iOS)
  '8821f9e1ffce4aabbd42b3a9299cbc59', // Fila 238 - Moto (iOS)
  'c3a98afaf80a28f5a71ce9f94a121b6d'  // Fila 239 - Ciclistas (Android)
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

// =====================================================
// SYSTEM PROMPT MEJORADO - CRITERIOS UX EXPERTO
// =====================================================
const SYSTEM_PROMPT = `Eres un analista senior de Experiencia de Usuario (UX) y Optimización de Tasa de Conversión (CRO), con amplia experiencia identificando fricción real en journeys de seguros online, formularios de cotización y procesos de compra.

Tu tarea es analizar cada sesión de Mouseflow con criterio de EXPERTO UX, identificando en qué punto exacto el usuario se frustró o abandonó el proceso de contratación/cotización.

REGLAS DE NEGOCIO Y CONTEXTO (MUY IMPORTANTE — LEE CON ATENCIÓN):

1. **IGNORAR FRICCIÓN EN LOGIN/REGISTRO**: No clasifiques como fricción los dead clicks, rage clicks ni errores que ocurran EXCLUSIVAMENTE en pantallas de login, registro o autenticación. Es perfectamente normal que los usuarios exploren ahí. Tu análisis debe enfocarse en lo que pasó DESPUÉS de que el usuario completó su registro o login, en las etapas de cotizador, formularios de datos personales, selección de cobertura, métodos de pago, y finalización de la compra.

2. **EXPERTICIA UX**: Adopta la perspectiva de un diseñador UX senior. Identifica:
   - Puntos donde el usuario se sintió confundido, perdido o bloqueado en el flujo post-autenticación.
   - Patrones que indican intención de compra frustrada (llegó al cotizador pero no pudo avanzar).
   - Errores de UX (botones no clickeables, información confusa, falta de feedback, etc.) en las etapas de conversión.
   - Momentos de fricción visual o funcional en formularios de datos, cotizadores o checkout.

3. **NO INVENTAR DATOS**: Si no hay información suficiente para determinar el punto exacto de fricción, indícalo claramente. No supongas interacciones que no se puedan inferir de la metadata y las capturas.

4. **REDIRECCIONES O RETORNOS AL INICIO**: A diferencia de análisis anteriores, si el usuario regresa al inicio DESPUÉS de haberse registrado o logueado, esto SÍ puede ser indicio de abandono o desorientación. Evalúa el contexto cuidadosamente.

5. **REDACCIÓN EN ESPAÑOL**: Toda la respuesta debe estar redactada en español impecable, profesional, claro y accionable.

FORMATO DE RETORNO:
Debes responder ÚNICAMENTE con un objeto JSON válido con esta estructura:
{
  "tipoFriccion": "",
  "confidence": "",
  "detalles": ""
}

REGLAS DE LOS CAMPOS:
- **tipoFriccion**: Elige una de: "Dead click" (clic en elemento no interactivo), "Reintento" (clics repetidos en mismo lugar), "Abandono" (usuario dejó el proceso sin completar), "Scroll excesivo" (scrolling sin progreso), "Error visual" (problema visible en UI), "Formulario confuso" (UX deficiente en formulario), "Cotizador bloqueado" (usuario no pudo completar cotización), "Sin fricción post-auth" (todo OK después del registro), o "No concluyente" (sin datos suficientes).
- **confidence**: "alta", "media" o "baja".
- **detalles**: Máximo 130 palabras, estructurado en estas 3 secciones separadas por saltos de línea:
  1. **¿Qué pasó post-registro?** (Describe lo que hizo el usuario DESPUÉS de autenticarse, ignorando la fase de login/registro)
  2. **Hipótesis UX** (Por qué el usuario se frustró, abandonó o completó la sesión)
  3. **Recomendación accionable** (Qué cambios de diseño, copy o desarrollo técnico deben implementarse)
`;

function buildUserPrompt(row, visualInsight) {
  const visualText = visualInsight
    ? `\n- Análisis visual previo de captura de pantalla: ${visualInsight.visualSummary || visualInsight.detalles || 'No disponible'}`
    : '\n- Análisis visual previo: No se disponen de capturas de pantalla para esta sesión.';

  return `Analiza con criterio UX EXPERTO la siguiente sesión de Mouseflow (ETAPA POST-REGISTRO/LOGIN):

METADATA DE MOUSEFLOW:
- SessionId: ${row.SessionId}
- Producto: ${row.Producto}
- Plataforma: ${row.Plataforma} (SO: ${row.SO})
- Etapa en la que se quedó el usuario: ${row.Etapa}
- Número de páginas visitadas: ${row['# pages']}
- Tipo de fricción reportado: ${row['Tipo de fricción']}
- Origen de tráfico: ${row.Origen}
- Campaña: ${row.Campaña}
- Tiempo de interacción total: ${row['Tiempo real']} segundos
- Friction Score de Mouseflow: ${row.FrictionScore}
- Descripción inicial del flujo:
${row.Detalles}
${visualText}

INSTRUCCIÓN ESPECÍFICA PARA ESTA SESIÓN:
- IGNORA cualquier fricción que haya ocurrido solo en login/registro.
- ENFÓCATE en lo que pasó DESPUÉS de que el usuario se autenticó.
- Identifica si el usuario llegó a ver el cotizador, completó un formulario de datos, seleccionó cobertura, intentó pagar, etc.
- Si la fricción post-auth es leve o no concluyente, indícalo.

Genera el JSON refinado aplicando los criterios UX expertos. Devuelve solo el JSON.`;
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
        process.stdout.write(`[429/503, retry ${attempt}/${maxRetries} en ${wait}ms] `);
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
  console.log(`${BOLD}  RE-ANÁLISIS FILAS 237-239 CON CRITERIOS UX EXPERTOS${RESET}`);
  console.log(`${BOLD}${'═'.repeat(60)}${RESET}\n`);

  // Filtrar las 3 sesiones objetivo
  const baseRows = reportBase.rows || [];
  const targets = baseRows.filter(r => TARGET_SESSION_IDS.includes(r.SessionId));

  if (targets.length === 0) {
    console.error(`${RED}No se encontraron las sesiones objetivo en report_rows.json${RESET}`);
    process.exit(1);
  }

  console.log(`${CYAN}Modelo:${RESET} ${GEMINI_MODEL}`);
  console.log(`${CYAN}Sesiones a re-analizar:${RESET}`);
  for (const t of targets) {
    console.log(`  • ${t.SessionId} (${t.Producto} - ${t.Plataforma} - SO: ${t.SO})`);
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

    // Delay entre llamadas para no saturar la API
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
      targetSessions: TARGET_SESSION_IDS,
      targetRows: '237, 238, 239',
      analysisType: 'UX-Expert-2026-07-22 (post-auth focus)',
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
  console.log(`${GREEN}${BOLD}  ✅  RE-ANÁLISIS FILAS 237-239 COMPLETADO${RESET}`);
  console.log(`${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`  Re-analizados OK     : ${okCount}/${targets.length}`);
  console.log(`  Fallidos (fallback) : ${failCount}`);
  console.log(`  Archivo actualizado  : ${ENRICHED_FILE}`);
  console.log(`  ${YELLOW}Google Sheets NO se tocó.${RESET} Para subir los nuevos datos:`);
  console.log(`    ${CYAN}node update-sheets-detalles.js${RESET}  (próximo paso manual)`);
  console.log('');
}

main().catch(err => {
  console.error(`${RED}[FATAL]${RESET}`, err.message);
  process.exit(1);
});
