/**
 * run-reanalysis-265.js
 *
 * Re-análisis completo de las sesiones del 13 al 17 de julio:
 *   - Usa la metadata ya existente en last_sessions.json
 *   - Re-hace capturas de pantalla con Playwright
 *   - Re-ejecuta el análisis visual con Gemini
 *   - Re-ejecuta el análisis consolidado (IA)
 *   - Exporta a Google Sheets a partir de la fila 265 (sin borrar nada)
 *
 * Uso:
 *   node run-reanalysis-265.js
 *   node run-reanalysis-265.js --skip-capture   (reusar capturas existentes)
 */

import dotenv from 'dotenv';
import { existsSync, readFileSync } from 'fs';
import { spawn } from 'child_process';

dotenv.config();

const args = process.argv.slice(2);
const skipCapture = args.includes('--skip-capture');

// ─── Configuración de fila de inicio ──────────────────────────────────────────
const START_ROW = 265;  // ← Fila donde empezarán las nuevas filas en Google Sheets

// ─── Colores de consola ────────────────────────────────────────────────────────
const BOLD  = '\x1b[1m';
const CYAN  = '\x1b[36m';
const GREEN = '\x1b[32m';
const YELLOW= '\x1b[33m';
const RED   = '\x1b[31m';
const RESET = '\x1b[0m';

function runStep(label, command, stepArgs = []) {
  return new Promise((resolve, reject) => {
    console.log(`\n${CYAN}${'─'.repeat(60)}${RESET}`);
    console.log(`${BOLD}▶  ${label}${RESET}`);
    console.log(`${CYAN}${'─'.repeat(60)}${RESET}`);

    const start = Date.now();
    const proc = spawn('node', [command, ...stepArgs], {
      stdio: 'inherit',
      shell: false,
      env: {
        ...process.env,
        // Inyectar la fila de inicio para el export de Sheets
        GOOGLE_SHEETS_START_ROW: String(START_ROW),
        GOOGLE_SHEETS_MODE:      'append'
      }
    });

    proc.on('close', (code) => {
      const secs = ((Date.now() - start) / 1000).toFixed(1);
      if (code === 0) {
        console.log(`\n${GREEN}✅  ${label} — completado en ${secs}s${RESET}`);
        resolve({ success: true });
      } else {
        console.log(`\n${RED}❌  ${label} — falló (código ${code}, ${secs}s)${RESET}`);
        reject(new Error(`${label} falló con código ${code}`));
      }
    });

    proc.on('error', (err) => {
      console.log(`\n${RED}❌  No se pudo ejecutar ${label}: ${err.message}${RESET}`);
      reject(err);
    });
  });
}

async function main() {
  console.log(`\n${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`${BOLD}  RE-ANÁLISIS JULIO 13-17 → GOOGLE SHEETS FILA ${START_ROW}${RESET}`);
  console.log(`${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`Capturas:  ${skipCapture ? YELLOW + 'OMITIR (usar existentes)' : GREEN + 'NUEVAS (Playwright)'}${RESET}`);
  console.log(`Fila destino en Sheets: ${BOLD}${START_ROW}${RESET}`);
  console.log('');

  // ── Verificar que existe la metadata ────────────────────────────────────────
  if (!existsSync('last_sessions.json')) {
    console.error(`${RED}[FATAL] No existe last_sessions.json.${RESET}`);
    console.error('Ejecuta primero: npm run step1:metadata o pipeline completo.');
    process.exit(1);
  }

  const sessions = JSON.parse(readFileSync('last_sessions.json', 'utf8'));
  const count = sessions?.sessions?.length ?? sessions?.sessionsKept ?? '?';
  console.log(`${GREEN}✓  last_sessions.json: ${count} sesiones encontradas (${sessions.sourceRange || ''})${RESET}`);
  console.log('');

  // ─────────────────────────────────────────────────────────────────────────────
  // PASO 1: Reconstruir el reporte base de metadata
  // ─────────────────────────────────────────────────────────────────────────────
  console.log(`\n${BOLD}══ PASO 1: REPORTE BASE (METADATA) ══${RESET}`);
  await runStep('Build Report Base', 'build-report.js');

  // ─────────────────────────────────────────────────────────────────────────────
  // PASO 2: Capturas de pantalla con Playwright
  // ─────────────────────────────────────────────────────────────────────────────
  console.log(`\n${BOLD}══ PASO 2: CAPTURAS DE PANTALLA ══${RESET}`);

  if (!skipCapture) {
    console.log(`${YELLOW}⚠  Asegúrate de que Chrome esté abierto en modo depuración (puerto 9222)${RESET}`);
    console.log(`${YELLOW}   Ejecuta: abrir-chrome-depuracion-simple.bat${RESET}\n`);
    try {
      await runStep('Capture Screenshots (Playwright)', 'capture-screenshots.js');
    } catch (err) {
      console.error(`\n${RED}[ERROR] Las capturas fallaron.${RESET}`);
      console.error('¿Tienes Chrome abierto con depuración en el puerto 9222?');
      console.error('Puedes continuar sin capturas con: --skip-capture');
      process.exit(1);
    }
  } else {
    console.log(`${YELLOW}  [INFO] --skip-capture activo. Usando capturas existentes.${RESET}`);
    if (!existsSync('capturas/capturas_metadata.json')) {
      console.warn(`${YELLOW}  [WARN] No hay capturas_metadata.json. El análisis visual puede fallar.${RESET}`);
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // PASO 3: Análisis visual con Gemini
  // ─────────────────────────────────────────────────────────────────────────────
  console.log(`\n${BOLD}══ PASO 3: ANÁLISIS VISUAL CON GEMINI ══${RESET}`);

  if (existsSync('capturas/capturas_metadata.json')) {
    try {
      process.env.GEMINI_TEST_LIMIT = 'all';
      await runStep('Gemini Visual Analysis', 'gemini-visual.js');
    } catch (err) {
      console.log(`${YELLOW}  [WARN] Análisis visual con Gemini falló. Continuando con metadata base...${RESET}`);
    }
  } else {
    console.log(`${YELLOW}  [INFO] No hay capturas disponibles. Omitiendo análisis visual.${RESET}`);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // PASO 4: Consolidación inteligente (IA) - cruza metadata + capturas
  // ─────────────────────────────────────────────────────────────────────────────
  console.log(`\n${BOLD}══ PASO 4: CONSOLIDACIÓN INTELIGENTE (IA) ══${RESET}`);

  let reportFile = 'report_rows.json';

  if (existsSync('gemini_visual_results.json')) {
    try {
      await runStep('Análisis Consolidado (IA)', 'analyze-consolidated.js');
      reportFile = 'report_rows_enriched.json';
      console.log(`${GREEN}✓  Usando reporte enriquecido: ${reportFile}${RESET}`);
    } catch (err) {
      console.log(`${YELLOW}  [WARN] Consolidación falló. Usando reporte base de metadata.${RESET}`);
    }
  } else {
    console.log(`${YELLOW}  [INFO] Sin resultados Gemini. Exportando reporte base de metadata.${RESET}`);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // PASO 5: Export a Google Sheets → fila 265
  // ─────────────────────────────────────────────────────────────────────────────
  console.log(`\n${BOLD}══ PASO 5: EXPORT A GOOGLE SHEETS (FILA ${START_ROW}) ══${RESET}`);
  console.log(`${CYAN}  Archivo: ${reportFile}${RESET}`);
  console.log(`${CYAN}  Fila de inicio: ${START_ROW}${RESET}`);
  console.log(`${CYAN}  Modo: APPEND (no borra datos existentes)${RESET}\n`);

  // Exportar con GOOGLE_SHEETS_START_ROW=265
  process.env.GOOGLE_SHEETS_START_ROW = String(START_ROW);
  process.env.GOOGLE_SHEETS_MODE = 'append';

  await runStep(`Export Google Sheets → fila ${START_ROW}`, 'google-sheets.js', [reportFile]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Resumen final
  // ─────────────────────────────────────────────────────────────────────────────
  console.log(`\n${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`${GREEN}${BOLD}  ✅  RE-ANÁLISIS COMPLETADO${RESET}`);
  console.log(`${BOLD}${'═'.repeat(60)}${RESET}`);
  console.log(`  Sesiones analizadas : ${count}`);
  console.log(`  Reporte exportado   : ${reportFile}`);
  console.log(`  Fila inicial Sheets : ${START_ROW}`);
  console.log(`  Filas escritas      : ${count} (${START_ROW} → ${parseInt(count) + START_ROW - 1})`);
  console.log('');
}

main().catch(err => {
  console.error(`\n${RED}[FATAL] Error en el pipeline:${RESET}`, err.message);
  process.exit(1);
});
