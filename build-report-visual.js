import { readFileSync, writeFileSync, existsSync } from 'fs';

const REPORT_FILE = 'report_rows.json';
const VISUAL_FILE = 'gemini_visual_results.json';
const OUTPUT_FILE = 'report_rows_enriched.json';

// --- 1. Validar archivos ---
if (!existsSync(REPORT_FILE)) {
  console.error(`Error: no existe ${REPORT_FILE}. Ejecuta primero: npm run build:report`);
  process.exit(1);
}

if (!existsSync(VISUAL_FILE)) {
  console.error(`Error: no existe ${VISUAL_FILE}. Ejecuta primero: npm run analyze:gemini:visual`);
  process.exit(1);
}

// --- 2. Cargar datos ---
const report = JSON.parse(readFileSync(REPORT_FILE, 'utf8'));
const rows = report.rows || [];

const visual = JSON.parse(readFileSync(VISUAL_FILE, 'utf8'));
const visualMap = new Map();

// Indexar resultados visuales por sessionId
for (const result of visual.results || []) {
  if (result.geminiOutput?.sessionId) {
    visualMap.set(result.geminiOutput.sessionId, result.geminiOutput);
  }
}

console.log('='.repeat(60));
console.log('Enriquecer Reporte con Análisis Visual');
console.log('='.repeat(60));
console.log(`Filas en reporte base: ${rows.length}`);
console.log(`Análisis visuales disponibles: ${visualMap.size}`);
console.log('');

// --- 3. Enriquecer filas ---
let enrichedCount = 0;
let unchangedCount = 0;

const enrichedRows = rows.map(row => {
  const sid = row.SessionId;
  const gemini = visualMap.get(sid);

  if (!gemini) {
    unchangedCount++;
    return row;
  }

  enrichedCount++;

  // Combinar Detalles (análisis metadata de Mouseflow) con el análisis visual de Gemini
  const metadataDetalles = row.Detalles || '';
  const visualAnalysis = gemini.visualSummary || gemini.detalles || '';
  
  let combinedDetalles = metadataDetalles;
  if (visualAnalysis && visualAnalysis.trim().length > 0 && visualAnalysis !== 'No hubo evidencia visual disponible; análisis basado en metadata de Mouseflow.') {
    combinedDetalles = `${metadataDetalles}\n\n[Análisis Visual Gemini]: ${visualAnalysis}`;
  }

  return {
    ...row,
    // Conservamos las columnas de metadata estrictamente calculadas desde Mouseflow
    // Producto, Plataforma, SO, Etapa, y Tipo de fricción NO se sobrescriben con los datos de Gemini
    Detalles: combinedDetalles,
  };
});

// --- 4. Guardar reporte enriquecido ---
const output = {
  generatedAt: new Date().toISOString(),
  sourceFile: REPORT_FILE,
  visualFile: VISUAL_FILE,
  totalRows: enrichedRows.length,
  enriched: enrichedCount,
  unchanged: unchangedCount,
  rows: enrichedRows,
};

writeFileSync(OUTPUT_FILE, JSON.stringify(output, null, 2));

// --- 5. Resumen ---
console.log('Filas enriquecidas:', enrichedCount);
console.log('Filas sin cambio:', unchangedCount);
console.log(`Guardado en: ${OUTPUT_FILE}`);

// --- 6. Mostrar diff de las filas enriquecidas ---
if (enrichedCount > 0) {
  console.log('\nCambios aplicados:');
  console.log('-'.repeat(60));
  for (const row of enrichedRows) {
    if (visualMap.has(row.SessionId)) {
      console.log(`\nSession: ${row.SessionId}`);
      console.log(`  Producto:       ${row.Producto} (Estricto de Mouseflow)`);
      console.log(`  TipoFricción:   ${row['Tipo de fricción']} (Estricto de Mouseflow)`);
      console.log(`  Detalles:       Enriquecido con descripción visual de Gemini.`);
    }
  }
}

console.log('\n' + '='.repeat(60));
