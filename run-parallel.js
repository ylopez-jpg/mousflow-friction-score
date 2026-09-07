import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { spawn } from 'child_process';
import { v2 as cloudinary } from 'cloudinary';
import { join } from 'path';

dotenv.config();

const SOURCE_FILE = 'last_sessions.json';
const OUTPUT_FILE = 'gemini_results.json';
const CONCURRENCY_LIMIT = 5;
const CACHE_FILE = 'capturas/cloudinary_cache.json';

// --- 1. Configurar Cloudinary ---
cloudinary.config({ 
  cloud_name: 'dr1jstrji', 
  api_key: '433954449526367', 
  api_secret: '3KcxPSykboMoSojVKrMjYyeR-Pk' 
});

function loadCloudinaryCache() {
  if (existsSync(CACHE_FILE)) {
    try {
      return JSON.parse(readFileSync(CACHE_FILE, 'utf8'));
    } catch {}
  }
  return {};
}

function saveCloudinaryCache(cache) {
  mkdirSync('capturas', { recursive: true });
  writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
}

async function uploadCollageToCloudinary(sessionId) {
  const filePath = `capturas/${sessionId}_recording_collage.png`;
  if (!existsSync(filePath)) {
    return null;
  }
  try {
    const res = await cloudinary.uploader.upload(filePath, {
      folder: "mouseflow_friction_poc",
      public_id: `collage_${sessionId}`,
      quality: "auto",
      fetch_format: "auto"
    });
    return res.secure_url;
  } catch (err) {
    console.error(`      [Cloudinary] Error al subir collage ${sessionId}:`, err.message);
    return null;
  }
}

// --- 2. Validar AnythingLLM Config ---
const ANYTHINGLLM_API_KEY = process.env.ANYTHINGLLM_API_KEY || '529PZY2-3GJMYHE-HREN6HC-1WG6ZFR';
const ANYTHINGLLM_WORKSPACE = process.env.ANYTHINGLLM_WORKSPACE || 'mousflow-friction-score-poc';

// --- Utilidad para ejecutar scripts del pipeline ---
function runStep(command, args = []) {
  return new Promise((resolve) => {
    const proc = spawn('node', [command, ...args], { stdio: 'inherit' });
    proc.on('close', (code) => {
      resolve(code === 0);
    });
  });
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

// --- Prompt base ---
const SYSTEM_PROMPT = `Eres un analista experto en UX, CRO y comportamiento de usuarios.
Analiza esta metadata de Mouseflow de forma ingeniosa para deducir problemas de usabilidad reales.
No tienes video ni screenshots disponibles.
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
  "visualSummary": "Análisis inteligente basado en secuencia de clics, duración de página y eventos de fricción de Mouseflow.",
  "confidence": "",
  "evidence": []
}

Reglas:
- Para inferir producto, analiza las URLs visitadas y elige el producto que aparezca en la mayoría de ellas (Vida, Mascotas, Moto, Autos, Proteccion Celular, Seguro Medico, Ciclistas, No identificado).
- plataforma debe ser: Desktop, Movil o No identificado.
- etapa debe ser: Antes de registro, Después de registro o No identificado.
- tipoFriccion debe ser uno de: Mouse out, Reintento, Retroceso, Abandono, Scroll excesivo, Dead click, Error visual, Formulario confuso, No concluyente.
- detalles máximo 20 palabras. Explica de forma concisa y útil qué impidió la conversión del usuario.
- confidence debe ser: alta, media o baja.
- evidence debe contener señales concretas usadas (URLs específicas, eventos, tags, score, o tiempos).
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

async function analyzeSession(session, index, total) {
  const sid = session.sessionId || `idx-${index}`;
  const url = `https://anythingllm.poweredbywoow.com/api/v1/workspace/${ANYTHINGLLM_WORKSPACE}/chat`;

  // Obtener URL de Cloudinary de la caché de forma rápida
  const cache = loadCloudinaryCache();
  const visualUrl = cache[sid] || '';

  const prompt = SYSTEM_PROMPT + '\n\n' + buildUserPrompt(session);

  console.log(`[START] [${index + 1}/${total}] Procesando sesión ${sid} en paralelo...`);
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
      const errText = await res.text();
      console.log(`[ERROR] [${index + 1}/${total}] Sesión ${sid} falló después de ${elapsed}s: HTTP ${res.status}`);
      return { success: false, sessionId: sid, error: `AnythingLLM HTTP ${res.status}: ${errText}` };
    }

    const data = await res.json();
    const text = data.textResponse || '';
    const parsed = extractJson(text);

    if (!parsed) {
      console.log(`[WARN] [${index + 1}/${total}] Sesión ${sid} completada en ${elapsed}s pero el output no es JSON válido.`);
      return { success: false, sessionId: sid, error: 'Output no es JSON válido', rawText: text };
    }

    // Inyectar URL de Cloudinary si está disponible
    if (visualUrl) {
      parsed.visualSummaryUrl = visualUrl;
    }

    console.log(`[SUCCESS] [${index + 1}/${total}] Sesión ${sid} completada exitosamente en ${elapsed}s.`);
    return { success: true, sessionId: sid, geminiOutput: parsed, rawText: text };

  } catch (err) {
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`[ERROR] [${index + 1}/${total}] Sesión ${sid} falló después de ${elapsed}s: ${err.message}`);
    return { success: false, sessionId: sid, error: err.message };
  }
}

async function main() {
  const globalStart = Date.now();
  console.log('============================================================');
  console.log('Mouseflow UX Analyzer - Pipeline Paralelo Inteligente (POC)');
  console.log('============================================================\n');

  // Paso 1: Copiar archivos base si no existen (ya no sobreescribimos si existe raw semanal)
  if (!existsSync('mouseflow_sessions_raw.json') && existsSync('mouseflow_raw_only.json')) {
    console.log('[Paso 1/5] Preparando archivo de sesiones raw...');
    writeFileSync('mouseflow_sessions_raw.json', readFileSync('mouseflow_raw_only.json'));
  }

  // Paso 2: Filtrar sesiones con fricción
  console.log('\n[Paso 2/5] Ejecutando filtro de fricción (limit=10)...');
  const filterSuccess = await runStep('filter-friction.js', ['--limit=10']);
  if (!filterSuccess) {
    console.error('Error al ejecutar filter-friction.js');
    process.exit(1);
  }

  // Leer sesiones filtradas
  const data = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
  const sessions = data.sessions || [];
  if (sessions.length === 0) {
    console.error('No hay sesiones para procesar.');
    process.exit(1);
  }

  // Paso 2.5: Intentar capturar pantallas usando cookies existentes (Saltado porque ya se capturaron)
  console.log('\n[Paso 2.5/5] Saltando captura de pantallas (los collages ya existen)...');
  // await runStep('capture-screenshots.js');

  // Paso 2.8: Sincronizar capturas con Cloudinary y guardar en caché
  console.log('\n[Paso 2.8/5] Sincronizando capturas con Cloudinary...');
  const cache = loadCloudinaryCache();
  for (const s of sessions) {
    const sid = s.sessionId || s.id;
    if (!cache[sid]) {
      const url = await uploadCollageToCloudinary(sid);
      if (url) {
        cache[sid] = url;
        console.log(`      [Cloudinary] Collage de sesión ${sid} subido: ${url}`);
      }
    } else {
      console.log(`      [Cloudinary] Collage de sesión ${sid} ya en caché: ${cache[sid]}`);
    }
  }
  saveCloudinaryCache(cache);

  // Paso 3: Procesar en paralelo con límite de concurrencia
  console.log(`\n[Paso 3/5] Iniciando análisis paralelo con concurrencia máxima de ${CONCURRENCY_LIMIT}...`);
  const rawResults = await mapConcurrent(sessions, CONCURRENCY_LIMIT, (s) => 
    analyzeSession(s, sessions.indexOf(s), sessions.length)
  );

  const results = rawResults.filter(r => r.success);
  const errors = rawResults.filter(r => !r.success);

  // Guardar resultados en formato compatible
  const output = {
    generatedAt: new Date().toISOString(),
    model: 'anythingllm-openai-parallel',
    totalRead: sessions.length,
    processed: results.length,
    errors: errors.length,
    results,
    errorLog: errors
  };
  writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2));

  // Paso 4: Construir reporte final
  console.log('\n[Paso 4/5] Compilando reporte de filas de usabilidad...');
  const reportSuccess = await runStep('build-report.js');
  if (!reportSuccess) {
    console.error('Error al ejecutar build-report.js');
    process.exit(1);
  }

  // Paso 5: Consolidar análisis detallados
  console.log('\n[Paso 5/5] Consolidando análisis UX y sugerencias accionables...');
  const consolidateSuccess = await runStep('analyze-consolidated-anythingllm.js');
  if (!consolidateSuccess) {
    console.error('Error al ejecutar analyze-consolidated-anythingllm.js');
    process.exit(1);
  }

  const globalElapsed = ((Date.now() - globalStart) / 1000).toFixed(1);
  console.log('\n============================================================');
  console.log('Pipeline Paralelo Completado');
  console.log('============================================================');
  console.log(`Tiempo total: ${globalElapsed}s`);
  console.log(`Exitosos (Enriquecidos):  ${results.length}/${sessions.length}`);
  console.log(`Fallidos:                 ${errors.length}`);
  console.log('Reporte enriquecido final: report_rows_enriched.json\n');
}

main().catch(err => {
  console.error('Error fatal en pipeline:', err.message);
  process.exit(1);
});
