import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { GoogleGenAI } from '@google/genai';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
dotenv.config();

const META_FILE = 'capturas/capturas_metadata.json';
const OUTPUT_FILE = 'gemini_visual_results.json';

// --- 1. Validar GEMINI_API_KEY ---
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY || GEMINI_API_KEY.trim().length === 0) {
  console.error('Error: GEMINI_API_KEY no está configurada en .env');
  process.exit(1);
}

// --- 2. Leer metadata de capturas ---
if (!existsSync(META_FILE)) {
  console.error(`Error: no existe ${META_FILE}. Ejecuta primero: npm run capture:screenshots`);
  process.exit(1);
}

const meta = JSON.parse(readFileSync(META_FILE, 'utf8'));
const captures = meta.captures || [];

const validCaptures = captures.filter(c => !c.error && (c.screenshot || c.collagePath));
if (validCaptures.length === 0) {
  console.error('Error: no hay capturas válidas para analizar.');
  process.exit(1);
}

// --- 3. Determinar límite de procesamiento ---
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
const limitRaw = process.env.GEMINI_TEST_LIMIT || '3';
const limit = limitRaw.toLowerCase() === 'all' ? Infinity : parseInt(limitRaw, 10);
const capturesToProcess = limitRaw.toLowerCase() === 'all'
  ? validCaptures
  : validCaptures.slice(0, limit);

// --- 4. Inicializar Gemini ---
const genAI = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

// --- 5. Prompt base ---
const SYSTEM_PROMPT = `Eres un analista experto en UX, CRO y comportamiento de usuarios.
Analiza esta captura de pantalla de una página web junto con la metadata de la sesión de Mouseflow.

Responde en español.
Devuelve ÚNICAMENTE JSON válido con esta estructura:

{
  "sessionId": "",
  "producto": "",
  "plataforma": "",
  "so": "",
  "etapa": "",
  "tipoFriccion": "",
  "detalles": "",
  "visualSummary": "",
  "confidence": "",
  "evidence": []
}

Reglas generales:
- Analiza la captura de pantalla visualmente. Identifica problemas de UI/UX: elementos cortados, botones invisibles, formularios confusos, espacios en blanco, textos superpuestos, etc.
- Usa la metadata de Mouseflow (frictionScore, tags, frictionEvents) como contexto adicional.
- producto: infiere de la URL y el contenido visual. Opciones: Vida, Mascotas, Moto, Autos, Proteccion Celular, Seguro Medico, Ciclistas, No identificado.
- plataforma: Desktop, Movil o No identificado (según viewport de la captura).
- etapa: Antes de registro, Después de registro o No identificado.
- tipoFriccion: Mouse out, Reintento, Retroceso, Abandono, Scroll excesivo, Dead click, Error visual, Formulario confuso, No concluyente.
- detalles: máximo 20 palabras. Describe lo que ves en la captura + la metadata.
- visualSummary: describe específicamente qué problema visual detectaste en la captura de pantalla.
- confidence: alta, media o baja. Justifica con qué tan claro es el problema visual.
- evidence: señales concretas usadas (elementos visuales problemáticos, URLs, eventos, tags, score).
- Si no hay evidencia visual clara, usar "No concluyente" y confidence "baja".

CRITERIO WOOW v1 (APLICAR SIEMPRE — Reglas basadas en feedback humano real):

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
    CÓMO DECIDIR: Revisa las URLs visitadas en la metadata. Si ves la secuencia registro → login → login (o recuperar-contraseña → login) → Clasifica como fricción crítica, confidence alta. Esto causa abandono inmediato porque el usuario siente que "el sistema no funciona".`;

function buildUserPrompt(capture) {
  const events = capture.frictionEvents || [];
  const eventsText = events.map(e => {
    const type = typeof e === 'string' ? e : (e?.type || '');
    const page = typeof e === 'object' ? (e?.page || '') : '';
    return `- ${type}${page ? ` (${page})` : ''}`;
  }).join('\n');

  return `Analiza esta sesión de Mouseflow con su captura de pantalla:

SessionId: ${capture.sessionId}
URL: ${capture.url}
Device: ${capture.device}
OS: ${capture.os}
Browser: ${capture.browser}
Viewport: ${capture.viewport?.width}x${capture.viewport?.height}
PagesCount: ${capture.pagesCount}
FrictionScore: ${capture.frictionScore}
Tags: ${JSON.stringify(capture.tags)}
FrictionEvents:
${eventsText || 'Ninguno'}

Devuelve solo el JSON.`;
}

// --- 6. Parsear respuesta de Gemini ---
function extractJson(text) {
  if (!text) return null;

  const codeBlockMatch = text.match(/```json\s*([\s\S]*?)\s*```/);
  if (codeBlockMatch) {
    try { return JSON.parse(codeBlockMatch[1].trim()); } catch { /* fall through */ }
  }

  const genericBlockMatch = text.match(/```\s*([\s\S]*?)\s*```/);
  if (genericBlockMatch) {
    try { return JSON.parse(genericBlockMatch[1].trim()); } catch { /* fall through */ }
  }

  try { return JSON.parse(text.trim()); } catch { return null; }
}

// --- Función con retry ---
async function analyzeWithRetry(capture, maxRetries = 3) {
  const delay = (ms) => new Promise(r => setTimeout(r, ms));
  const sid = capture.sessionId;
  const screenshotPath = capture.collagePath || capture.screenshot;

  // Leer imagen como base64
  let imageBase64;
  try {
    const imageBuffer = readFileSync(screenshotPath);
    imageBase64 = imageBuffer.toString('base64');
  } catch (err) {
    return { success: false, error: `No se pudo leer la imagen: ${err.message}` };
  }

  const userPrompt = buildUserPrompt(capture);

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await genAI.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              { text: SYSTEM_PROMPT + '\n\n' + userPrompt },
              { inlineData: { mimeType: 'image/png', data: imageBase64 } }
            ]
          }
        ]
      });

      const text = response?.text || '';
      const parsed = extractJson(text);

      if (!parsed) {
        return { success: false, error: 'Respuesta no es JSON válido', rawText: text.substring(0, 300) };
      }

      return { success: true, geminiOutput: parsed, rawText: text };

    } catch (err) {
      const msg = err?.message || String(err);
      const isRetryable = msg.includes('503') || msg.includes('429') || msg.includes('high demand') || msg.includes('quota');

      if (isRetryable && attempt < maxRetries) {
        const waitMs = 5000 * attempt;
        process.stdout.write(` retry ${attempt}/${maxRetries} en ${waitMs}ms... `);
        await delay(waitMs);
        continue;
      }

      return { success: false, error: msg };
    }
  }

  return { success: false, error: 'Máximo de reintentos alcanzado' };
}

// --- 7. Procesar cada captura ---
let existingResults = [];
if (existsSync(OUTPUT_FILE)) {
  try {
    const prevData = JSON.parse(readFileSync(OUTPUT_FILE, 'utf8'));
    existingResults = prevData.results || [];
  } catch (e) {}
}

const results = [...existingResults];
const errors = [];

console.log('='.repeat(60));
console.log('Mouseflow UX Analyzer - Análisis Visual con Gemini');
console.log('='.repeat(60));
console.log('Capturas totales:', validCaptures.length);
console.log('Capturas a procesar:', capturesToProcess.length);
console.log('Previamente analizadas con éxito:', existingResults.length);
console.log('Modelo:', GEMINI_MODEL);
console.log('');

for (let i = 0; i < capturesToProcess.length; i++) {
  const capture = capturesToProcess[i];
  const sid = capture.sessionId;

  // Si ya se analizó con éxito previamente, reutilizar
  const alreadyDone = results.find(r => r.sessionId === sid && r.geminiOutput);
  if (alreadyDone) {
    console.log(`[${i + 1}/${capturesToProcess.length}] ${sid}... OK (Cache previo)`);
    continue;
  }

  process.stdout.write(`[${i + 1}/${capturesToProcess.length}] ${sid}... `);

  const result = await analyzeWithRetry(capture, 4);

  if (result.success) {
    results.push({
      sessionId: sid,
      geminiOutput: result.geminiOutput,
      rawText: result.rawText,
      screenshot: capture.collagePath || capture.screenshot,
      processedAt: new Date().toISOString()
    });
    process.stdout.write('OK\n');
  } else {
    errors.push({ sessionId: sid, error: result.error, rawText: result.rawText });
    process.stdout.write(`ERROR: ${result.error.substring(0, 80)}\n`);
  }

  // Pausa entre capturas para respetar rate limits de Gemini
  if (i < capturesToProcess.length - 1) {
    await new Promise(r => setTimeout(r, 4000));
  }
}

// --- 8. Guardar resultados ---
const output = {
  generatedAt: new Date().toISOString(),
  model: GEMINI_MODEL,
  totalCaptures: validCaptures.length,
  processed: results.length,
  errors: errors.length,
  results,
  errorLog: errors
};

writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2));

// --- 9. Resumen ---
console.log('\n' + '='.repeat(60));
console.log('Resumen');
console.log('='.repeat(60));
console.log('Procesadas exitosamente:', results.length);
console.log('Errores:', errors.length);
console.log(`Guardado en: ${OUTPUT_FILE}`);

if (results.length > 0) {
  console.log('\nPrimeros 3 resultados:');
  console.log(JSON.stringify(results.slice(0, 3).map(r => r.geminiOutput), null, 2));
}

if (errors.length > 0) {
  console.log('\nErrores encontrados:');
  for (const e of errors) {
    console.log(`  - ${e.sessionId}: ${e.error.substring(0, 100)}`);
  }
}
