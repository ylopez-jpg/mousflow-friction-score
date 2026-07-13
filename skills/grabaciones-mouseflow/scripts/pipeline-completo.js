import { spawn } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import dotenv from 'dotenv';

dotenv.config();

// ─── Configuración ────────────────────────────────────────────────
const NODE_TLS_REJECT_UNAUTHORIZED = '0'; // Workaround para certificado SSL
const PIPELINE_DIR = '.';

// ─── Parsear argumento --date ─────────────────────────────────────
const args = process.argv.slice(2);
const dateArg = args.find(a => a.startsWith('--date='));
const dateIdx = args.indexOf('--date');
const dateValue = dateArg ? dateArg.split('=')[1] : (dateIdx !== -1 ? args[dateIdx + 1] : null);
const dateFlag = dateValue ? ['--date', dateValue] : [];

// ─── Utilidad: ejecutar script Node.js ────────────────────────────
function runStep(name, scriptPath, extraArgs = []) {
  return new Promise((resolve, reject) => {
    console.log(`\n${'─'.repeat(60)}`);
    console.log(`Paso: ${name}`);
    console.log(`${'─'.repeat(60)}`);

    const startTime = Date.now();
    const env = { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED };
    const proc = spawn('node', [scriptPath, ...extraArgs], {
      stdio: 'inherit',
      shell: false,
      env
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

// ─── Pipeline principal ──────────────────────────────────────────
async function main() {
  const pipelineStart = Date.now();
  const results = [];

  console.log('='.repeat(60));
  console.log('Mouseflow UX Analyzer - Pipeline Completo del Skill');
  console.log('='.repeat(60));
  console.log('Fecha del reporte:', dateValue || 'hoy (default)');
  console.log('');

  try {
    // ── Paso 1: Fetch Mouseflow (día anterior) ──
    results.push({ step: 'Fetch Mouseflow', ...(await runStep('Fetch Mouseflow', 'mouseflow.js', dateFlag)) });

    // ── Paso 2: Filter Friction ──
    results.push({ step: 'Filter Friction', ...(await runStep('Filter Friction', 'filter-friction.js')) });

    // ── Paso 3: Build Report (metadata-only) ──
    results.push({ step: 'Build Report', ...(await runStep('Build Report', 'build-report.js')) });

    // ── Paso 4: Export to Google Sheets ──
    const reportFile = existsSync('report_rows_enriched.json')
      ? 'report_rows_enriched.json'
      : 'report_rows.json';
    results.push({ step: 'Export to Sheets', ...(await runStep('Export to Sheets', 'google-sheets.js', [reportFile])) });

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
    const status = r.success ? (r.skipped ? '⏭️ SKIPPED' : '✅ OK') : '�� FAIL';
    const extra = r.error ? ` (${r.error.substring(0, 50)})` : (r.duration ? ` (${r.duration}s)` : '');
    console.log(`  ${status} ${r.step}${extra}`);
  }

  console.log('\n' + '='.repeat(60));
}

main().catch(err => {
  console.error('Error fatal:', err.message);
  process.exit(1);
});
