import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const REPORT_FILE = 'report_rows.json';
const VISUAL_FILE = 'gemini_visual_results.json';
const OUTPUT_FILE = 'report_rows_enriched.json';

// --- 1. Validar entorno e inputs ---
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY || GEMINI_API_KEY.trim().length === 0) {
  console.error('Error: GEMINI_API_KEY no está configurada en el archivo .env');
  process.exit(1);
}

if (!existsSync(REPORT_FILE)) {
  console.error(`Error: No existe el archivo base ${REPORT_FILE}. Corre primero el Paso 1.`);
  process.exit(1);
}

const reportBase = JSON.parse(readFileSync(REPORT_FILE, 'utf8'));
const rows = reportBase.rows || [];

let visualResults = { results: [] };
if (existsSync(VISUAL_FILE)) {
  try {
    visualResults = JSON.parse(readFileSync(VISUAL_FILE, 'utf8'));
  } catch (err) {
    console.warn(`[WARN] No se pudo parsear ${VISUAL_FILE}, continuando sin análisis visual previo.`);
  }
}

const visualMap = new Map();
for (const item of visualResults.results || []) {
  if (item.sessionId) {
    visualMap.set(item.sessionId, item.geminiOutput);
  }
}

// --- 2. Configurar Gemini ---
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const genAI = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

// --- 3. Prompt del Sistema con las Reglas de Negocio ---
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
- Tiempo de interacción: ${row['Tiempo real']}
- Friction Score de Mouseflow: ${row.FrictionScore}
- Detalles iniciales del flujo: 
${row.Detalles}
${visualText}

Por favor, genera el JSON unificado refinado aplicando las reglas de negocio (especialmente la de no penalizar el regreso al inicio). Devuelve solo el JSON.`;
}

// --- 4. Parsear respuesta JSON del modelo ---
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

// --- 5. Lógica de retry para llamadas API ---
async function analyzeWithRetry(row, visualInsight, maxRetries = 3) {
  const delay = (ms) => new Promise(r => setTimeout(r, ms));
  const userPrompt = buildUserPrompt(row, visualInsight);

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await genAI.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          {
            role: 'user',
            parts: [{ text: SYSTEM_PROMPT + '\n\n' + userPrompt }]
          }
        ]
      });

      const text = response?.text || '';
      const parsed = extractJson(text);

      if (!parsed) {
        return { success: false, error: 'La respuesta no pudo ser parseada como JSON', rawText: text };
      }

      return { success: true, geminiOutput: parsed };
    } catch (err) {
      const msg = err?.message || String(err);
      const isRetryable = msg.includes('503') || msg.includes('429') || msg.includes('quota') || msg.includes('demand');

      if (isRetryable && attempt < maxRetries) {
        const wait = Math.min(1000 * Math.pow(2, attempt - 1), 8000);
        process.stdout.write(` retry ${attempt}/${maxRetries} en ${wait}ms... `);
        await delay(wait);
        continue;
      }
      return { success: false, error: msg };
    }
  }
  return { success: false, error: 'Máximo número de reintentos alcanzado' };
}

// --- 6. Procesamiento principal ---
async function main() {
  console.log('='.repeat(60));
  console.log('Paso 3: Análisis Consolidado Inteligente (Orquestado por IA)');
  console.log('='.repeat(60));
  console.log(`Filas base cargadas: ${rows.length}`);
  console.log(`Modelo a utilizar: ${GEMINI_MODEL}`);
  console.log('');

  const enrichedRows = [];
  let successCount = 0;
  let failCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const sid = row.SessionId;
    const visualInsight = visualMap.get(sid);

    process.stdout.write(`[${i + 1}/${rows.length}] Consolidando sesión ${sid}... `);

    const result = await analyzeWithRetry(row, visualInsight);

    if (result.success) {
      successCount++;
      const output = result.geminiOutput;

      // Combinamos la metadata enriquecida manteniendo campos del negocio inalterados
      enrichedRows.push({
        ...row,
        'Tipo de fricción': output.tipoFriccion || row['Tipo de fricción'],
        Confidence: output.confidence || row.Confidence,
        Detalles: output.detalles || row.Detalles,
        VisualSummary: visualInsight ? (visualInsight.visualSummary || row.VisualSummary) : row.VisualSummary
      });
      process.stdout.write('OK\n');
    } else {
      failCount++;
      // Si falla la API de consolidación, conservamos los datos originales combinando de forma estática
      console.log(`ERROR: ${result.error.substring(0, 60)}`);
      
      const visualAnalysis = visualInsight ? (visualInsight.visualSummary || visualInsight.detalles || '') : '';
      let combinedDetalles = row.Detalles || '';
      if (visualAnalysis && visualAnalysis.trim().length > 0) {
        combinedDetalles = `${row.Detalles}\n\n[Análisis Visual Gemini (Fallback)]: ${visualAnalysis}`;
      }

      enrichedRows.push({
        ...row,
        Detalles: combinedDetalles,
        VisualSummary: visualInsight ? (visualInsight.visualSummary || row.VisualSummary) : row.VisualSummary
      });
    }

    // Delay entre llamadas para evitar rate limit
    if (i < rows.length - 1) {
      await new Promise(r => setTimeout(r, 600));
    }
  }

  // Guardar archivo unificado
  const outputData = {
    generatedAt: new Date().toISOString(),
    totalRows: enrichedRows.length,
    success: successCount,
    failed: failCount,
    rows: enrichedRows
  };

  writeFileSync(OUTPUT_FILE, JSON.stringify(outputData, null, 2));

  console.log('\n' + '='.repeat(60));
  console.log('Resumen del Paso 3');
  console.log('='.repeat(60));
  console.log(`Consolidadas exitosamente: ${successCount}`);
  console.log(`Fallidas (con fallback estático): ${failCount}`);
  console.log(`Guardado en: ${OUTPUT_FILE}`);
  console.log('='.repeat(60) + '\n');
}

main().catch(err => {
  console.error('Error crítico en el script de consolidación:', err.message);
  process.exit(1);
});
