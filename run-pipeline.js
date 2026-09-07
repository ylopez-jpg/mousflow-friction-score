import { spawn } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import dotenv from 'dotenv';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
dotenv.config();

// --- Parsear argumentos ---
const args = process.argv.slice(2);
const isFast = args.includes('--fast') || args.includes('-f');
const skipCapture = args.includes('--skip-capture') || args.includes('-s');
const useAgentBrowser = args.includes('--use-agent-browser') || args.includes('-ab');
const limitArg = args.find(a => a.startsWith('--limit='));
const filterLimit = limitArg || '';
const dateArg = args.find(a => a.startsWith('--date='));
const dateIdx = args.indexOf('--date');
const dateValue = dateArg ? dateArg.split('=')[1] : (dateIdx !== -1 ? args[dateIdx + 1] : null);
const dateFlag = dateValue ? ['--date', dateValue] : [];

// --- Utilidad para ejecutar un script Node.js ---
function runStep(name, command, args = []) {
  return new Promise((resolve, reject) => {
    console.log(`\n${'─'.repeat(60)}`);
    console.log(`Paso: ${name}`);
    console.log(`${'─'.repeat(60)}`);

    const startTime = Date.now();
    const proc = spawn('node', [command, ...args], {
      stdio: 'inherit',
      shell: false
    });

    proc.on('close', (code) => {
      const duration = ((Date.now() - startTime) / 1000).toFixed(1);
      if (code === 0) {
        console.log(`  [OK] ${name} completado en ${duration}s`);
        resolve({ success: true, duration });
      } else {
        console.log(`  [ERROR] ${name} falló con código ${code} (${duration}s)`);
        reject(new Error(`${name} falló con código ${code}`));
      }
    });

    proc.on('error', (err) => {
      console.log(`  [ERROR] No se pudo ejecutar ${name}: ${err.message}`);
      reject(err);
    });
  });
}

// --- Pipeline principal ---
async function main() {
  const pipelineStart = Date.now();
  const results = [];

  console.log('='.repeat(60));
  console.log('Mouseflow UX Analyzer - Pipeline Completo');
  console.log('='.repeat(60));
  console.log('Modo:', isFast ? 'RÁPIDO (sin capturas ni Gemini)' : 'COMPLETO (con análisis visual)');
  console.log('Motor de captura:', useAgentBrowser ? 'agent-browser (Vercel)' : 'playwright');
  console.log('Fecha:', dateValue || 'hoy (default)');
  if (skipCapture) console.log('Nota: Saltando capturas (--skip-capture)');
  if (filterLimit) console.log('Limite de sesiones:', filterLimit);
  console.log('');

  try {
    // =========================================================================
    // ── PASO 1: PROCESAMIENTO DE METADATA ──
    // =========================================================================
    console.log(`\n============================================================`);
    console.log(`PASO 1: PROCESAMIENTO DE METADATA`);
    console.log(`============================================================`);
    
    results.push({ step: 'Fetch Mouseflow', ...(await runStep('Fetch Mouseflow', 'mouseflow.js', dateFlag)) });
    results.push({ step: 'Filter Friction', ...(await runStep('Filter Friction', 'filter-friction.js', filterLimit ? [filterLimit] : [])) });
    results.push({ step: 'Build Report Metadata', ...(await runStep('Build Report Metadata', 'build-report.js')) });

    // =========================================================================
    // ── PASO 2: CAPTURAS Y ANÁLISIS VISUAL (GEMINI) ──
    // =========================================================================
    console.log(`\n============================================================`);
    console.log(`PASO 2: CAPTURAS Y ANÁLISIS VISUAL (GEMINI)`);
    console.log(`============================================================`);

    let visualCapturesExist = false;
    if (!isFast) {
      if (!skipCapture || !existsSync('capturas/capturas_metadata.json')) {
        try {
          const captureScript = useAgentBrowser ? 'capture-agent-browser.js' : 'capture-screenshots.js';
          const captureName = useAgentBrowser ? 'Capture Screenshots (agent-browser)' : 'Capture Screenshots';
          results.push({ step: captureName, ...(await runStep(captureName, captureScript)) });
        } catch (err) {
          console.error('  [ERROR] Las capturas de pantalla fallaron. Se detiene el pipeline.');
          throw err;
        }
      } else {
        console.log('  [INFO] Omitiendo captura de pantalla (--skip-capture activa)');
        results.push({ step: 'Capture Screenshots', success: true, skipped: true });
      }

      if (existsSync('capturas/capturas_metadata.json')) {
        try {
          results.push({ step: 'Gemini Visual Analysis', ...(await runStep('Gemini Visual Analysis', 'gemini-visual.js')) });
          visualCapturesExist = existsSync('gemini_visual_results.json');
        } catch (err) {
          console.error('  [ERROR] El análisis visual con Gemini falló. Se detiene el pipeline.');
          throw err;
        }
      }
    } else {
      console.log('  [INFO] Ejecución en modo FAST (omitido Paso 2 por instrucción explícita)');
      results.push({ step: 'Capture & Visual Analysis', success: true, skipped: true });
    }

    // =========================================================================
    // ── PASO 3: ANÁLISIS CONSOLIDADO (IA) Y EXPORTACIÓN ──
    // =========================================================================
    console.log(`\n============================================================`);
    console.log(`PASO 3: ANÁLISIS CONSOLIDADO Y EXPORTACIÓN`);
    console.log(`============================================================`);

    let reportToExport = 'report_rows.json';
    if (!isFast && visualCapturesExist) {
      try {
        const visualResults = JSON.parse(readFileSync('gemini_visual_results.json', 'utf8'));
        if ((visualResults.results || []).length > 0) {
          results.push({ step: 'Consolidación Inteligente (IA)', ...(await runStep('Consolidación Inteligente (IA)', 'analyze-consolidated.js')) });
          reportToExport = 'report_rows_enriched.json';
        } else {
          console.log('  [INFO] No hay resultados en gemini_visual_results.json, se usará el reporte de metadata.');
          results.push({ step: 'Consolidación Inteligente (IA)', success: true, skipped: true, reason: 'Sin resultados de Gemini' });
        }
      } catch (err) {
        console.log('  [WARN] Error al consolidar con IA, usando reporte base de metadata...');
        results.push({ step: 'Consolidación Inteligente (IA)', success: false, error: err.message });
      }
    } else {
      console.log('  [INFO] Omitiendo consolidación inteligente. Se exportará reporte base de metadata.');
    }

    // Exportar a Google Sheets
    results.push({ step: 'Export to Sheets', ...(await runStep('Export to Sheets', 'google-sheets.js', [reportToExport])) });

  } catch (err) {
    console.error('\n[FATAL] Pipeline detenido debido a un error crítico:', err.message);
  }

  // ── Resumen ──
  const totalTime = ((Date.now() - pipelineStart) / 1000).toFixed(1);
  const ok = results.filter(r => r.success && !r.skipped).length;
  const skipped = results.filter(r => r.skipped).length;
  const failed = results.filter(r => !r.success).length;

  console.log('\n' + '='.repeat(60));
  console.log('Resumen de Ejecución del Pipeline (3 Pasos)');
  console.log('='.repeat(60));
  console.log(`Completados: ${ok} | Saltados: ${skipped} | Fallidos: ${failed}`);
  console.log(`Tiempo total: ${totalTime}s`);
  console.log('');

  for (const r of results) {
    const status = r.success ? (r.skipped ? '⏭️ SALTADO' : '✅ OK') : '❌ ERROR';
    const extra = r.error ? ` (${r.error.substring(0, 50)})` : (r.duration ? ` (${r.duration}s)` : '');
    console.log(`  ${status} ${r.step}${extra}`);
  }

  console.log('\n' + '='.repeat(60));
}

main().catch(err => {
  console.error('Error fatal:', err.message);
  process.exit(1);
});
