import { readFileSync, writeFileSync } from 'fs';
import XLSX from 'xlsx';
import { chromium } from 'playwright';
import { exec } from 'child_process';

const INPUT_FILE = 'report_rows_enriched.json';
const XLSX_FILE = 'reporte_friccion_mouseflow.xlsx';
const PDF_FILE = 'reporte_friccion_mouseflow.pdf';

async function main() {
  console.log('============================================================');
  console.log('Exportador de Reportes: Excel (XLSX) y PDF');
  console.log('============================================================\n');

  // --- 1. Leer Reporte Enriquecido ---
  let reportData;
  try {
    reportData = JSON.parse(readFileSync(INPUT_FILE, 'utf8'));
  } catch (err) {
    console.error(`Error al leer ${INPUT_FILE}:`, err.message);
    process.exit(1);
  }

  const rows = reportData.rows || [];
  if (rows.length === 0) {
    console.error('No hay filas para exportar.');
    process.exit(1);
  }

  // --- 2. Generar archivo Excel (XLSX) ---
  console.log(`[1/3] Generando archivo Excel: ${XLSX_FILE}...`);
  // Modificar nombres de columnas para que se vean profesionales en el Excel
  const excelData = rows.map(r => ({
    'Fecha de Sesión': r.Fecha || 'N/A',
    'Producto': r.Producto || 'No identificado',
    'Plataforma': r.Plataforma || 'No identificada',
    'Sist. Operativo': r.SO || 'No identificado',
    'Etapa Funnel': r.Etapa || 'No identificada',
    'Páginas Visitadas': r['# pages'] ?? 0,
    'Tipo de Fricción': r['Tipo de fricción'] || 'No concluyente',
    'Origen Tráfico': r.Origen || 'Directo',
    'Campaña': r.Campaña || 'No identificada',
    'Tiempo Interacción (s)': r['Tiempo real'] ?? 0,
    'Detalle y Recomendaciones': r.Detalles || '',
    'Comentario Humano': r['Comentario Humano'] || '',
    'Puntaje Fricción': r.FrictionScore ?? 0,
    'Nivel Confianza': r.Confidence || 'baja',
    'Enlace Grabación': r.RecordingUrl || ''
  }));

  const worksheet = XLSX.utils.json_to_sheet(excelData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Análisis de Fricción');

  // Ajustar ancho de columnas básico
  const maxProps = [15, 12, 12, 12, 18, 15, 15, 15, 25, 20, 50, 15, 12, 30];
  worksheet['!cols'] = maxProps.map(w => ({ wch: w }));

  XLSX.writeFile(workbook, XLSX_FILE);
  console.log(' Excel generado correctamente.');

  // --- 3. Generar archivo PDF con Diseño Premium (Playwright) ---
  console.log(`[2/3] Creando plantilla HTML y generando PDF: ${PDF_FILE}...`);

  // Cálculos estadísticos para el reporte
  const total = rows.length;
  const avgScore = (rows.reduce((sum, r) => sum + (r.FrictionScore ?? 0), 0) / total).toFixed(1);
  const productsList = [...new Set(rows.map(r => r.Producto))].filter(p => p !== 'No identificado');
  const productsText = productsList.length > 0 ? productsList.join(', ') : 'Ninguno';

  // Generar HTML con Outfit y diseño premium (Soft Structuralism, bordes finos, acentos dorados)
  const htmlContent = `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Reporte de Fricción de Usabilidad - Mouseflow</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&display=swap');
    
    body {
      font-family: 'Outfit', sans-serif;
      margin: 0;
      padding: 40px;
      color: #1e293b;
      background-color: #ffffff;
      -webkit-print-color-adjust: exact;
    }

    .header-container {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 20px;
      margin-bottom: 30px;
    }

    .title-area h1 {
      margin: 0;
      font-size: 24px;
      font-weight: 700;
      color: #0f172a;
      letter-spacing: -0.5px;
    }

    .title-area p {
      margin: 5px 0 0 0;
      font-size: 14px;
      color: #64748b;
    }

    .logo-badge {
      background: linear-gradient(130deg, #e6c023 0%, #eeae27 100%);
      color: #0f172a;
      padding: 8px 16px;
      border-radius: 8px;
      font-weight: 600;
      font-size: 14px;
    }

    /* Bento Grid Metrics */
    .metrics-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 20px;
      margin-bottom: 30px;
    }

    .metric-card {
      background-color: #f8fafc;
      border: 1px solid #f1f5f9;
      border-radius: 12px;
      padding: 20px;
    }

    .metric-card .label {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #64748b;
      font-weight: 500;
      margin-bottom: 5px;
    }

    .metric-card .value {
      font-size: 28px;
      font-weight: 700;
      color: #0f172a;
    }

    .metric-card .subtext {
      font-size: 12px;
      color: #94a3b8;
      margin-top: 5px;
    }

    /* Table Styles */
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 20px;
      font-size: 12px;
    }

    th {
      background-color: #f8fafc;
      color: #475569;
      text-align: left;
      padding: 12px 14px;
      font-weight: 600;
      border-bottom: 2px solid #e2e8f0;
      text-transform: uppercase;
      font-size: 10px;
      letter-spacing: 0.5px;
    }

    td {
      padding: 14px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
      color: #334155;
      line-height: 1.5;
    }

    tr:nth-child(even) td {
      background-color: #fafbfd;
    }

    .badge {
      display: inline-block;
      padding: 3px 8px;
      border-radius: 4px;
      font-weight: 600;
      font-size: 10px;
      text-transform: uppercase;
    }

    .badge-friction-3 { background-color: #fee2e2; color: #991b1b; }
    .badge-friction-2 { background-color: #ffedd5; color: #9a3412; }
    .badge-friction-1 { background-color: #fef9c3; color: #854d0e; }
    .badge-friction-0 { background-color: #f0fdf4; color: #166534; }

    .badge-confidence-alta { background-color: #dcfce7; color: #166534; }
    .badge-confidence-media { background-color: #fef9c3; color: #854d0e; }
    .badge-confidence-baja { background-color: #fee2e2; color: #991b1b; }

    .details-box {
      font-size: 11px;
      white-space: pre-line;
      color: #334155;
    }

    .recording-link {
      color: #3b82f6;
      text-decoration: none;
      font-weight: 500;
    }

    .recording-link:hover {
      text-decoration: underline;
    }

    .page-break {
      page-break-before: always;
    }
  </style>
</head>
<body>

  <div class="header-container">
    <div class="title-area">
      <h1>Reporte de Fricción de Usabilidad</h1>
      <p>Análisis automatizado de grabaciones de Mouseflow a través de IA</p>
    </div>
    <div class="logo-badge">WOOW 3.0 / Promass Quantum</div>
  </div>

  <div class="metrics-grid">
    <div class="metric-card">
      <div class="label">Sesiones Analizadas</div>
      <div class="value">${total}</div>
      <div class="subtext">Grabaciones de alta fricción curadas</div>
    </div>
    <div class="metric-card">
      <div class="label">Friction Score Promedio</div>
      <div class="value">${avgScore} / 5</div>
      <div class="subtext">Nivel de insatisfacción promedio</div>
    </div>
    <div class="metric-card">
      <div class="label">Productos Afectados</div>
      <div class="value" style="font-size: 18px; padding-top: 10px; font-weight: 600;">${productsText}</div>
      <div class="subtext">Verticales de seguros con rebote</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width: 8%">Producto</th>
        <th style="width: 10%">Plataforma / SO</th>
        <th style="width: 10%">Etapa Funnel</th>
        <th style="width: 8%">Fricción / Conf.</th>
        <th style="width: 34%">Análisis UX Detallado (¿Qué pasó? / Hipótesis / Recomendación)</th>
        <th style="width: 15%">Comentario Humano</th>
        <th style="width: 10%">Evidencia Visual</th>
        <th style="width: 5%">Grabación</th>
      </tr>
    </thead>
    <tbody>
      ${rows.map(r => {
        const score = r.FrictionScore ?? 0;
        const confidence = r.Confidence || 'baja';
        const imgHtml = r.VisualSummaryUrl 
          ? `<img src="${r.VisualSummaryUrl}" style="width: 90px; border-radius: 4px; border: 1px solid #e2e8f0; margin-top: 4px;"/>`
          : `<span style="color: #94a3b8; font-style: italic; font-size: 9px;">Sin captura (esperando node save-session.js)</span>`;
        
        const humanCommentHtml = r['Comentario Humano']
          ? `<div style="font-size: 11px; font-weight: 500; color: #0f172a; border-left: 2px solid #eeae27; padding-left: 8px;">${r['Comentario Humano']}</div>`
          : `<span style="color: #cbd5e1; font-style: italic; font-size: 10px;">(Pendiente de comentario)</span>`;

        return `
      <tr>
        <td style="font-weight: 500; color: #0f172a;">${r.Producto || 'N/A'}</td>
        <td>
          <strong>${r.Plataforma || 'N/A'}</strong><br>
          <span style="color: #64748b; font-size: 10px;">${r.SO || 'N/A'}</span>
        </td>
        <td>
          <span style="font-size: 11px;">${r.Etapa || 'N/A'}</span><br>
          <span style="color: #94a3b8; font-size: 9px;">${r['# pages']} págs. / ${r['Tiempo real']}s</span>
        </td>
        <td>
          <span class="badge badge-friction-${score}">Fricción ${score}</span><br>
          <span class="badge badge-confidence-${confidence}" style="margin-top: 4px;">Conf. ${confidence}</span>
        </td>
        <td>
          <div class="details-box">${r.Detalles || 'No disponible'}</div>
        </td>
        <td>
          ${humanCommentHtml}
        </td>
        <td style="text-align: center; vertical-align: middle;">
          ${imgHtml}
        </td>
        <td>
          <a class="recording-link" href="${r.RecordingUrl || '#'}" target="_blank">Ver ↗</a>
        </td>
      </tr>
        `;
      }).join('')}
    </tbody>
  </table>

</body>
</html>
  `;

  // Lanzar navegador con Playwright local y generar el PDF
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  });
  const page = await browser.newPage();
  await page.setContent(htmlContent);
  await page.waitForLoadState('networkidle');

  // Imprimir a PDF en tamaño A4 con orientación horizontal para el formato de tabla
  await page.pdf({
    path: PDF_FILE,
    format: 'A4',
    landscape: true,
    printBackground: true,
    margin: { top: '20px', bottom: '20px', left: '20px', right: '20px' }
  });

  await browser.close();
  console.log(' PDF generado correctamente.');

  // --- 4. Abrir el PDF usando el comando del sistema macOS ---
  console.log(`\n[3/3] Abriendo el archivo PDF en el visualizador nativo...`);
  exec(`open "${PDF_FILE}"`, (err) => {
    if (err) {
      console.error('Error al abrir el PDF:', err.message);
    } else {
      console.log('¡PDF abierto con éxito!');
    }
  });

  console.log('\n============================================================');
  console.log('Exportación Completa Exitosamente');
  console.log('============================================================\n');
}

main().catch(err => {
  console.error('Error crítico:', err.message);
  process.exit(1);
});
