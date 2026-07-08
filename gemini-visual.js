import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { GoogleGenAI } from '@google/genai';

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
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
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

Reglas:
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
- Si no hay evidencia visual clara, usar "No concluyente" y confidence "baja".`;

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
        const waitMs = Math.min(1000 * Math.pow(2, attempt - 1), 8000);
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
const results = [];
const errors = [];

console.log('='.repeat(60));
console.log('Mouseflow UX Analyzer - Análisis Visual con Gemini');
console.log('='.repeat(60));
console.log('Capturas totales:', validCaptures.length);
console.log('Capturas a procesar:', capturesToProcess.length);
console.log('Modelo:', GEMINI_MODEL);
console.log('Límite:', limitRaw);
console.log('');

for (let i = 0; i < capturesToProcess.length; i++) {
  const capture = capturesToProcess[i];
  const sid = capture.sessionId;

  process.stdout.write(`[${i + 1}/${capturesToProcess.length}] ${sid}... `);

  const result = await analyzeWithRetry(capture);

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

  // Pausa entre capturas para evitar rate limits
  if (i < capturesToProcess.length - 1) {
    await new Promise(r => setTimeout(r, 800));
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
