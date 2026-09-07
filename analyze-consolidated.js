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

CRITERIO WOOW v1 (Reglas de análisis basadas en feedback humano real):

1. **Regresos al Inicio NO son retroceso**:
   Si el usuario regresa a la pantalla de inicio ("/", "/clupp", "home", "inicio"), NO lo consideres como "Retroceso" ni como mala experiencia. Es navegación natural para reorientarse o buscar más productos.
   EJEMPLO: Un usuario visita /seguros/mascotas, luego vuelve a / y después va a /seguros/auto → Esto es exploración normal entre verticales, NO retroceso.
   CÓMO DECIDIR: Solo clasifica como "Retroceso" si el usuario vuelve atrás dentro del MISMO flujo de compra (ej: de /cotizacion a /formulario-registro repetidamente sin avanzar).

2. **Solo fricción real**:
   Clasifica como fricción únicamente cuando haya patrones REALES de frustración: dead clicks repetitivos (8+) en elementos no clickeables, rage clicks concentrados, alternancia excesiva y confusa en formularios, abandono en campos críticos del funnel, o errores visuales/bugs confirmados.
   EJEMPLO de fricción REAL: El usuario hace clic 12 veces en un botón "COTIZAR" que no responde → Esto SÍ es fricción.
   EJEMPLO de NO fricción: El usuario hace clic 4 veces en diferentes tarjetas de producto → Esto es exploración.

3. **No inventar datos**: Nunca inventes información sin evidencia. Si no hay capturas, no describas lo que "probablemente" vio el usuario. Si no hay evidencia suficiente, usa "No concluyente" y confidence "baja".

4. **Redacción en Español**: Responde en español profesional, técnico y accionable, como si escribieras un ticket de Jira para el equipo de desarrollo.

5. **Clicks en #wregistro NO son fricción**:
   Las landing pages de WOOW/Clupp tienen anclas "#wregistro" que llevan al formulario de registro. Es el CTA principal de las landing pages. Los clicks aquí son EXACTAMENTE lo que queremos que haga el usuario.
   EJEMPLO: El usuario en /seguros/mascotas hace clic en un botón que enlaza a #wregistro → Está intentando registrarse, NO tiene problemas.
   EJEMPLO: Si la URL visitada contiene "#wregistro" y Mouseflow lo marca como dead click → IGNORAR como fricción.
   CÓMO DECIDIR: Revisa si los frictionEvents mencionan clicks en URLs con "#wregistro" o "#registro". Si sí → NO es fricción.

6. **Interacciones con dropdowns y listas desplegables NO son dead clicks**:
   Mouseflow tiene una LIMITACIÓN TÉCNICA CONOCIDA: registra como "dead clicks" las interacciones normales del usuario con menús desplegables (dropdowns), selects nativos HTML, y listas de opciones. En realidad, el usuario SÍ está interactuando con elementos funcionales correctamente.
   EJEMPLO: En el formulario de cotización de Autos, el usuario hace clic en el dropdown de "Marca del vehículo" → Mouseflow lo registra como dead click, pero el usuario SÍ seleccionó una opción.
   EJEMPLO: El usuario en la landing de seguros cambia entre opciones de cobertura usando un selector → Funcional, NO dead click.
   CÓMO DECIDIR: Si los dead clicks ocurren en zonas donde típicamente hay selects, filtros o menús de opciones → Probablemente son interacciones funcionales. Menciónalo en el análisis.

7. **Iconos de información (?) son recursos informativos, NO dead clicks**:
   Los clicks en iconos de signo de interrogación (?), tooltips, íconos de "i", acordeones de preguntas frecuentes o cualquier elemento diseñado para mostrar información adicional son POSITIVOS. El usuario busca resolver dudas sobre coberturas, deducibles o beneficios antes de comprar.
   EJEMPLO: En la tabla comparativa de planes de Seguro Médico, el usuario hace clic en los íconos "?" junto a cada cobertura → Está investigando, NO frustrado.
   EJEMPLO: En la vertical de Mascotas, clicks en acordeones de "¿Qué cubre?" → Comportamiento esperado.
   CÓMO DECIDIR: Si la captura de pantalla muestra tablas comparativas, FAQs, o elementos con iconos informativos donde se concentran los clicks → Es navegación informativa, NO fricción.

8. **Navegación exploratoria NO es fricción**:
   Cuando el usuario navega entre diferentes verticales (Mascotas, Autos, Moto, etc.), compara paquetes, revisa reseñas, consulta precios o despliega los beneficios de los seguros, esto es COMPORTAMIENTO DE COMPRA NATURAL.
   EJEMPLO: El usuario visita /seguros/mascotas, luego /seguros/mascotas/gnp, luego /mascotas/paquetes, luego /mascotas/detalles → Está comparando opciones antes de decidir.
   EJEMPLO: Un usuario de Desktop navega por 17 páginas revisando perfil, seguros, FAQs y promos → Está explorando el catálogo.
   CÓMO DECIDIR: Solo es fricción si hay (a) más de 8 clicks repetidos en el MISMO elemento sin respuesta, (b) rage clicks evidentes, o (c) abandono abrupto después de intentar interactuar con un elemento roto. Si el usuario simplemente navega entre diferentes URLs y secciones → Es exploración saludable.

9. **Umbral de dead clicks — 8+ para fricción real**:
   Se requiere un patrón de MÁS DE 8 intentos repetidos sobre el MISMO elemento o zona interactiva sin respuesta para clasificar como fricción real. Menos de 8 intentos pueden ser exploración natural.
   EJEMPLO: 5 dead clicks distribuidos en 3 páginas diferentes durante 4 minutos → Exploración, NO fricción.
   EJEMPLO: 12 dead clicks concentrados en el botón "PAGAR" en 30 segundos → SÍ es fricción crítica.
   CÓMO DECIDIR: Cuenta los frictionEvents del tipo "dead click". Si son menos de 8, o están distribuidos en múltiples páginas/elementos → Probablemente es exploración. Si son 8+ concentrados en la misma zona → Es fricción real. Aplica este criterio especialmente en Mascotas y Autos donde los usuarios exploran más.

10. **Artefactos de grabación de Mouseflow ≠ errores del sitio**:
    Mouseflow tiene limitaciones de grabación que pueden generar: espacios en blanco, carga lenta al inicio de la reproducción, formularios <iframe> que no se renderizan, y contenido dinámico que aparece vacío.
    EJEMPLO: La captura muestra un área en blanco donde debería estar el formulario de cotización → Puede ser un iframe que Mouseflow no capturó, NO necesariamente un error del sitio.
    EJEMPLO: Los primeros 2-3 segundos de la grabación muestran pantalla vacía → Es el tiempo de carga de Mouseflow, no del sitio.
    CÓMO DECIDIR: Si la captura muestra espacios en blanco o elementos sin contenido, incluye SIEMPRE el disclaimer: "Los espacios en blanco o elementos no renderizados podrían ser artefactos de la grabación de Mouseflow, no necesariamente errores del sitio." Si la sesión es muy corta (menos de 5 segundos) y solo hay pantalla vacía → Probablemente artefacto de grabación.

11. **Re-login forzado post-registro ES fricción CRÍTICA (reportar con prioridad alta)**:
    Si el usuario completa un registro exitoso o un opt-in, pero la app le obliga a volver a iniciar sesión inmediatamente después, esto SÍ es una fricción CRÍTICA. También aplica cuando recupera su contraseña pero la app cierra su sesión.
    EJEMPLO: El usuario completa registro en /app/gracias_registro → la app lo redirige a /app/login y le pide usuario y contraseña de nuevo → FRICCIÓN CRÍTICA.
    EJEMPLO: El usuario usa "Olvidé mi contraseña", recibe el correo, cambia la contraseña, pero la app cierra la sesión y pide login otra vez → FRICCIÓN CRÍTICA.
    CÓMO DECIDIR: Revisa las URLs visitadas en la metadata. Si ves la secuencia registro → login → login (o recuperar-contraseña → login) → Clasifica como fricción crítica, confidence alta. Esto causa abandono inmediato porque el usuario siente que "el sistema no funciona".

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
        Producto: g.producto || row.Producto,
        Plataforma: g.plataforma || row.Plataforma,
        SO: g.so || row.SO,
        Etapa: g.etapa || row.Etapa,
        "Tipo de fricción": g.tipoFriccion || row["Tipo de fricción"],
        Detalles: g.detalles || row.Detalles,
        "Visual Summary": g.visualSummary || (visualInsight?.visualSummary || ''),
        Confidence: g.confidence || (visualInsight?.confidence || 'media'),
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
