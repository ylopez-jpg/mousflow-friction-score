import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync } from 'fs';

dotenv.config();

const REPORT_FILE = 'report_rows.json';
const VISUAL_FILE = 'gemini_results.json';
const OUTPUT_FILE = 'report_rows_enriched.json';
const CONCURRENCY_LIMIT = 5;
const MAX_RETRIES = 3;

// --- 1. Validar Entorno e Inputs ---
const ANYTHINGLLM_API_KEY = process.env.ANYTHINGLLM_API_KEY || '529PZY2-3GJMYHE-HREN6HC-1WG6ZFR';
const ANYTHINGLLM_WORKSPACE = process.env.ANYTHINGLLM_WORKSPACE || 'mousflow-friction-score-poc';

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

// Cargar comentarios humanos si existen
let humanComments = {};
if (existsSync('comentarios_humanos.json')) {
  try {
    humanComments = JSON.parse(readFileSync('comentarios_humanos.json', 'utf8'));
  } catch (err) {
    console.warn('[WARN] No se pudo parsear comentarios_humanos.json:', err.message);
  }
}

// Helper para limitar la concurrencia
async function mapConcurrent(items, limit, fn) {
  const results = [];
  const executing = new Set();
  
  for (const item of items) {
    const p = Promise.resolve().then(() => fn(item));
    results.push(p);
    executing.add(p);
    
    const clean = () => executing.delete(p);
    p.then(clean, clean);
    
    if (executing.size >= limit) {
      await Promise.race(executing);
    }
  }
  
  return Promise.all(results);
}

// --- 2. Prompt del Sistema ---
const SYSTEM_PROMPT = `Eres un analista de experiencia de usuario (UX) senior y optimización de tasa de conversión (CRO) experto.
Tu tarea es consolidar la metadata técnica de la sesión de Mouseflow para generar un análisis UX final extremadamente preciso, profesional y útil para el equipo de desarrollo.

REGLAS DE NEGOCIO E INSTRUCCIONES DE CONTEXTO (MUY IMPORTANTE):
1. **Regresos al Inicio**: Si el usuario regresa a la pantalla de inicio (por ejemplo: "/", "/clupp", o URLs marcadas como "home", "inicio" o "landing principal"), NO debes considerarlo bajo ninguna circunstancia como un "Retroceso" problemático ni como una "mala experiencia de usuario". Volver al inicio es una navegación natural esperada para reorientarse o buscar más productos.
2. **Fricción Real**: Clasifica como fricción únicamente cuando haya patrones reales de frustración, como dead clicks repetitivos (hacer clic en elementos no clickeables), rage clicks (clics de enojo en un mismo sitio), alternancia excesiva y confusa en formularios de registro, abandono en campos críticos, o errores visuales/bugs confirmados.
3. **Profundidad y Riqueza de Análisis**: No generes comentarios vagos o genéricos. Describe los eventos exactos (tiempos, páginas, clics fallidos, comportamiento del ratón). Imagina que estás auditando la sesión cuadro por cuadro (observando múltiples imágenes/frames de navegación) para encontrar la causa raíz del error o abandono técnico.
4. **Redacción en Español**: Toda la respuesta y los campos descriptivos deben estar redactados en un español impecable, profesional, claro y accionable.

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
- **detalles**: Debe ser una explicación sumamente detallada, rica y analítica de entre 180 y 350 palabras, estructurada exactamente en estas 3 secciones separadas por saltos de línea simples:
  1. ¿Qué pasó?: Describe de forma experta la secuencia temporal de acciones del usuario, los clics registrados (incluyendo rage/dead clicks), las URLs clave visitadas y el tiempo invertido.
  2. Hipótesis: Deduce basándote en la metadata de eventos e imágenes la causa raíz (si fue un bug técnico de validación, problemas de responsive en móviles, confusión por labels poco claros, o un input roto tras completar el registro/login).
  3. Recomendación: Plantea la solución técnica exacta y de diseño (cambios de responsive, corrección de scripts de validación, simplificación del flujo pos-login, rediseño de placeholders, o mensajes de error asíncronos más claros).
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
    try { return JSON.parse(codeBlockMatch[1].trim()); } catch {}
  }
  const genericBlockMatch = text.match(/```\s*([\s\S]*?)\s*```/);
  if (genericBlockMatch) {
    try { return JSON.parse(genericBlockMatch[1].trim()); } catch {}
  }
  try { return JSON.parse(text.trim()); } catch { return null; }
}

// --- 3. Llamada a AnythingLLM con Retry ---
async function analyzeWithRetry(row, visualInsight, index, total) {
  const sid = row.SessionId;
  const url = `https://anythingllm.poweredbywoow.com/api/v1/workspace/${ANYTHINGLLM_WORKSPACE}/chat`;
  const prompt = SYSTEM_PROMPT + '\n\n' + buildUserPrompt(row, visualInsight);

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const startTime = Date.now();
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${ANYTHINGLLM_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ message: prompt, mode: 'chat' })
      });

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      const text = data.textResponse || '';
      const parsed = extractJson(text);

      if (!parsed) {
        throw new Error('Respuesta de AnythingLLM no es un JSON válido');
      }

      console.log(`[SUCCESS] [${index + 1}/${total}] Sesión ${sid} consolidada en ${elapsed}s (intento ${attempt}).`);
      return { success: true, geminiOutput: parsed };

    } catch (err) {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`[WARN] [${index + 1}/${total}] Sesión ${sid} falló en intento ${attempt}/${MAX_RETRIES} (${elapsed}s): ${err.message}`);
      
      if (attempt < MAX_RETRIES) {
        // Delay incremental antes de reintentar
        const delayMs = 1500 * attempt;
        await new Promise(r => setTimeout(r, delayMs));
      } else {
        return { success: false, error: err.message };
      }
    }
  }
  return { success: false, error: 'Máximo número de reintentos alcanzado' };
}

// --- 4. Procesamiento Principal ---
async function main() {
  const globalStart = Date.now();
  console.log('============================================================');
  console.log('Consolidación de Reporte UX - API AnythingLLM en Paralelo');
  console.log('============================================================\n');
  console.log(`Filas base cargadas: ${rows.length}`);
  console.log(`Concurrencia máxima: ${CONCURRENCY_LIMIT}\n`);

  const rawEnriched = await mapConcurrent(rows, CONCURRENCY_LIMIT, (row) => {
    const index = rows.indexOf(row);
    const visualInsight = visualMap.get(row.SessionId);
    return analyzeWithRetry(row, visualInsight, index, rows.length).then(res => ({
      row,
      res
    }));
  });

  // Cargar caché de Cloudinary
  let cloudinaryCache = {};
  if (existsSync('capturas/cloudinary_cache.json')) {
    try {
      cloudinaryCache = JSON.parse(readFileSync('capturas/cloudinary_cache.json', 'utf8'));
    } catch {}
  }

  const enrichedRows = [];
  let successCount = 0;
  let failCount = 0;

  for (const { row, res } of rawEnriched) {
    const visualInsight = visualMap.get(row.SessionId);
    const visualUrl = cloudinaryCache[row.SessionId] || visualInsight?.visualSummaryUrl || '';
    const humanComment = humanComments[row.SessionId] || '';
    if (res.success) {
      successCount++;
      const output = res.geminiOutput;
      enrichedRows.push({
        ...row,
        'Tipo de fricción': output.tipoFriccion || row['Tipo de fricción'],
        Confidence: output.confidence || row.Confidence,
        Detalles: output.detalles || row.Detalles,
        VisualSummary: visualInsight ? (visualInsight.visualSummary || row.VisualSummary) : row.VisualSummary,
        VisualSummaryUrl: visualUrl,
        'Comentario Humano': humanComment
      });
    } else {
      failCount++;
      // Fallback estático
      const visualAnalysis = visualInsight ? (visualInsight.visualSummary || visualInsight.detalles || '') : '';
      let combinedDetalles = row.Detalles || '';
      if (visualAnalysis && visualAnalysis.trim().length > 0) {
        combinedDetalles = `${row.Detalles}\n\n[Análisis Visual (Fallback)]: ${visualAnalysis}`;
      }
      enrichedRows.push({
        ...row,
        Detalles: combinedDetalles,
        VisualSummary: visualInsight ? (visualInsight.visualSummary || row.VisualSummary) : row.VisualSummary,
        VisualSummaryUrl: visualUrl,
        'Comentario Humano': humanComment
      });
    }
  }

  // Guardar reporte final
  const outputData = {
    generatedAt: new Date().toISOString(),
    totalRows: enrichedRows.length,
    success: successCount,
    failed: failCount,
    rows: enrichedRows
  };

  writeFileSync(OUTPUT_FILE, JSON.stringify(outputData, null, 2));

  const elapsed = ((Date.now() - globalStart) / 1000).toFixed(1);
  console.log('\n============================================================');
  console.log('Resumen de Consolidación');
  console.log('============================================================');
  console.log(`Tiempo total:                  ${elapsed}s`);
  console.log(`Consolidadas exitosamente:     ${successCount}`);
  console.log(`Fallidas (con fallback):       ${failCount}`);
  console.log(`Guardado en:                   ${OUTPUT_FILE}\n`);
}

main().catch(err => {
  console.error('Error crítico en el script de consolidación:', err.message);
  process.exit(1);
});
