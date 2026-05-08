import { spawn } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import dotenv from 'dotenv';

dotenv.config();

// --- Parsear argumentos ---
const args = process.argv.slice(2);
const isFast = args.includes('--fast') || args.includes('-f');
const skipCapture = args.includes('--skip-capture') || args.includes('-s');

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
  if (skipCapture) console.log('Nota: Saltando capturas (--skip-capture)');
  console.log('');

  try {
    // ── Paso 1: Fetch Mouseflow ──
    results.push({ step: 'Fetch Mouseflow', ...(await runStep('Fetch Mouseflow', 'mouseflow.js')) });

    // ── Paso 2: Filter Friction ──
    results.push({ step: 'Filter Friction', ...(await runStep('Filter Friction', 'filter-friction.js')) });

    // ── Paso 3: Build Report (metadata-only) ──
    results.push({ step: 'Build Report', ...(await runStep('Build Report', 'build-report.js')) });

    // ── Paso 4: Capture Screenshots (si no es --fast) ──
    if (!isFast) {
      if (!skipCapture || !existsSync('capturas/capturas_metadata.json')) {
        try {
          results.push({ step: 'Capture Screenshots', ...(await runStep('Capture Screenshots', 'capture-screenshots.js')) });
        } catch (err) {
          console.log('  [WARN] Capturas fallaron, continuando sin análisis visual...');
          results.push({ step: 'Capture Screenshots', success: false, error: err.message });
        }
      } else {
        console.log(`\n${'─'.repeat(60)}`);
        console.log('Paso: Capture Screenshots (SALTADO - --skip-capture)');
        console.log(`${'─'.repeat(60)}`);
        results.push({ step: 'Capture Screenshots', success: true, skipped: true });
      }
    }

    // ── Paso 5: Gemini Visual (si no es --fast y existen capturas) ──
    if (!isFast && existsSync('capturas/capturas_metadata.json')) {
      try {
        results.push({ step: 'Gemini Visual', ...(await runStep('Gemini Visual', 'gemini-visual.js')) });
      } catch (err) {
        console.log('  [WARN] Gemini visual falló, continuando con reporte base...');
        results.push({ step: 'Gemini Visual', success: false, error: err.message });
      }
    }

    // ── Paso 6: Build Report Visual (si existe gemini_visual_results.json) ──
    let reportToExport = 'report_rows.json';
    if (!isFast && existsSync('gemini_visual_results.json')) {
      try {
        // Verificar que tenga resultados
        const visualResults = JSON.parse(readFileSync('gemini_visual_results.json', 'utf8'));
        if ((visualResults.results || []).length > 0) {
          results.push({ step: 'Build Report Visual', ...(await runStep('Build Report Visual', 'build-report-visual.js')) });
          reportToExport = 'report_rows_enriched.json';
        } else {
          console.log('  [INFO] Gemini visual sin resultados, usando reporte base.');
          results.push({ step: 'Build Report Visual', success: true, skipped: true, reason: 'Sin resultados de Gemini' });
        }
      } catch (err) {
        console.log('  [WARN] No se pudo enriquecer reporte, usando base...');
        results.push({ step: 'Build Report Visual', success: false, error: err.message });
      }
    }

    // ── Paso 7: Export to Sheets ──
    results.push({ step: 'Export to Sheets', ...(await runStep('Export to Sheets', 'google-sheets.js', [reportToExport])) });

    // ── Paso 8: Sync to General ──
    results.push({ step: 'Sync to General', ...(await runStep('Sync to General', 'sync-to-general.js')) });

  } catch (err) {
    console.error('\n[FATAL] Pipeline detenido:', err.message);
  }

  // ── Resumen ──
  const totalTime = ((Date.now() - pipelineStart) / 1000).toFixed(1);
  const ok = results.filter(r => r.success && !r.skipped).length;
  const skipped = results.filter(r => r.skipped).length;
  const failed = results.filter(r => !r.success).length;

  console.log('\n' + '='.repeat(60));
  console.log('Resumen del Pipeline');
  console.log('='.repeat(60));
  console.log(`Completados: ${ok} | Saltados: ${skipped} | Fallidos: ${failed}`);
  console.log(`Tiempo total: ${totalTime}s`);
  console.log('');

  for (const r of results) {
    const status = r.success ? (r.skipped ? '⏭️ SKIPPED' : '✅ OK') : '❌ FAIL';
    const extra = r.error ? ` (${r.error.substring(0, 50)})` : (r.duration ? ` (${r.duration}s)` : '');
    console.log(`  ${status} ${r.step}${extra}`);
  }

  console.log('\n' + '='.repeat(60));
}

main().catch(err => {
  console.error('Error fatal:', err.message);
  process.exit(1);
});
