import dotenv from 'dotenv';
import { readFileSync, writeFileSync } from 'fs';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const SOURCE_FILE = 'last_sessions.json';
const OUTPUT_FILE = 'gemini_results.json';

// --- 1. Validar GEMINI_API_KEY ---
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY || GEMINI_API_KEY.trim().length === 0) {
  console.error('Error: GEMINI_API_KEY no está configurada en .env');
  console.error('Agrega: GEMINI_API_KEY=tu-api-key');
  process.exit(1);
}

// --- 2. Leer sesiones ---
let rawInput;
try {
  rawInput = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
} catch (err) {
  if (err.code === 'ENOENT') {
    console.error(`Error: no existe ${SOURCE_FILE}. Ejecuta primero: npm run filter:friction`);
  } else {
    console.error('Error al leer el archivo:', err.message);
  }
  process.exit(1);
}

function extractSessions(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input;
  for (const key of ['sessions', 'data', 'recordings']) {
    if (Array.isArray(input[key])) return input[key];
  }
  return [];
}

const allSessions = extractSessions(rawInput);

if (allSessions.length === 0) {
  console.error('Error: no se detectaron sesiones en el archivo fuente.');
  process.exit(1);
}

// --- 3. Determinar límite de procesamiento ---
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const limitRaw = process.env.GEMINI_TEST_LIMIT || '3';
const limit = limitRaw.toLowerCase() === 'all' ? Infinity : parseInt(limitRaw, 10);
const sessionsToProcess = limitRaw.toLowerCase() === 'all'
  ? allSessions
  : allSessions.slice(0, limit);

// --- 4. Inicializar Gemini ---
const genAI = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

// --- 5. Prompt base ---
const SYSTEM_PROMPT = `Eres un analista experto en UX, CRO y comportamiento de usuarios.
Analiza esta metadata de Mouseflow.
No tienes video ni screenshots todavía.
No inventes datos.
Responde en español.
Devuelve únicamente JSON válido con esta estructura:

{
  "sessionId": "",
  "producto": "",
  "plataforma": "",
  "so": "",
  "etapa": "",
  "tipoFriccion": "",
  "detalles": "",
  "visualSummary": "No hubo evidencia visual disponible; análisis basado en metadata de Mouseflow.",
  "confidence": "",
  "evidence": []
}

Reglas:
- Para inferir producto, analiza las URLs visitadas y elige el producto que aparezca en la mayoría de ellas. Los productos disponibles son: Vida, Mascotas, Moto, Autos, Proteccion Celular, Seguro Medico, Ciclistas, No identificado.
- plataforma debe ser: Desktop, Movil o No identificado.
- etapa debe ser: Antes de registro, Después de registro o No identificado.
- tipoFriccion debe ser uno de: Mouse out, Reintento, Retroceso, Abandono, Scroll excesivo, Dead click, Error visual, Formulario confuso, No concluyente.
- detalles máximo 20 palabras.
- confidence debe ser: alta, media o baja.
- evidence debe contener señales concretas usadas: URLs, eventos, tags o score.
- Si no hay evidencia suficiente, usar No concluyente y confidence baja.`;

function buildUserPrompt(session) {
  return `Analiza esta sesión de Mouseflow:

sessionId: ${session.sessionId || 'N/A'}
date: ${session.date || 'N/A'}
frictionScore: ${session.frictionScore ?? 'N/A'}
frictionLabel: ${session.frictionLabel || 'N/A'}
frictionEvents: ${JSON.stringify(session.frictionEvents || [])}
device: ${session.device || 'N/A'}
os: ${session.os || 'N/A'}
browser: ${session.browser || 'N/A'}
pagesCount: ${session.pagesCount ?? 'N/A'}
visitedUrls: ${JSON.stringify(session.visitedUrls || [])}
duration: ${session.duration ?? 'N/A'} ms
tags: ${JSON.stringify(session.tags || [])}

Devuelve solo el JSON.`;
}

// --- 6. Parsear respuesta de Gemini ---
function extractJson(text) {
  if (!text) return null;

  // Buscar bloque ```json ... ```
  const codeBlockMatch = text.match(/```json\s*([\s\S]*?)\s*```/);
  if (codeBlockMatch) {
    try {
      return JSON.parse(codeBlockMatch[1].trim());
    } catch {
      // fall through
    }
  }

  // Buscar bloque ``` ... ``` sin json
  const genericBlockMatch = text.match(/```\s*([\s\S]*?)\s*```/);
  if (genericBlockMatch) {
    try {
      return JSON.parse(genericBlockMatch[1].trim());
    } catch {
      // fall through
    }
  }

  // Intentar parsear todo el texto como JSON
  try {
    return JSON.parse(text.trim());
  } catch {
    return null;
  }
}

// --- Función con retry ---
async function analyzeWithRetry(session, sid, maxRetries = 3) {
  const delay = (ms) => new Promise(r => setTimeout(r, ms));

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await genAI.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          { role: 'user', parts: [{ text: SYSTEM_PROMPT + '\n\n' + buildUserPrompt(session) }] }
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
        const waitMs = Math.min(1000 * Math.pow(2, attempt - 1), 8000); // 1s, 2s, 4s, max 8s
        process.stdout.write(` retry ${attempt}/${maxRetries} en ${waitMs}ms... `);
        await delay(waitMs);
        continue;
      }

      return { success: false, error: msg };
    }
  }

  return { success: false, error: 'Máximo de reintentos alcanzado' };
}

// --- 7. Procesar cada sesión ---
const results = [];
const errors = [];

console.log('========================================');
console.log('Mouseflow UX Analyzer - Paso 9');
console.log('Análisis Gemini metadata-only');
console.log('========================================\n');
console.log('Sesiones leídas:', allSessions.length);
console.log('Sesiones a procesar:', sessionsToProcess.length);
console.log('Modelo:', GEMINI_MODEL);
console.log('Límite:', limitRaw);
console.log('Retries:', 3);
console.log('');

for (let i = 0; i < sessionsToProcess.length; i++) {
  const session = sessionsToProcess[i];
  const sid = session.sessionId || `idx-${i}`;

  process.stdout.write(`Procesando ${i + 1}/${sessionsToProcess.length} (${sid})... `);

  const result = await analyzeWithRetry(session, sid);

  if (result.success) {
    results.push({
      sessionId: sid,
      geminiOutput: result.geminiOutput,
      rawText: result.rawText,
      processedAt: new Date().toISOString()
    });
    process.stdout.write('OK\n');
  } else {
    errors.push({ sessionId: sid, error: result.error, rawText: result.rawText });
    process.stdout.write(`ERROR: ${result.error.substring(0, 80)}\n`);
  }

  // Pausa entre sesiones para evitar rate limits
  if (i < sessionsToProcess.length - 1) {
    await new Promise(r => setTimeout(r, 800));
  }
}

// --- 8. Guardar resultados ---
const output = {
  generatedAt: new Date().toISOString(),
  model: GEMINI_MODEL,
  totalRead: allSessions.length,
  processed: results.length,
  errors: errors.length,
  results,
  errorLog: errors
};

writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2));

// --- 9. Resumen ---
console.log('\n========================================');
console.log('Resumen');
console.log('========================================');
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
