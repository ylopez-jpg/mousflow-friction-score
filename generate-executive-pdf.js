// generate-executive-pdf.js
// Genera un PDF ejecutivo con las sesiones de fricción (13-17 julio 2026).
// Diseño tipo Google Sheet + capturas de pantalla de cada sesión.

import { chromium } from 'playwright';
import { readFileSync, writeFileSync, existsSync, statSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const REPORT_PATH = join(__dirname, 'report_rows_enriched.json');
const CAPTURAS_DIR = join(__dirname, 'capturas');
const HTML_PATH = join(__dirname, 'report-temp.html');
const PDF_PATH = join(__dirname, 'Mouseflow_Friccion_Reporte.pdf');

// -------- Helpers --------
const escapeHtml = (s) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function findCaptureForSession(sessionId) {
  if (!sessionId) return null;
  const prefix = sessionId.substring(0, 32);
  const expected = `${prefix}_recording_collage.png`;
  const fullPath = join(CAPTURAS_DIR, expected);
  if (existsSync(fullPath)) return fullPath;
  // Búsqueda difusa por prefijo
  try {
    const files = require('fs').readdirSync(CAPTURAS_DIR);
    const match = files.find((f) => f.startsWith(prefix) && f.endsWith('.png'));
    return match ? join(CAPTURAS_DIR, match) : null;
  } catch { return null; }
}

const report = JSON.parse(readFileSync(REPORT_PATH, 'utf8'));
const rows = report.rows || [];

// -------- Métricas agregadas --------
const totalSessions = rows.length;
const byProduct = {}, byOS = {}, byPlatform = {}, byCampaign = {}, byFriction = {};
let totalFrictionScore = 0, totalPages = 0, totalEngagement = 0, highFriction = 0;
const dateCount = {};

rows.forEach((r) => {
  byProduct[r.Producto] = (byProduct[r.Producto] || 0) + 1;
  byOS[r.SO] = (byOS[r.SO] || 0) + 1;
  byPlatform[r.Plataforma] = (byPlatform[r.Plataforma] || 0) + 1;
  byCampaign[r.Campaña] = (byCampaign[r.Campaña] || 0) + 1;
  byFriction[r['Tipo de fricción']] = (byFriction[r['Tipo de fricción']] || 0) + 1;
  totalFrictionScore += Number(r.FrictionScore || 0);
  totalPages += Number(r['# pages'] || 0);
  totalEngagement += Number(r['Tiempo real'] || 0);
  if (Number(r.FrictionScore) >= 5) highFriction++;
  dateCount[r.Fecha] = (dateCount[r.Fecha] || 0) + 1;
});

const avgFriction = (totalFrictionScore / totalSessions).toFixed(1);
const avgPages = (totalPages / totalSessions).toFixed(1);
const avgEngagement = Math.round(totalEngagement / totalSessions);
const highFrictionPct = Math.round((highFriction / totalSessions) * 100);
const sortedProducts = Object.entries(byProduct).sort((a, b) => b[1] - a[1]);
const sortedDates = Object.keys(dateCount).sort();

// Mapear SessionId → fila para agrupar correctamente
const sessionLookup = {};
rows.forEach((r) => { if (r.SessionId) sessionLookup[r.SessionId] = r; });

// -------- HTML tipo Google Sheet --------
const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>Reporte Mouseflow Friction 13-17 Julio 2026</title>
<style>
  /* ============================================
     DISEÑO TIPO GOOGLE SHEETS
     ============================================ */
  @page {
    size: A4 landscape;
    margin: 12mm 10mm 12mm 10mm;
  }

  :root {
    --grid-color: #c7c7c7;
    --header-bg: #f8f9fa;
    --header-text: #202124;
    --row-alt: #f8f9fa;
    --row-base: #ffffff;
    --selected: #feefc3;
    --border-strong: #80868b;
    --link-blue: #1a73e8;
    --green: #137333;
    --amber: #b06000;
    --red: #c5221f;
    --red-bg: #fce8e6;
    --amber-bg: #fef7e0;
    --green-bg: #e6f4ea;
    --blue-bg: #e8f0fe;
    --gray-bg: #f1f3f4;
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0;
    font-family: 'Arial', 'Helvetica', sans-serif;
    font-size: 9pt;
    line-height: 1.35;
    color: #202124;
    background: #ffffff;
  }

  /* ============ TÍTULO DEL DOCUMENTO ============ */
  .doc-header {
    display: flex; align-items: center; justify-content: space-between;
    border-bottom: 1pt solid var(--border-strong);
    padding-bottom: 4mm; margin-bottom: 5mm;
  }
  .doc-title {
    display: flex; align-items: center; gap: 3mm;
  }
  .doc-title-icon {
    width: 12mm; height: 12mm;
    background: #0f9d58; border-radius: 2mm;
    display: flex; align-items: center; justify-content: center;
    color: white; font-size: 16pt; font-weight: 700;
  }
  .doc-title-text h1 {
    font-size: 14pt; font-weight: 700; margin: 0; color: #202124;
  }
  .doc-title-text p {
    font-size: 8pt; margin: 1mm 0 0 0; color: #5f6368;
  }
  .doc-meta {
    font-size: 8pt; color: #5f6368; text-align: right;
  }

  /* ============ BARRA DE FILTROS (estilo Sheets) ============ */
  .filter-bar {
    background: var(--gray-bg);
    border: 0.5pt solid var(--grid-color);
    border-bottom: none;
    padding: 2mm 3mm;
    font-size: 8pt;
    color: #5f6368;
    display: flex; gap: 8mm; align-items: center;
  }
  .filter-bar strong { color: #202124; }

  /* ============ FILA DE HEADERS (estilo Sheets) ============ */
  .sheets-grid {
    width: 100%;
    border-collapse: collapse;
    border: 0.5pt solid var(--border-strong);
    table-layout: fixed;
  }
  .sheets-grid th {
    background: var(--header-bg);
    color: var(--header-text);
    font-size: 8pt;
    font-weight: 700;
    text-align: left;
    padding: 2mm 2.5mm;
    border-right: 0.5pt solid var(--grid-color);
    border-bottom: 0.8pt solid var(--border-strong);
    position: relative;
    white-space: nowrap;
  }
  .sheets-grid th:last-child { border-right: none; }
  .sheets-grid th .col-letter {
    position: absolute; top: 0.5mm; right: 1mm;
    font-size: 6pt; color: #80868b; font-weight: 400;
  }
  .sheets-grid td {
    padding: 1.8mm 2.5mm;
    border-right: 0.5pt solid var(--grid-color);
    border-bottom: 0.5pt solid var(--grid-color);
    font-size: 8pt;
    vertical-align: top;
    word-wrap: break-word;
    overflow-wrap: break-word;
  }
  .sheets-grid td:last-child { border-right: none; }
  .sheets-grid tr:nth-child(even) td { background: var(--row-alt); }
  .sheets-grid tr:nth-child(odd) td { background: var(--row-base); }
  .sheets-grid .row-num {
    background: var(--header-bg);
    color: #5f6368;
    text-align: center;
    font-size: 7pt;
    font-weight: 600;
    width: 7mm;
    border-right: 0.8pt solid var(--border-strong);
  }
  .sheets-grid tr:nth-child(even) .row-num { background: #f1f3f4; }
  .col-num { width: 7mm; }
  .col-fecha { width: 18mm; }
  .col-prod { width: 18mm; }
  .col-plat { width: 13mm; }
  .col-so { width: 10mm; }
  .col-etapa { width: 22mm; }
  .col-pages { width: 10mm; }
  .col-fric { width: 22mm; }
  .col-orig { width: 14mm; }
  .col-camp { width: 25mm; }
  .col-time { width: 11mm; }
  .col-fscore { width: 12mm; }
  .col-acc { width: 14mm; }

  /* ============ PÍLDORAS ESTILO SHEETS ============ */
  .pill {
    display: inline-block;
    padding: 0.8mm 2.5mm;
    border-radius: 8mm;
    font-size: 7pt;
    font-weight: 600;
    white-space: nowrap;
    border: 0.3pt solid transparent;
  }
  .pill-mobile { background: var(--blue-bg); color: #1967d2; }
  .pill-desktop { background: #e0f2f1; color: #00796b; }
  .pill-red { background: var(--red-bg); color: var(--red); }
  .pill-amber { background: var(--amber-bg); color: var(--amber); }
  .pill-green { background: var(--green-bg); color: var(--green); }
  .pill-gray { background: #f1f3f4; color: #5f6368; }
  .pill-blue { background: var(--blue-bg); color: #1967d2; }

  .friction-cell {
    display: inline-block;
    padding: 0.5mm 2mm;
    border-radius: 1.5mm;
    font-weight: 700;
    font-size: 8pt;
    min-width: 8mm; text-align: center;
  }
  .fric-low { background: var(--green-bg); color: var(--green); }
  .fric-mid { background: var(--amber-bg); color: var(--amber); }
  .fric-high { background: #fce8e6; color: #c5221f; }
  .fric-crit { background: #c5221f; color: white; }

  .link { color: var(--link-blue); text-decoration: none; font-size: 7pt; }

  /* ============ SECCIONES / SEPARADORES ============ */
  .section-break { page-break-before: always; }

  .stats-bar {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 0;
    border: 0.5pt solid var(--border-strong);
    margin-bottom: 5mm;
  }
  .stat-cell {
    border-right: 0.5pt solid var(--grid-color);
    padding: 3mm 4mm;
    text-align: left;
  }
  .stat-cell:last-child { border-right: none; }
  .stat-cell .label {
    font-size: 7.5pt; color: #5f6368; text-transform: uppercase;
    letter-spacing: 0.4pt; font-weight: 600; margin-bottom: 1.5mm;
  }
  .stat-cell .value {
    font-size: 18pt; font-weight: 700; color: #202124; line-height: 1;
  }
  .stat-cell .sub {
    font-size: 7pt; color: #5f6368; margin-top: 1mm;
  }

  /* ============ SECCIÓN DE SESIÓN INDIVIDUAL ============ */
  .session-block {
    /* Cada sesión ocupa exactamente una página (A4 landscape) */
    height: 187mm; /* A4 landscape útil: 210 - 12*2 = 186mm, +1mm margen */
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    border: 0.5pt solid var(--border-strong);
    margin-bottom: 0;
    background: white;
    page-break-after: always;
    page-break-inside: avoid;
  }
  .session-block:last-of-type { page-break-after: auto; }
  .session-block-header {
    background: #f8f9fa;
    border-bottom: 0.5pt solid var(--border-strong);
    padding: 2.5mm 3mm;
    display: flex; align-items: center; justify-content: space-between;
  }
  .session-block-header .left {
    display: flex; align-items: center; gap: 3mm;
  }
  .session-cell-num {
    background: #0f9d58; color: white;
    width: 7mm; height: 7mm; border-radius: 1mm;
    display: flex; align-items: center; justify-content: center;
    font-weight: 700; font-size: 8pt;
  }
  .session-block-header h2 {
    font-size: 11pt; font-weight: 700; margin: 0; color: #202124;
  }
  .session-block-header .date {
    font-size: 8pt; color: #5f6368; margin-top: 0.5mm;
  }
  .session-content {
    display: grid;
    grid-template-columns: 45% 55%;
    gap: 0;
  }
  .session-left {
    padding: 3mm;
    border-right: 0.5pt solid var(--grid-color);
  }
  .session-right {
    padding: 3mm;
  }
  .capture-img {
    width: 100%;
    border: 0.5pt solid var(--grid-color);
    border-radius: 1.5mm;
    background: #f1f3f4;
  }
  .capture-empty {
    background: #f8f9fa;
    border: 0.5pt dashed var(--grid-color);
    padding: 8mm 2mm;
    text-align: center;
    color: #5f6368;
    font-size: 8pt;
    border-radius: 1.5mm;
  }
  .meta-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 1.5mm 3mm;
    margin-bottom: 3mm;
    font-size: 8pt;
  }
  .meta-grid .label {
    color: #5f6368; font-weight: 600; text-transform: uppercase;
    font-size: 7pt; letter-spacing: 0.3pt;
  }
  .meta-grid .value { color: #202124; font-weight: 500; }
  .analysis-section {
    margin-top: 2.5mm;
    padding-top: 2.5mm;
    border-top: 0.5pt solid var(--grid-color);
  }
  .analysis-section h4 {
    font-size: 8pt; text-transform: uppercase; letter-spacing: 0.4pt;
    color: #5f6368; margin: 0 0 1.5mm 0; font-weight: 700;
  }
  .analysis-section p {
    margin: 0 0 2mm 0; font-size: 8pt; line-height: 1.4;
    color: #3c4043;
  }
  .recording-link {
    margin-top: 2mm; font-size: 7.5pt;
    color: var(--link-blue); text-decoration: none;
    display: inline-block;
  }

  .footer {
    text-align: center; font-size: 7.5pt; color: #5f6368;
    border-top: 0.5pt solid var(--grid-color);
    padding-top: 3mm; margin-top: 6mm;
  }
</style>
</head>
<body>

<!-- ============ PORTADA: TABLA RESUMEN ESTILO SHEETS ============ -->
<div class="doc-header">
  <div class="doc-title">
    <div class="doc-title-icon">📊</div>
    <div class="doc-title-text">
      <h1>Mouseflow · Reporte de Fricción UX</h1>
      <p>Periodo: 13 – 17 de julio, 2026 · woowtodobien.com</p>
    </div>
  </div>
  <div class="doc-meta">
    <div><strong>${new Date().toLocaleDateString('es-MX', { year: 'numeric', month: 'long', day: 'numeric' })}</strong></div>
    <div>${totalSessions} sesiones analizadas</div>
    <div>Generado por Mouseflow Friction Analyzer</div>
  </div>
</div>

<div class="stats-bar">
  <div class="stat-cell">
    <div class="label">Sesiones</div>
    <div class="value">${totalSessions}</div>
    <div class="sub">5 días · 3/día</div>
  </div>
  <div class="stat-cell">
    <div class="label">Fricción prom.</div>
    <div class="value">${avgFriction}</div>
    <div class="sub">${highFrictionPct}% con score ≥ 5</div>
  </div>
  <div class="stat-cell">
    <div class="label">% Móvil</div>
    <div class="value">${Math.round(((byPlatform['Movil'] || 0) / totalSessions) * 100)}%</div>
    <div class="sub">${(byPlatform['Movil'] || 0)} de ${totalSessions}</div>
  </div>
  <div class="stat-cell">
    <div class="label">Páginas prom.</div>
    <div class="value">${avgPages}</div>
    <div class="sub">Engagement: ${avgEngagement}s</div>
  </div>
  <div class="stat-cell">
    <div class="label">Tipo principal</div>
    <div class="value" style="font-size: 13pt;">Dead click</div>
    <div class="sub">${byFriction['Dead click'] || 0} sesiones (${Math.round(((byFriction['Dead click'] || 0) / totalSessions) * 100)}%)</div>
  </div>
</div>

<div class="filter-bar">
  <span><strong>Filtros activos:</strong></span>
  <span>📅 ${sortedDates[0]} → ${sortedDates[sortedDates.length - 1]}</span>
  <span>🚦 Fricción ≥ 1</span>
  <span>🖥️ Plataformas: ${Object.keys(byPlatform).join(', ')}</span>
  <span>📱 SO: ${Object.keys(byOS).join(', ')}</span>
</div>

<table class="sheets-grid">
  <colgroup>
    <col class="col-num" />
    <col class="col-fecha" />
    <col class="col-prod" />
    <col class="col-plat" />
    <col class="col-so" />
    <col class="col-etapa" />
    <col class="col-pages" />
    <col class="col-fric" />
    <col class="col-orig" />
    <col class="col-camp" />
    <col class="col-time" />
    <col class="col-fscore" />
    <col class="col-acc" />
  </colgroup>
  <thead>
    <tr>
      <th class="row-num"></th>
      <th>Fecha <span class="col-letter">A</span></th>
      <th>Producto <span class="col-letter">B</span></th>
      <th>Plataforma <span class="col-letter">C</span></th>
      <th>SO <span class="col-letter">D</span></th>
      <th>Etapa <span class="col-letter">E</span></th>
      <th># Páginas <span class="col-letter">F</span></th>
      <th>Tipo de fricción <span class="col-letter">G</span></th>
      <th>Origen <span class="col-letter">H</span></th>
      <th>Campaña <span class="col-letter">I</span></th>
      <th>Tiempo (s) <span class="col-letter">J</span></th>
      <th>Friction Score <span class="col-letter">K</span></th>
      <th>Grabación <span class="col-letter">L</span></th>
    </tr>
  </thead>
  <tbody>
    ${rows.map((r, idx) => {
      const fricClass = r.FrictionScore >= 7 ? 'fric-crit'
        : r.FrictionScore >= 5 ? 'fric-high'
        : r.FrictionScore >= 3 ? 'fric-mid'
        : 'fric-low';
      const platformPill = r.Plataforma === 'Movil' ? 'pill-mobile' : 'pill-desktop';
      const stepPill = r.Etapa === 'Después de registro' ? 'pill-amber' : 'pill-blue';
      const origPill = r.Origen === 'Search' ? 'pill-blue'
        : r.Origen === 'Social' ? 'pill-green'
        : r.Origen === 'Direct' ? 'pill-gray'
        : 'pill-gray';
      return `
      <tr>
        <td class="row-num">${idx + 1}</td>
        <td>${escapeHtml(r.Fecha)}</td>
        <td><strong>${escapeHtml(r.Producto)}</strong></td>
        <td><span class="pill ${platformPill}">${escapeHtml(r.Plataforma)}</span></td>
        <td>${escapeHtml(r.SO)}</td>
        <td><span class="pill ${stepPill}">${escapeHtml(r.Etapa)}</span></td>
        <td style="text-align: center;">${r['# pages']}</td>
        <td>${escapeHtml(r['Tipo de fricción'])}</td>
        <td><span class="pill ${origPill}">${escapeHtml(r.Origen)}</span></td>
        <td>${escapeHtml(r.Campaña)}</td>
        <td style="text-align: right;">${r['Tiempo real']}</td>
        <td style="text-align: center;"><span class="friction-cell ${fricClass}">${r.FrictionScore}</span></td>
        <td><a class="link" href="${escapeHtml(r.RecordingUrl)}">Ver ▶</a></td>
      </tr>`;
    }).join('')}
  </tbody>
</table>

<div class="footer">
  Mouseflow Friction Analyzer · Reporte generado con Gemini 3.1 Flash Lite · Hoja 1 de 2
</div>

<!-- ============ PÁGINA 2: DETALLE POR SESIÓN CON CAPTURAS ============ -->
<div class="section-break"></div>

<div class="doc-header">
  <div class="doc-title">
    <div class="doc-title-icon">📷</div>
    <div class="doc-title-text">
      <h1>Detalle visual por sesión</h1>
      <p>Capturas de pantalla + análisis completo de fricción</p>
    </div>
  </div>
  <div class="doc-meta">
    <div><strong>${totalSessions} sesiones</strong></div>
    <div>Capturas con Playwright + Mouseflow Replayer</div>
  </div>
</div>

${rows.map((r, idx) => {
  const sessionId = r.SessionId || r.sessionId || '';
  const capturePath = findCaptureForSession(sessionId);
  const captureExists = !!capturePath;
  const captureDataUri = captureExists
    ? 'data:image/png;base64,' + readFileSync(capturePath).toString('base64')
    : null;
  const platformPill = r.Plataforma === 'Movil' ? 'pill-mobile' : 'pill-desktop';
  const stepPill = r.Etapa === 'Después de registro' ? 'pill-amber' : 'pill-blue';
  const fricClass = r.FrictionScore >= 7 ? 'fric-crit'
    : r.FrictionScore >= 5 ? 'fric-high'
    : r.FrictionScore >= 3 ? 'fric-mid'
    : 'fric-low';

  return `
  <div class="session-block">
    <div class="session-block-header">
      <div class="left">
        <div class="session-cell-num">${idx + 1}</div>
        <div>
          <h2>${escapeHtml(r.Producto)} — ${escapeHtml(r['Tipo de fricción'])}</h2>
          <div class="date">${escapeHtml(r.Fecha)} · ID: ${escapeHtml(sessionId.substring(0, 16))}…</div>
        </div>
      </div>
      <div>
        <span class="friction-cell ${fricClass}">Fricción ${r.FrictionScore}</span>
      </div>
    </div>

    <div class="session-content">
      <div class="session-left">
        ${captureDataUri
          ? `<img class="capture-img" src="${captureDataUri}" alt="Captura sesión ${sessionId}" />`
          : `<div class="capture-empty">📷 Captura no disponible para esta sesión</div>`
        }
        <div style="text-align: center; margin-top: 2mm; font-size: 7pt; color: #5f6368;">
          ${captureExists ? '3 frames capturados · 3856x800px' : 'Sin evidencia visual'}
        </div>
      </div>

      <div class="session-right">
        <div class="meta-grid">
          <div><div class="label">Plataforma</div><div class="value"><span class="pill ${platformPill}">${escapeHtml(r.Plataforma)}</span></div></div>
          <div><div class="label">SO</div><div class="value">${escapeHtml(r.SO)}</div></div>
          <div><div class="label">Etapa</div><div class="value"><span class="pill ${stepPill}">${escapeHtml(r.Etapa)}</span></div></div>
          <div><div class="label"># Páginas</div><div class="value">${r['# pages']}</div></div>
          <div><div class="label">Tiempo real</div><div class="value">${r['Tiempo real']}s</div></div>
          <div><div class="label">Origen</div><div class="value">${escapeHtml(r.Origen)}</div></div>
        </div>

        <div class="analysis-section">
          <h4>Campaña</h4>
          <p>${escapeHtml(r.Campaña)}</p>
        </div>

        <div class="analysis-section">
          <h4>Análisis de fricción</h4>
          <p>${escapeHtml(r.Detalles || '').replace(/\n/g, '</p><p>')}</p>
        </div>

        <div class="analysis-section">
          <h4>Resumen visual (Gemini AI)</h4>
          <p>${escapeHtml(r.VisualSummary || 'Sin análisis visual disponible')}</p>
        </div>

        <a class="recording-link" href="${escapeHtml(r.RecordingUrl)}">▶ Ver grabación completa en Mouseflow</a>
      </div>
    </div>
  </div>`;
}).join('')}

<div class="footer">
  Mouseflow Friction Analyzer · Reporte generado con Gemini 3.1 Flash Lite · Hoja 2 de 2
</div>

</body>
</html>`;

writeFileSync(HTML_PATH, html, 'utf8');
console.log('HTML generado:', HTML_PATH);
console.log('Tamaño HTML:', statSync(HTML_PATH).size, 'bytes');

// Generar PDF con Playwright
const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
await page.goto('file://' + HTML_PATH.replace(/\\/g, '/'), { waitUntil: 'networkidle' });
await page.pdf({
  path: PDF_PATH,
  format: 'A4',
  landscape: true,
  printBackground: true,
  margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' },
});

await browser.close();

const pdfSize = statSync(PDF_PATH).size;
console.log('✅ PDF generado correctamente:');
console.log('   ' + PDF_PATH);
console.log('   Tamaño:', (pdfSize / 1024).toFixed(1), 'KB');
