/**
 * retry-failed-sessions.js
 * Re-procesa SOLO las sesiones que cayeron en fallback estático
 * y actualiza report_rows_enriched.json con los resultados.
 */
import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const ENRICHED_FILE = 'report_rows_enriched.json';
const VISUAL_FILE = 'gemini_visual_results.json';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const genAI = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

// Cargar datos
const enrichedData = JSON.parse(readFileSync(ENRICHED_FILE, 'utf8'));
const rows = enrichedData.rows;

let visualResults = { results: [] };
if (existsSync(VISUAL_FILE)) {
  visualResults = JSON.parse(readFileSync(VISUAL_FILE, 'utf8'));
}
const visualMap = new Map();
for (const item of visualResults.results || []) {
  if (item.sessionId) visualMap.set(item.sessionId, item.geminiOutput);
}

// Identificar filas fallback (contienen "[Análisis Visual Gemini (Fallback)]")
const failedIndices = [];
for (let i = 0; i < rows.length; i++) {
  const detalles = rows[i].Detalles || '';
  if (detalles.includes('[Análisis Visual Gemini (Fallback)]') || detalles.includes('[Análisis Visual Gemini')) {
    failedIndices.push(i);
  }
}

console.log(`\nSesiones en fallback detectadas: ${failedIndices.length}`);
if (failedIndices.length === 0) {
  console.log('No hay sesiones en fallback. Todas están consolidadas correctamente.');
  process.exit(0);
}

for (const idx of failedIndices) {
  console.log(`  - [${idx + 1}] ${rows[idx].SessionId} (${rows[idx].Producto})`);
}

// Prompt del sistema (mismo que analyze-consolidated.js actualizado)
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
- Si NO hay capturas de pantalla disponibles para la sesión, menciónalo explícitamente en tu análisis: "No se dispone de capturas de pantalla para esta sesión; el análisis se basa exclusivamente en la metadata de Mouseflow."

REGLAS DE NEGOCIO:
1. **Regresos al Inicio**: Si el usuario regresa a la pantalla de inicio (por ejemplo: "/", "/clupp", o URLs marcadas como "home", "inicio" o "landing principal"), NO debes considerarlo bajo ninguna circunstancia como un "Retroceso" problemático ni como una "mala experiencia de usuario". Volver al inicio es una navegación natural esperada para reorientarse o buscar más productos.
2. **Fricción Real**: Clasifica como fricción únicamente cuando haya patrones reales de frustración, como dead clicks repetitivos (hacer clic en elementos no clickeables), rage clicks (clics de enojo en un mismo sitio), alternancia excesiva y confusa en formularios de registro, abandono en campos críticos, o errores visuales/bugs confirmados en las capturas de pantalla.
3. **No inventar datos**: Nunca inventes información que no esté respaldada por la metadata o las capturas. Si no tienes evidencia suficiente, di "No concluyente".
4. **Redacción en Español**: Toda la respuesta debe estar en español profesional, técnico y accionable, dirigido a un equipo de TI.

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
- **detalles**: Debe ser una explicación estructurada que contenga exactamente estas 3 secciones separadas por saltos de línea:
  1. ¿Qué pasó post-registro? (Qué hizo el usuario DESPUÉS del registro, qué páginas visitó, dónde se atascó, y qué se observó visualmente en las capturas — o indicar que no hay capturas disponibles)
  2. Hipótesis UX (Por qué el usuario abandonó o experimentó fricción, con base en la evidencia concreta de metadata y capturas. Sé específico: menciona elementos de UI, botones, formularios, overlays, áreas táctiles, etc.)
  3. Recomendación accionable (Qué cambios concretos de diseño, desarrollo front-end o UX deben implementarse para solucionar el problema. Sé técnico: menciona CSS, z-index, áreas táctiles 48x48px, estados hover/active, validaciones JS, etc.)
`;

// Leer el report_rows.json original para tener los detalles base sin fallback
const reportBase = JSON.parse(readFileSync('report_rows.json', 'utf8'));
const baseRowsMap = new Map();
for (const r of reportBase.rows || []) {
  if (r.SessionId) baseRowsMap.set(r.SessionId, r);
}

function buildUserPrompt(row, visualInsight) {
  const visualText = visualInsight
    ? `\n- Análisis visual previo de captura de pantalla: ${visualInsight.visualSummary || visualInsight.detalles || 'No disponible'}`
    : '\n- Análisis visual previo: No se dispone de capturas de pantalla para esta sesión.';

  // Usar los detalles base (sin el fallback concatenado)
  const baseRow = baseRowsMap.get(row.SessionId);
  const detallesBase = baseRow ? baseRow.Detalles : (row.Detalles || '').split('\n\n[Análisis Visual Gemini')[0];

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
${detallesBase}
${visualText}

Por favor, genera el JSON unificado refinado aplicando las reglas de negocio (especialmente la de no penalizar el regreso al inicio). Devuelve solo el JSON.`;
}

function extractJson(text) {
  if (!text) return null;
  const codeBlockMatch = text.match(/```json\s*([\s\S]*?)\s*```/);
  if (codeBlockMatch) { try { return JSON.parse(codeBlockMatch[1].trim()); } catch { /* */ } }
  const genericBlockMatch = text.match(/```\s*([\s\S]*?)\s*```/);
  if (genericBlockMatch) { try { return JSON.parse(genericBlockMatch[1].trim()); } catch { /* */ } }
  try { return JSON.parse(text.trim()); } catch { return null; }
}

async function main() {
  console.log(`\nRe-procesando ${failedIndices.length} sesiones con el prompt actualizado...\n`);
  
  let fixed = 0;
  let stillFailed = 0;

  for (const idx of failedIndices) {
    const row = rows[idx];
    const sid = row.SessionId;
    const visualInsight = visualMap.get(sid);

    process.stdout.write(`[${idx + 1}/24] Re-consolidando ${sid}... `);

    // Esperar 3 segundos entre llamadas para no volver a saturar la cuota
    await new Promise(r => setTimeout(r, 3000));

    try {
      const userPrompt = buildUserPrompt(row, visualInsight);
      const response = await genAI.models.generateContent({
        model: GEMINI_MODEL,
        contents: [{ role: 'user', parts: [{ text: SYSTEM_PROMPT + '\n\n' + userPrompt }] }]
      });

      const text = response?.text || '';
      const parsed = extractJson(text);

      if (parsed) {
        rows[idx] = {
          ...row,
          'Tipo de fricción': parsed.tipoFriccion || row['Tipo de fricción'],
          Confidence: parsed.confidence || row.Confidence,
          Detalles: parsed.detalles || row.Detalles,
          VisualSummary: visualInsight ? (visualInsight.visualSummary || row.VisualSummary) : row.VisualSummary
        };
        fixed++;
        console.log('OK ✅');
      } else {
        stillFailed++;
        console.log('ERROR (no se pudo parsear JSON)');
      }
    } catch (err) {
      stillFailed++;
      console.log(`ERROR: ${(err.message || '').substring(0, 60)}`);
    }
  }

  // Actualizar contadores
  enrichedData.rows = rows;
  enrichedData.success = (enrichedData.success || 0) + fixed;
  enrichedData.failed = stillFailed;
  enrichedData.retriedAt = new Date().toISOString();

  writeFileSync(ENRICHED_FILE, JSON.stringify(enrichedData, null, 2));

  console.log(`\n${'='.repeat(50)}`);
  console.log(`Corregidas: ${fixed}`);
  console.log(`Aún fallidas: ${stillFailed}`);
  console.log(`Guardado en: ${ENRICHED_FILE}`);
  console.log('='.repeat(50));
}

main().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
