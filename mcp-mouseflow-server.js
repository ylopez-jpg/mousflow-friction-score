#!/usr/bin/env node
import dotenv from 'dotenv';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { google } from 'googleapis';
import { normalizeMouseflowSessions } from './normalizeMouseflow.js';

dotenv.config();

// --- All logging must go to stderr ---
const log = (...args) => console.error('[MCP Mouseflow]', ...args);

// --- Mouseflow config ---
const API_URL = (process.env.MOUSEFLOW_API_URL || process.env.API_URL || '').replace(/\/$/, '');
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID || process.env.WEBSIDE_ID;
const EMAIL = process.env.MOUSEFLOW_EMAIL;
const API_KEY = process.env.MOUSEFLOW_API_KEY;
const basicAuth = EMAIL && API_KEY ? 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64') : null;

// --- Google Sheets config ---
const SPREADSHEET_ID = process.env.GOOGLE_SHEETS_ID;
const SHEET_NAME = process.env.GOOGLE_SHEETS_TAB || 'reporte_diario';

// --- Protocol helpers ---
function send(message) {
  const json = JSON.stringify(message);
  process.stdout.write(json + '\n');
}

function sendError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

// --- Tool definitions ---
const TOOLS = [
  {
    name: 'mouseflow_fetch_sessions',
    title: 'Fetch Mouseflow Sessions',
    description: 'Fetch raw session recordings from Mouseflow for a given date. Returns the raw API response.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Date in YYYY-MM-DD format. Defaults to yesterday if not provided.' },
        websiteId: { type: 'string', description: 'Optional override for MOUSEFLOW_WEBSITE_ID' }
      }
    }
  },
  {
    name: 'mouseflow_normalize_sessions',
    title: 'Normalize Mouseflow Sessions',
    description: 'Normalize raw Mouseflow sessions into clean objects with standardized fields.',
    inputSchema: {
      type: 'object',
      properties: {
        rawData: {
          type: 'object',
          description: 'Raw Mouseflow response object (array or wrapper like {recordings: [...]})'
        }
      },
      required: ['rawData']
    }
  },
  {
    name: 'mouseflow_filter_friction',
    title: 'Filter High-Friction Sessions',
    description: 'Filter sessions to only those with high friction (dead clicks, rage clicks, mouse out, etc.).',
    inputSchema: {
      type: 'object',
      properties: {
        sessions: {
          type: 'array',
          description: 'Array of normalized session objects'
        }
      },
      required: ['sessions']
    }
  },
  {
    name: 'mouseflow_generate_report',
    title: 'Generate Metadata Report',
    description: 'Generate a metadata-only UX report from filtered sessions. Returns rows ready for Google Sheets.',
    inputSchema: {
      type: 'object',
      properties: {
        sessions: {
          type: 'array',
          description: 'Array of filtered/normalized session objects'
        }
      },
      required: ['sessions']
    }
  },
  {
    name: 'mouseflow_export_to_sheets',
    title: 'Export to Google Sheets',
    description: 'Append report rows to the configured Google Sheet. Requires service-account.json.',
    inputSchema: {
      type: 'object',
      properties: {
        rows: {
          type: 'array',
          description: 'Array of report row objects with columns: Fecha, Producto, Plataforma, SO, Etapa, # pages, Tipo de fricción, Detalles, SessionId, RecordingUrl, FrictionScore, VisualSummary, Confidence'
        },
        tabName: {
          type: 'string',
          description: 'Target sheet tab name. Defaults to reporte_diario.'
        }
      },
      required: ['rows']
    }
  },
  {
    name: 'mouseflow_run_pipeline',
    title: 'Run Full Pipeline',
    description: 'Run the complete pipeline: fetch sessions for yesterday, filter friction, generate report, and return the rows. Does NOT export to Sheets automatically.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Date in YYYY-MM-DD. Defaults to yesterday.' },
        exportToSheets: { type: 'boolean', description: 'If true, also exports to Google Sheets. Default false.' }
      }
    }
  }
];

// --- Tool implementations ---

async function handleFetchSessions(args) {
  if (!API_URL || !WEBSITE_ID || !basicAuth) {
    return { isError: true, content: [{ type: 'text', text: 'Mouseflow credentials not configured. Check .env for MOUSEFLOW_API_URL, MOUSEFLOW_WEBSITE_ID, MOUSEFLOW_EMAIL, MOUSEFLOW_API_KEY.' }] };
  }

  const date = args.date || new Date(new Date().setDate(new Date().getDate() - 1)).toISOString().split('T')[0];
  const websiteId = args.websiteId || WEBSITE_ID;
  const endpoint = `${API_URL}/websites/${websiteId}/recordings?fromDate=${date}`;

  log('Fetching sessions for', date, 'from', endpoint.replace(API_KEY, '***'));

  const response = await fetch(endpoint, {
    headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
  });

  if (!response.ok) {
    const body = await response.text();
    return { isError: true, content: [{ type: 'text', text: `Mouseflow API error ${response.status}: ${body}` }] };
  }

  const data = await response.json();
  const sessions = Array.isArray(data) ? data : (data.recordings || data.sessions || data.data || []);

  return {
    isError: false,
    content: [{
      type: 'text',
      text: `Fetched ${sessions.length} raw sessions for ${date}.\n\nRaw response shape: ${JSON.stringify(Object.keys(data || {}))}\n\nFirst session ID: ${sessions[0]?.id || 'N/A'}`
    },
    {
      type: 'text',
      text: JSON.stringify(data, null, 2)
    }]
  };
}

function handleNormalizeSessions(args) {
  const rawData = args.rawData;
  if (!rawData) {
    return { isError: true, content: [{ type: 'text', text: 'Missing rawData parameter.' }] };
  }

  const normalized = normalizeMouseflowSessions(rawData);

  return {
    isError: false,
    content: [{
      type: 'text',
      text: `Normalized ${normalized.length} sessions.\n\nFirst session keys: ${JSON.stringify(Object.keys(normalized[0] || {}))}\n\nFull JSON below:`
    },
    {
      type: 'text',
      text: JSON.stringify(normalized, null, 2)
    }]
  };
}

function handleFilterFriction(args) {
  const sessions = args.sessions || [];
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return { isError: true, content: [{ type: 'text', text: 'Missing or empty sessions array.' }] };
  }

  const HIGH_FRICTION_TAGS = ['Very Unhappy', 'Unhappy', 'friction', 'rage', 'dead'];
  const HIGH_FRICTION_EVENTS = ['dead click', 'rage click', 'error', 'friction', 'mouse out', 'abandon', 'back', 'scroll'];

  function hasHighFriction(session) {
    const label = session?.frictionLabel || '';
    const score = Number(session?.frictionScore ?? 0);
    const tags = session?.tags || [];
    const events = session?.frictionEvents || [];

    if (['Very Unhappy', 'Unhappy'].some(l => label.toLowerCase().includes(l.toLowerCase()))) return true;
    if (!Number.isNaN(score) && score >= 4) return true;

    if (Array.isArray(tags) && tags.some(tag =>
      HIGH_FRICTION_TAGS.some(k => String(tag).toLowerCase().includes(k.toLowerCase()))
    )) return true;

    if (Array.isArray(events) && events.some(e => {
      const type = typeof e === 'string' ? e : (e?.type || '');
      return HIGH_FRICTION_EVENTS.some(k => String(type).toLowerCase().includes(k.toLowerCase()));
    })) return true;

    return false;
  }

  const filtered = sessions.filter(hasHighFriction);

  return {
    isError: false,
    content: [{
      type: 'text',
      text: `Filtered ${filtered.length} high-friction sessions out of ${sessions.length} total (${((filtered.length / sessions.length) * 100).toFixed(1)}%).\n\nFull JSON below:`
    },
    {
      type: 'text',
      text: JSON.stringify(filtered, null, 2)
    }]
  };
}

function handleGenerateReport(args) {
  const sessions = args.sessions || [];
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return { isError: true, content: [{ type: 'text', text: 'Missing or empty sessions array.' }] };
  }

  function inferProducto(s) {
    const urls = s?.visitedUrls || [];
    const campaign = (s?.variables?.utm_campaign || s?.variables?.campaign || '').toLowerCase();
    const rules = [
      { name: 'Mascotas', keywords: ['mascota', 'pet'] },
      { name: 'Moto', keywords: ['moto'] },
      { name: 'Autos', keywords: ['auto', 'car', 'vehiculo'] },
      { name: 'Vida', keywords: ['vida'] },
      { name: 'Proteccion Celular', keywords: ['celular', 'maslow', 'proteccion'] },
      { name: 'Seguro Medico', keywords: ['medico', 'salud', 'hospitalario', 'gasto'] },
      { name: 'Ciclistas', keywords: ['ciclista', 'bici', 'bike'] }
    ];
    const counts = {};
    for (const url of urls) {
      try {
        const u = new URL(url);
        const path = (u.hostname + u.pathname + u.hash).toLowerCase();
        for (const rule of rules) {
          if (rule.keywords.some(k => path.includes(k))) {
            counts[rule.name] = (counts[rule.name] || 0) + 1;
            break;
          }
        }
      } catch {
        const path = url.toLowerCase();
        for (const rule of rules) {
          if (rule.keywords.some(k => path.includes(k))) {
            counts[rule.name] = (counts[rule.name] || 0) + 1;
            break;
          }
        }
      }
    }
    if (Object.keys(counts).length > 0) {
      const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
      return sorted[0][0];
    }
    if (campaign) {
      for (const rule of rules) {
        const matches = rule.keywords.some(k => {
          if (['pet', 'auto', 'vida', 'moto'].includes(k)) {
            const regex = new RegExp('\\b' + k + '\\b', 'i');
            return regex.test(campaign);
          }
          return campaign.includes(k);
        });
        if (matches) {
          return rule.name;
        }
      }
    }
    return 'No identificado';
  }

  function inferPlataforma(s) {
    const device = String(s?.device || '').toLowerCase();
    const browser = String(s?.browser || '').toLowerCase();
    const os = String(s?.os || '').toLowerCase();
    if (device.includes('mobile') || device.includes('phone') || device.includes('android') || device.includes('ios') || device.includes('movil')) return 'Movil';
    if (browser.includes('mobile') || os.includes('android') || os.includes('ios')) return 'Movil';
    if (os.includes('windows') || os.includes('mac') || os.includes('linux')) return 'Desktop';
    return 'No identificado';
  }

  function inferEtapa(s) {
    const urls = (s?.visitedUrls || []).join(' ').toLowerCase();
    const post = ['registro', 'signup', 'login', 'cotizacion', 'quote', 'form', 'checkout'];
    if (post.some(t => urls.includes(t))) return 'Después de registro';
    return 'Antes de registro';
  }

  function inferTipoFriccion(s) {
    const events = s?.frictionEvents || [];
    const tags = s?.tags || [];
    const allText = [...events.map(e => typeof e === 'string' ? e : (e?.type || '')), ...tags.map(t => String(t))].join(' ').toLowerCase();
    if (allText.includes('dead click') || allText.includes('dead-click') || allText.includes('click-dead')) return 'Dead click';
    if (allText.includes('rage click') || allText.includes('rage-click') || allText.includes('click-rage') || allText.includes('retry') || allText.includes('reintento')) return 'Reintento';
    if (allText.includes('mouse out') || allText.includes('mouse-out') || allText.includes('mouseout')) return 'Mouse out';
    if (allText.includes('back') || allText.includes('back button') || allText.includes('retroceso')) return 'Retroceso';
    if (allText.includes('abandon') || allText.includes('exit') || allText.includes('bounce')) return 'Abandono';
    if (allText.includes('scroll')) return 'Scroll excesivo';
    if (allText.includes('error')) return 'Error visual';
    return 'No concluyente';
  }

  function buildDetalles(s, producto, etapa, tipoFriccion, pages) {
    const score = s?.frictionScore ?? 0;
    const events = s?.frictionEvents || [];
    const eventCount = events.length;
    let text = `Sesión con ${tipoFriccion.toLowerCase()} en ${producto.toLowerCase()}. Etapa: ${etapa.toLowerCase()}, ${pages} página${pages !== 1 ? 's' : ''}. Score: ${score}. `;
    if (eventCount > 0) text += `${eventCount} evento${eventCount !== 1 ? 's' : ''}.`;
    else text += 'Sin eventos específicos.';
    const words = text.split(' ');
    return words.length > 20 ? words.slice(0, 20).join(' ') + '...' : text;
  }

  function calcConfidence(s) {
    const events = s?.frictionEvents || [];
    const tags = s?.tags || [];
    const clear = events.filter(e => {
      const type = typeof e === 'string' ? e : (e?.type || '');
      return ['dead click', 'dead-click', 'rage click', 'rage-click', 'error', 'abandon', 'bounce'].some(k => String(type).toLowerCase().includes(k));
    });
    if (clear.length >= 2 || (clear.length >= 1 && tags.length >= 1)) return 'alta';
    if (events.length > 0 || tags.length > 0) return 'media';
    return 'baja';
  }

  const rows = sessions.map(s => ({
    Fecha: s?.date || s?.startedAt?.split('T')[0] || '',
    Producto: inferProducto(s),
    Plataforma: inferPlataforma(s),
    SO: s?.os || 'No identificado',
    Etapa: inferEtapa(s),
    '# pages': s?.pagesCount ?? s?.visitedUrls?.length ?? 0,
    'Tipo de fricción': inferTipoFriccion(s),
    Detalles: buildDetalles(s, inferProducto(s), inferEtapa(s), inferTipoFriccion(s), s?.pagesCount ?? 0),
    SessionId: s?.sessionId || '',
    RecordingUrl: s?.recordingUrl || '',
    FrictionScore: s?.frictionScore ?? 0,
    VisualSummary: 'No hubo evidencia visual disponible; análisis basado en metadata de Mouseflow.',
    Confidence: calcConfidence(s)
  }));

  return {
    isError: false,
    content: [{
      type: 'text',
      text: `Generated ${rows.length} report rows.\n\nFirst row preview:\n${JSON.stringify(rows[0], null, 2)}\n\nFull JSON below:`
    },
    {
      type: 'text',
      text: JSON.stringify(rows, null, 2)
    }]
  };
}

async function handleExportToSheets(args) {
  const rows = args.rows || [];
  const tabName = args.tabName || SHEET_NAME;

  if (!SPREADSHEET_ID) {
    return { isError: true, content: [{ type: 'text', text: 'GOOGLE_SHEETS_ID not configured in .env.' }] };
  }

  const serviceAccountPath = process.env.GOOGLE_SERVICE_ACCOUNT_FILE || './service-account.json';
  if (!existsSync(serviceAccountPath)) {
    return { isError: true, content: [{ type: 'text', text: `Service account file not found: ${serviceAccountPath}` }] };
  }

  const credentials = JSON.parse(readFileSync(serviceAccountPath, 'utf8'));
  const auth = new google.auth.GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  const sheets = google.sheets({ version: 'v4', auth });

  const headers = [
    'Fecha', 'Producto', 'Plataforma', 'SO', 'Etapa', '# pages',
    'Tipo de fricción', 'Detalles', 'SessionId', 'RecordingUrl',
    'FrictionScore', 'VisualSummary', 'Confidence'
  ];

  const dataRows = rows.map(r => [
    r.Fecha || '', r.Producto || '', r.Plataforma || '', r.SO || '', r.Etapa || '',
    r['# pages'] ?? 0, r['Tipo de fricción'] || '', r.Detalles || '', r.SessionId || '',
    r.RecordingUrl || '', r.FrictionScore ?? 0, r.VisualSummary || '', r.Confidence || ''
  ]);

  try {
    const spreadsheet = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
    const sheetExists = spreadsheet.data.sheets?.some(s => s.properties?.title === tabName);

    if (!sheetExists) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: { requests: [{ addSheet: { properties: { title: tabName } } }] }
      });
    }

    const current = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${tabName}!A1:A1`
    });

    const hasHeader = current.data.values && current.data.values.length > 0;

    if (hasHeader) {
      const existing = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: `${tabName}!A1:Z1000`
      });
      const existingRows = existing.data.values || [];
      const startRow = existingRows.length + 1;
      const endRow = startRow + dataRows.length - 1;

      await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${tabName}!A${startRow}:M${endRow}`,
        valueInputOption: 'RAW',
        requestBody: { values: dataRows }
      });

      return { isError: false, content: [{ type: 'text', text: `Appended ${dataRows.length} rows to ${tabName} (rows ${startRow}-${endRow}).\nURL: https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit` }] };
    } else {
      const allRows = [headers, ...dataRows];
      await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${tabName}!A1:M${allRows.length}`,
        valueInputOption: 'RAW',
        requestBody: { values: allRows }
      });
      return { isError: false, content: [{ type: 'text', text: `Wrote ${dataRows.length} rows + header to new sheet ${tabName}.\nURL: https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit` }] };
    }
  } catch (err) {
    return { isError: true, content: [{ type: 'text', text: `Google Sheets error: ${err.message}` }] };
  }
}

async function handleRunPipeline(args) {
  const date = args.date || new Date(new Date().setDate(new Date().getDate() - 1)).toISOString().split('T')[0];
  const exportToSheets = args.exportToSheets === true;

  log('Running full pipeline for', date);

  // Step 1: Fetch
  const fetchResult = await handleFetchSessions({ date });
  if (fetchResult.isError) return fetchResult;

  const rawText = fetchResult.content[1]?.text;
  const rawData = JSON.parse(rawText);

  // Step 2: Normalize
  const normResult = handleNormalizeSessions({ rawData });
  if (normResult.isError) return normResult;

  const normText = normResult.content[1]?.text;
  const normalized = JSON.parse(normText);

  // Step 3: Filter
  const filterResult = handleFilterFriction({ sessions: normalized });
  if (filterResult.isError) return filterResult;

  const filterText = filterResult.content[1]?.text;
  const filtered = JSON.parse(filterText);

  // Step 4: Report
  const reportResult = handleGenerateReport({ sessions: filtered });
  if (reportResult.isError) return reportResult;

  const reportText = reportResult.content[1]?.text;
  const rows = JSON.parse(reportText);

  let sheetsMsg = '';
  if (exportToSheets) {
    const sheetsResult = await handleExportToSheets({ rows });
    sheetsMsg = sheetsResult.isError
      ? `\n\nSheets export FAILED: ${sheetsResult.content[0].text}`
      : `\n\nSheets export OK: ${sheetsResult.content[0].text}`;
  }

  return {
    isError: false,
    content: [{
      type: 'text',
      text: `Pipeline complete for ${date}.\n- Raw sessions: ${Array.isArray(rawData) ? rawData.length : (rawData.recordings || rawData.sessions || rawData.data || []).length}\n- Normalized: ${normalized.length}\n- High-friction filtered: ${filtered.length}\n- Report rows: ${rows.length}${sheetsMsg}\n\nFull report rows JSON below:`
    },
    {
      type: 'text',
      text: JSON.stringify(rows, null, 2)
    }]
  };
}

// --- Main request handler ---
async function handleRequest(request) {
  const { id, method, params = {} } = request;

  if (method === 'initialize') {
    sendResult(id, {
      protocolVersion: '2025-11-25',
      capabilities: {
        tools: { listChanged: true }
      },
      serverInfo: {
        name: 'mouseflow-mcp',
        version: '1.0.0'
      },
      instructions: 'Mouseflow Friction Score Analyzer MCP Server. Provides tools to fetch, normalize, filter, report, and export Mouseflow session data.'
    });
    return;
  }

  if (method === 'notifications/initialized') {
    // No response needed for notifications
    return;
  }

  if (method === 'tools/list') {
    sendResult(id, { tools: TOOLS });
    return;
  }

  if (method === 'tools/call') {
    const { name, arguments: args } = params;
    let result;

    try {
      switch (name) {
        case 'mouseflow_fetch_sessions':
          result = await handleFetchSessions(args || {});
          break;
        case 'mouseflow_normalize_sessions':
          result = handleNormalizeSessions(args || {});
          break;
        case 'mouseflow_filter_friction':
          result = handleFilterFriction(args || {});
          break;
        case 'mouseflow_generate_report':
          result = handleGenerateReport(args || {});
          break;
        case 'mouseflow_export_to_sheets':
          result = await handleExportToSheets(args || {});
          break;
        case 'mouseflow_run_pipeline':
          result = await handleRunPipeline(args || {});
          break;
        default:
          sendError(id, -32602, `Unknown tool: ${name}`);
          return;
      }
    } catch (err) {
      log('Tool error:', err);
      sendResult(id, {
        content: [{ type: 'text', text: `Internal error: ${err.message}` }],
        isError: true
      });
      return;
    }

    sendResult(id, result);
    return;
  }

  // Unknown method
  sendError(id, -32601, `Method not found: ${method}`);
}

// --- STDIO loop ---
log('Mouseflow MCP Server starting...');
log('Protocol: stdio (JSON-RPC 2.0)');

const rl = (await import('readline')).createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false
});

for await (const line of rl) {
  if (!line.trim()) continue;
  try {
    const request = JSON.parse(line);
    log('Received:', request.method, `(id=${request.id})`);
    await handleRequest(request);
  } catch (err) {
    log('Parse error:', err.message, '| Line:', line.substring(0, 100));
    sendError(null, -32700, 'Parse error: invalid JSON');
  }
}

log('STDIO closed. Server shutting down.');
