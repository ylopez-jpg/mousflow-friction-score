import { readFileSync, writeFileSync } from 'fs';
import * as XLSX from 'xlsx';

const SOURCE_FILE = 'report_rows.json';
const DESKTOP = process.env.USERPROFILE || process.env.HOME;

// --- 1. Leer reporte ---
let rawInput;
try {
  rawInput = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
} catch (err) {
  console.error('Error al leer report_rows.json:', err.message);
  process.exit(1);
}

const rows = rawInput.rows || [];
if (rows.length === 0) {
  console.error('No hay filas para exportar.');
  process.exit(1);
}

// --- 2. Generar Excel (.xlsx) ---
const worksheet = XLSX.utils.json_to_sheet(rows);

// Ajustar anchos de columna
const colWidths = [
  { wch: 12 },  // Fecha
  { wch: 20 },  // Producto
  { wch: 12 },  // Plataforma
  { wch: 12 },  // SO
  { wch: 20 },  // Etapa
  { wch: 10 },  // # pages
  { wch: 18 },  // Tipo de fricción
  { wch: 60 },  // Detalles
  { wch: 35 },  // SessionId
  { wch: 80 },  // RecordingUrl
  { wch: 14 },  // FrictionScore
  { wch: 60 },  // VisualSummary
  { wch: 12 },  // Confidence
];
worksheet['!cols'] = colWidths;

const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook, worksheet, 'Reporte Fricción');

const excelPath = `${DESKTOP}/Desktop/Mouseflow_Reporte_Friccion.xlsx`;
XLSX.writeFile(workbook, excelPath);

// --- 3. Generar HTML para PDF ---
const htmlContent = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>Mouseflow Reporte de Fricción</title>
<style>
  body { font-family: Arial, sans-serif; margin: 40px; color: #333; }
  h1 { color: #1a73e8; border-bottom: 3px solid #1a73e8; padding-bottom: 10px; }
  .meta { color: #666; margin-bottom: 20px; font-size: 14px; }
  table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 12px; }
  th { background: #1a73e8; color: white; padding: 10px; text-align: left; font-weight: bold; }
  td { padding: 8px 10px; border-bottom: 1px solid #ddd; vertical-align: top; }
  tr:nth-child(even) { background: #f8f9fa; }
  tr:hover { background: #e8f0fe; }
  .score { font-weight: bold; }
  .score-high { color: #d93025; }
  .score-medium { color: #f9ab00; }
  .score-low { color: #188038; }
  .confidence-alta { color: #188038; font-weight: bold; }
  .confidence-media { color: #f9ab00; font-weight: bold; }
  .confidence-baja { color: #d93025; font-weight: bold; }
  .url { color: #1a73e8; word-break: break-all; }
  .footer { margin-top: 30px; text-align: center; color: #666; font-size: 12px; border-top: 1px solid #ddd; padding-top: 15px; }
</style>
</head>
<body>
<h1>Mouseflow UX Analyzer - Reporte de Fricción</h1>
<div class="meta">
  <strong>Fecha de generación:</strong> ${new Date().toLocaleString('es-MX')}<br>
  <strong>Período analizado:</strong> ${rows[0]?.Fecha || 'N/A'}<br>
  <strong>Total sesiones con fricción alta:</strong> ${rows.length}<br>
  <strong>Fuente:</strong> Mouseflow API
</div>

<table>
<thead>
<tr>
  <th>Fecha</th>
  <th>Producto</th>
  <th>Plataforma</th>
  <th>SO</th>
  <th>Etapa</th>
  <th># Páginas</th>
  <th>Tipo de Fricción</th>
  <th>Detalles</th>
  <th>Session ID</th>
  <th>Recording URL</th>
  <th>Score</th>
  <th>Visual Summary</th>
  <th>Confidence</th>
</tr>
</thead>
<tbody>
${rows.map(r => {
  const scoreClass = r.FrictionScore >= 4 ? 'score-high' : (r.FrictionScore >= 2 ? 'score-medium' : 'score-low');
  const confClass = `confidence-${r.Confidence || 'baja'}`;
  return `<tr>
    <td>${r.Fecha || ''}</td>
    <td>${r.Producto || ''}</td>
    <td>${r.Plataforma || ''}</td>
    <td>${r.SO || ''}</td>
    <td>${r.Etapa || ''}</td>
    <td>${r['# pages'] ?? 0}</td>
    <td>${r['Tipo de fricción'] || ''}</td>
    <td>${r.Detalles || ''}</td>
    <td><code>${r.SessionId || ''}</code></td>
    <td class="url">${r.RecordingUrl || ''}</td>
    <td class="score ${scoreClass}">${r.FrictionScore ?? 0}</td>
    <td>${r.VisualSummary || ''}</td>
    <td class="${confClass}">${r.Confidence || ''}</td>
  </tr>`;
}).join('')}
</tbody>
</table>

<div class="footer">
  Generado por Mouseflow Friction Score Analyzer | WOOW
</div>

<script>
  // Auto-print dialog for PDF generation
  window.onload = function() {
    console.log('Presiona Ctrl+P para guardar como PDF');
  };
</script>
</body>
</html>`;

const htmlPath = `${DESKTOP}/Desktop/Mouseflow_Reporte_Friccion.html`;
writeFileSync(htmlPath, htmlContent);

// --- 4. Resumen ---
console.log('========================================');
console.log('Mouseflow UX Analyzer - Export Preview');
console.log('========================================\n');
console.log('Archivos generados:');
console.log('  Excel:  ' + excelPath);
console.log('  HTML:   ' + htmlPath);
console.log('\nPara guardar como PDF:');
console.log('  1. Abre el archivo HTML en navegador');
console.log('  2. Presiona Ctrl+P');
console.log('  3. Selecciona "Guardar como PDF"');
console.log('\nFilas exportadas:', rows.length);
console.log('\nVista previa de productos:');
const products = [...new Set(rows.map(r => r.Producto))];
products.forEach(p => {
  const count = rows.filter(r => r.Producto === p).length;
  console.log(`  - ${p}: ${count} sesión${count !== 1 ? 'es' : ''}`);
});
