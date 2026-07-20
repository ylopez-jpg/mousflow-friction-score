import dotenv from 'dotenv';
import { readFileSync, writeFileSync } from 'fs';

dotenv.config();

const SOURCE_FILE = 'last_sessions.json';
const OUTPUT_FILE = 'gemini_results.json';

// --- 1. Validar AnythingLLM Config ---
const ANYTHINGLLM_API_KEY = process.env.ANYTHINGLLM_API_KEY || '529PZY2-3GJMYHE-HREN6HC-1WG6ZFR';
const ANYTHINGLLM_WORKSPACE = process.env.ANYTHINGLLM_WORKSPACE || 'mousflow-friction-score-poc';

if (!ANYTHINGLLM_API_KEY) {
  console.error('Error: ANYTHINGLLM_API_KEY no está configurada.');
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

// --- 3. Límite de procesamiento ---
const limitRaw = process.env.GEMINI_TEST_LIMIT || '10';
const limit = limitRaw.toLowerCase() === 'all' ? Infinity : parseInt(limitRaw, 10);
const sessionsToProcess = limitRaw.toLowerCase() === 'all'
  ? allSessions
  : allSessions.slice(0, limit);

// --- 4. Prompt base ---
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

// --- 5. Parsear respuesta ---
function extractJson(text) {
  if (!text) return null;

  const codeBlockMatch = text.match(/```json\s*([\s\S]*?)\s*```/);
  if (codeBlockMatch) {
    try {
      return JSON.parse(codeBlockMatch[1].trim());
    } catch {
      // fall through
    }
  }

  const genericBlockMatch = text.match(/```\s*([\s\S]*?)\s*```/);
  if (genericBlockMatch) {
    try {
      return JSON.parse(genericBlockMatch[1].trim());
    } catch {
      // fall through
    }
  }

  try {
    return JSON.parse(text.trim());
  } catch {
    return null;
  }
}

// --- 6. Llamada a AnythingLLM ---
async function analyzeWithAnythingLLM(session, sid) {
  const url = `https://anythingllm.poweredbywoow.com/api/v1/workspace/${ANYTHINGLLM_WORKSPACE}/chat`;
  const prompt = SYSTEM_PROMPT + '\n\n' + buildUserPrompt(session);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${ANYTHINGLLM_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: prompt,
        mode: 'chat'
      })
    });

    if (!res.ok) {
      const errorText = await res.text();
      return { success: false, error: `AnythingLLM HTTP ${res.status}: ${errorText}` };
    }

    const data = await res.json();
    const text = data.textResponse || '';
    const parsed = extractJson(text);

    if (!parsed) {
      return { success: false, error: 'Respuesta no es JSON válido', rawText: text.substring(0, 300) };
    }

    return { success: true, geminiOutput: parsed, rawText: text };

  } catch (err) {
    return { success: false, error: err.message };
  }
}

// --- 7. Procesar cada sesión ---
async function main() {
  console.log('========================================');
  console.log('Mouseflow UX Analyzer - AnythingLLM API');
  console.log('========================================\n');
  console.log('Sesiones leídas:', allSessions.length);
  console.log('Sesiones a procesar:', sessionsToProcess.length);
  console.log('Workspace:', ANYTHINGLLM_WORKSPACE);

  const results = [];
  const errors = [];

  for (let i = 0; i < sessionsToProcess.length; i++) {
    const session = sessionsToProcess[i];
    const sid = session.sessionId || `idx-${i}`;

    process.stdout.write(`Procesando ${i + 1}/${sessionsToProcess.length} (${sid})... `);

    const result = await analyzeWithAnythingLLM(session, sid);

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

    // Pequeña pausa
    await new Promise(r => setTimeout(r, 500));
  }

  // --- 8. Guardar resultados ---
  const output = {
    generatedAt: new Date().toISOString(),
    model: 'anythingllm-openai',
    totalRead: allSessions.length,
    processed: results.length,
    errors: errors.length,
    results,
    errorLog: errors
  };

  writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2));

  console.log('\n========================================');
  console.log('Resumen');
  console.log('========================================');
  console.log('Procesadas exitosamente:', results.length);
  console.log('Errores:', errors.length);
  console.log(`Guardado en: ${OUTPUT_FILE}`);
}

main().catch(err => {
  console.error('\nError fatal:', err.message);
  process.exit(1);
});
