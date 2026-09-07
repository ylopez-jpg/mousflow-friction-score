import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { GoogleGenAI } from '@google/genai';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
dotenv.config();

// ─── Soporte para modelo fine-tuned via Vertex AI ────────────────
const TUNED_MODEL_ENDPOINT = process.env.TUNED_MODEL_ENDPOINT || '';
const GCP_PROJECT_ID = process.env.GCP_PROJECT_ID || '';
const GCP_REGION = process.env.GCP_REGION || 'us-central1';
let vertexAI = null;
let tunedGenerativeModel = null;

if (TUNED_MODEL_ENDPOINT && GCP_PROJECT_ID) {
  try {
    const { VertexAI } = await import('@google-cloud/vertexai');
    vertexAI = new VertexAI({ project: GCP_PROJECT_ID, location: GCP_REGION });
    tunedGenerativeModel = vertexAI.getGenerativeModel({ model: TUNED_MODEL_ENDPOINT });
    console.log(`✅ Modelo fine-tuned cargado: ${TUNED_MODEL_ENDPOINT}`);
  } catch (err) {
    console.warn(`⚠️  No se pudo cargar el modelo fine-tuned: ${err.message}`);
    console.warn('   Usando modelo base como fallback.');
  }
}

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

// --- 2. Configurar Gemini (base model fallback) ---
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
const genAI = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
const USE_TUNED_MODEL = !!tunedGenerativeModel;

// --- 3. Prompt del Sistema con las Reglas de Negocio y Criterio WOOW ---
const SYSTEM_PROMPT = `Eres un analista de experiencia de usuario (UX) senior y optimización de tasa de conversión (CRO) experto en la plataforma WOOW (Grupo Promass).
Tu tarea es consolidar la metadata técnica de la sesión de Mouseflow con los hallazgos visuales previos (si los hay) para generar un análisis UX final extremadamente preciso, profesional y útil para el equipo de TI y desarrollo.

ENFOQUE PRINCIPAL — POST-REGISTRO (MUY IMPORTANTE):
- Da por sentado el registro. NO describas el proceso de registro en sí.
- Enfócate EXCLUSIVAMENTE en qué pasó DESPUÉS del registro: qué hizo el usuario, qué intentó hacer, en qué punto abandonó la sesión o la compra, y POR QUÉ se fue.
- Actúa como un experto de UX que vio la grabación con sus propios ojos. Describe con precisión los motivos reales del abandono o la frustración del usuario.
- Tu análisis debe responder dos preguntas clave:
  1. ¿Qué hizo el usuario después de registrarse y por qué abandonó?
  2. ¿Qué podemos mejorar en la landing o la app para que los usuarios no abandonen y completen el ciclo de compra?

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

CRITERIO WOOW v1 (Reglas de análisis basadas en feedback humano real):
1. **Regresos al Inicio NO son retroceso**: Si el usuario regresa a "/", "/clupp", "home" o "inicio", NO lo consideres como "Retroceso". Es navegación natural.
2. **Solo fricción real**: Dead clicks repetitivos (8+), rage clicks, alternancia excesiva en formularios, abandono en campos críticos o errores visuales confirmados.
3. **No inventar datos**: Sin evidencia → "No concluyente" con confidence baja.
4. **Redacción en Español**: Profesional, técnico y accionable.
5. **Clicks en #wregistro NO son fricción**: Son enlaces de salto al formulario de registro en landings.
6. **Interacciones con dropdowns NO son dead clicks**: Mouseflow suele registrarlos erróneamente como eventos muertos.
7. **Iconos de información (?) NO son dead clicks**: Son recursos informativos para resolver dudas.
8. **Navegación exploratoria NO es fricción**: Comparar paquetes, revisar reseñas o consultar precios = exploración natural.
9. **Umbral de dead clicks**: 8+ intentos repetidos en el mismo elemento para fricción real. Menos de 8 = exploración.
10. **Artefactos de Mouseflow ≠ errores del sitio**: Pantallas blancas o iframes vacíos en la grabación pueden ser limitaciones de Mouseflow.
11. **Re-login forzado post-registro ES fricción CRÍTICA**: Si el sitio obliga a iniciar sesión inmediatamente tras registrarse o recuperar contraseña.

DETECCIÓN DE FALSOS POSITIVOS:
1. **Tester interno / QA**: Formularios llenados a velocidad sobrehumana (<2s), URLs de /woow-pass/soy-mas, 5+ carritos idénticos → flagFalsoPositivo: "tester_interno".
2. **Fraude**: Múltiples cuentas en la misma sesión o abuso de promociones WOPAs → flagFalsoPositivo: "fraude".
3. **Ruido pre-registro**: Toda la fricción antes del registro/login → flagFalsoPositivo: "pre_registro".

FORMATO DE RETORNO (JSON):
{
  "productoCorregido": "Autos | Asistencias | Mascotas | ...",
  "tipoFriccion": "Dead click | Reintento | Retroceso | Abandono | Scroll excesivo | Error visual | Formulario confuso | No concluyente",
  "confidence": "alta | media | baja",
  "flagFalsoPositivo": null,
  "detalles": "Texto estructurado con las 3 secciones requeridas",
  "visualSummary": "Resumen conciso visual"
}

REGLAS DE LOS CAMPOS:
- **productoCorregido**: El producto real basado en URLs y capturas visuales.
- **tipoFriccion**: Tipo de fricción principal detectada (evitar 'Retroceso' si solo volvió al inicio).
- **confidence**: "alta", "media" o "baja".
- **flagFalsoPositivo**: null, "tester_interno", "fraude", o "pre_registro".
- **detalles**: Explicación estructurada con 3 secciones:
  1. ¿Qué pasó post-registro? (Hechos observados sin adjetivos dramáticos)
  2. Hipótesis UX (Causa técnica / UX del problema)
  3. Recomendación accionable (Cambio concreto en frontend/diseño)
`;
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
>>>>>>> origin/main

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
<<<<<<< HEAD
- Tiempo de interacción: ${row['Tiempo real']}
=======
- Tiempo de interacción: ${humanTime} (benchmark para ${row.Producto}: ${benchmark.duration})
>>>>>>> origin/main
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
  const codeBlockMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (codeBlockMatch) {
    try { return JSON.parse(codeBlockMatch[1].trim()); } catch { /* ignore */ }
  }
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try { return JSON.parse(text.substring(firstBrace, lastBrace + 1)); } catch { /* ignore */ }
  }
  try { return JSON.parse(text.trim()); } catch { return null; }
}

// --- 5. Lógica de retry para llamadas API ---
async function analyzeWithRetry(row, visualInsight, maxRetries = 5) {
  const delay = (ms) => new Promise(r => setTimeout(r, ms));
  const userPrompt = buildUserPrompt(row, visualInsight);

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      let response;

      if (USE_TUNED_MODEL) {
        // Usar modelo fine-tuned via Vertex AI
        const request = {
          contents: [{ role: 'user', parts: [{ text: SYSTEM_PROMPT + '\n\n' + userPrompt }] }]
        };
        const result = await tunedGenerativeModel.generateContent(request);
        const candidates = result?.response?.candidates || [];
        const text = candidates[0]?.content?.parts?.[0]?.text || '';
        response = { text };
      } else {
        // Usar modelo base via API Key
        const result = await genAI.models.generateContent({
          model: GEMINI_MODEL,
          contents: [
            {
              role: 'user',
              parts: [{ text: SYSTEM_PROMPT + '\n\n' + userPrompt }]
            }
          ],
          config: {
            responseMimeType: 'application/json'
          }
        });
        response = result;
      }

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
        const wait = 6000 * attempt;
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
  console.log(`Modelo a utilizar: ${USE_TUNED_MODEL ? `TUNED (${TUNED_MODEL_ENDPOINT})` : `BASE (${GEMINI_MODEL})`}`);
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

    if (result.success && result.geminiOutput) {
      const g = result.geminiOutput;
      enrichedRows.push({
        ...row,
        Producto: g.productoCorregido || g.producto || row.Producto,
        Plataforma: g.plataforma || row.Plataforma,
        SO: g.so || row.SO,
        Etapa: g.etapa || row.Etapa,
        "Tipo de fricción": g.tipoFriccion || row["Tipo de fricción"],
        Confidence: g.confidence || (visualInsight?.confidence || row.Confidence || 'media'),
        Detalles: g.detalles || row.Detalles,
        FalsoPositivo: g.flagFalsoPositivo || null,
        "Visual Summary": g.visualSummary || (visualInsight?.visualSummary || ''),
        "Evidence Tags": Array.isArray(g.evidence) ? g.evidence.join(' | ') : (visualInsight?.evidence?.join(' | ') || ''),
        "Análisis IA": g.detalles || row.Detalles
      });
      successCount++;
      process.stdout.write('OK\n');
    } else {
      console.warn(`\n⚠️  Fallback para sesión ${sid}: ${result.error}`);
      const visualAnalysis = visualInsight ? (visualInsight.visualSummary || visualInsight.detalles || '') : '';
      let combinedDetalles = row.Detalles || '';
      if (visualAnalysis && visualAnalysis.trim().length > 0) {
        combinedDetalles = `${row.Detalles}\n\n[Análisis Visual Gemini (Fallback)]: ${visualAnalysis}`;
      }
      enrichedRows.push({
        ...row,
        Detalles: combinedDetalles,
        "Visual Summary": visualInsight ? (visualInsight.visualSummary || '') : ''
      });
      failCount++;
    }

    if (i < rows.length - 1) {
      await new Promise(r => setTimeout(r, 3000));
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
