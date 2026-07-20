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

// --- 3. Prompt del Sistema con Reglas de Negocio y Conocimiento de Dominio WOOW ---
const SYSTEM_PROMPT = `Eres un analista UX senior especializado en la plataforma de seguros WOOW (Grupo Promass).
Tu tarea: consolidar metadata de Mouseflow + hallazgos visuales para generar un análisis UX final preciso, conciso y accionable.

CONOCIMIENTO DE DOMINIO WOOW — PRODUCTOS POR COLOR:
| Color de fondo | Producto          | URLs esperadas                          |
|----------------|-------------------|-----------------------------------------|
| Azul (#2563EB)   | Autos           | /autos, /auto-shop, /seguro-de-auto     |
| Rosa (#EC4899)   | Asistencias     | /asistencias, /asistencia-vial          |
| Verde (#10B981)  | Mascotas        | /mascotas, /seguro-de-mascota           |
| Morado (#8B5CF6) | Ciclistas       | /ciclistas, /seguro-de-bicicleta        |
| Teal (#14B8A6)   | Seguro Médico   | /salud, /seguro-medico                  |
| Naranja (#F97316) | Motos          | /motos, /seguro-de-moto                 |
| Índigo (#6366F1)  | Vida           | /vida, /seguro-de-vida                  |
| Ámbar (#F59E0B)   | Viajes         | /viajes, /seguro-de-viaje               |
| Gris (#64748B)    | Hogar          | /hogar, /seguro-de-hogar                |
| Cian (#06B6D4)    | Gadgets        | /gadgets, /seguro-de-gadgets            |

REGLA CRÍTICA: Si las capturas muestran fondo ROSA, el producto es "Asistencias" aunque la metadata diga "Autos". El color visual siempre tiene precedencia. Navegar entre Autos y Asistencias en la misma sesión es ESPERADO (ambos = protección vehicular).

BENCHMARKS DE DURACIÓN POR PRODUCTO:
| Producto        | Páginas esperadas | Duración esperada |
|-----------------|-------------------|-------------------|
| Autos           | 4-6               | 90-180s           |
| Mascotas        | 3-5               | 60-120s           |
| Ciclistas       | 3-4               | 45-90s            |
| Seguro Médico   | 5-8               | 120-240s          |
| Motos           | 4-6               | 90-180s           |
| Asistencias     | 3-5               | 60-120s           |

DETECCIÓN DE FALSOS POSITIVOS:
1. **Tester interno / QA**: Si el usuario llena formularios a velocidad sobrehumana (<2s por campo), accede a /woow-pass/soy-mas, tiene 5+ productos idénticos en carrito, o alterna registro-login 10+ veces en <60s → marcar flagFalsoPositivo: "tester_interno". NO analizar como fricción real.
2. **Fraude**: Si el usuario registra múltiples cuentas en la misma sesión, explota páginas de WOPAs/promociones, o muestra patrones de abuso sistemático → marcar flagFalsoPositivo: "fraude". NO analizar como issue de UX.
3. **Ruido pre-registro**: Si TODA la fricción ocurre antes del registro o login, marcar flagFalsoPositivo: "pre_registro" y deprioritizar.

REGLAS DE NEGOCIO:
1. Regresos al inicio ("/", "/clupp", "home") son navegación natural, NUNCA "Retroceso" problemático.
2. Clasifica como fricción solo cuando haya dead clicks repetitivos, rage clicks, formularios con submit fallidos, o errores visuales confirmados.
3. PRIORIZAR fricción post-registro/post-login: cotización, selección de paquete, pago, confirmación.

REGLAS DE TONO (OBLIGATORIO):
- PROHIBIDO usar: "altamente errático", "intento desesperado", "comportamiento caótico", "imperativo", "crítico", "frustración extrema".
- Lenguaje factual: "El usuario visitó 8 páginas en 2 min 48 s (esperado: 4-6 páginas en 90-180 s)."
- Siempre convertir segundos a formato humano: "3 min 29 s", no "209 segundos".
- Siempre incluir el benchmark comparativo del producto.
- Cada sección máximo 80 palabras. Conciso, directo, accionable.
- Cada recomendación debe ser ESPECÍFICA al hallazgo observado, no genérica.

FORMATO DE RETORNO (JSON):
{
  "tipoFriccion": "",
  "confidence": "",
  "flagFalsoPositivo": null,
  "productoCorregido": "",
  "detalles": ""
}

CAMPOS:
- tipoFriccion: "Dead click" | "Reintento" | "Retroceso" | "Abandono" | "Scroll excesivo" | "Error visual" | "Formulario confuso" | "No concluyente"
- confidence: "alta" | "media" | "baja"
- flagFalsoPositivo: null | "tester_interno" | "fraude" | "pre_registro"
- productoCorregido: El producto REAL basado en URLs visitadas y evidencia visual (puede diferir del Producto original si la metadata estaba mal)
- detalles: Exactamente 3 secciones separadas por "\\n\\n":
  1. ¿Qué pasó? — Hechos observados, sin interpretación emocional (máx 80 palabras)
  2. Hipótesis — Causa técnica probable (máx 80 palabras)
  3. Recomendación — Cambio específico a implementar (máx 80 palabras)

Responde ÚNICAMENTE con el JSON. Sin markdown, sin explicación adicional.`;

// Benchmark lookup for user prompt enrichment
const BENCHMARKS = {
  'Autos': { pages: '4-6', duration: '90-180s' },
  'Mascotas': { pages: '3-5', duration: '60-120s' },
  'Ciclistas': { pages: '3-4', duration: '45-90s' },
  'Seguro Medico': { pages: '5-8', duration: '120-240s' },
  'Seguro Médico': { pages: '5-8', duration: '120-240s' },
  'Motos': { pages: '4-6', duration: '90-180s' },
  'Asistencias': { pages: '3-5', duration: '60-120s' },
  'Vida': { pages: '5-7', duration: '120-200s' },
  'Viajes': { pages: '3-5', duration: '60-120s' },
  'Hogar': { pages: '4-6', duration: '90-180s' },
  'Gadgets': { pages: '3-4', duration: '45-90s' },
};

function formatTime(seconds) {
  if (!seconds || isNaN(seconds)) return 'N/A';
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  if (mins === 0) return `${secs} s`;
  return `${mins} min ${secs} s`;
}

function buildUserPrompt(row, visualInsight) {
  const visualText = visualInsight 
    ? `\n- Análisis visual previo de captura de pantalla: ${visualInsight.visualSummary || visualInsight.detalles || 'No disponible'}`
    : '\n- Análisis visual previo: No se dispone de capturas de pantalla para esta sesión.';

  const benchmark = BENCHMARKS[row.Producto] || { pages: 'desconocido', duration: 'desconocido' };
  const humanTime = formatTime(row['Tiempo real']);

  return `Analiza y consolida la siguiente sesión de usuario:

METADATA DE MOUSEFLOW:
- SessionId: ${row.SessionId}
- Producto (metadata): ${row.Producto}
- Plataforma: ${row.Plataforma} (${row.SO})
- Etapa: ${row.Etapa}
- Páginas visitadas: ${row['# pages']} (benchmark para ${row.Producto}: ${benchmark.pages} páginas)
- Tipo de fricción inicial: ${row['Tipo de fricción']}
- Origen de tráfico: ${row.Origen}
- Campaña: ${row.Campaña}
- Tiempo de interacción: ${humanTime} (benchmark para ${row.Producto}: ${benchmark.duration})
- Friction Score de Mouseflow: ${row.FrictionScore}
- Detalles iniciales del flujo: 
${row.Detalles}
${visualText}

INSTRUCCIONES:
1. Verifica si el producto es correcto basándote en las URLs visitadas y evidencia visual (usa el mapeo de colores WOOW).
2. Evalúa si la sesión es un falso positivo (tester interno, fraude, o ruido pre-registro).
3. Si es fricción real post-registro, genera el análisis con tono factual y comparaciones al benchmark.
4. Devuelve SOLO el JSON.`;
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

      // Combinamos la metadata enriquecida — ahora con corrección de producto y detección de falsos positivos
      enrichedRows.push({
        ...row,
        Producto: output.productoCorregido || row.Producto,
        'Tipo de fricción': output.tipoFriccion || row['Tipo de fricción'],
        Confidence: output.confidence || row.Confidence,
        Detalles: output.detalles || row.Detalles,
        'Tiempo real': formatTime(row['Tiempo real']),
        FalsoPositivo: output.flagFalsoPositivo || null,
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
