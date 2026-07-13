// Extrae 3 sesiones por día del 6 al 10 de julio usando la API de Mouseflow
// Luego abre cada una en el Chrome ya abierto y guarda las sesiones en un JSON

const https = require('https');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const auth = 'Basic ' + Buffer.from(`${process.env.MOUSEFLOW_EMAIL}:${process.env.MOUSEFLOW_API_KEY}`).toString('base64');
const websiteId = process.env.MOUSEFLOW_WEBSITE_ID;
const apiUrl = process.env.MOUSEFLOW_API_URL;

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { Authorization: auth } }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try { resolve(JSON.parse(data)); }
          catch (e) { reject(new Error('JSON parse error: ' + e.message + ' - ' + data.slice(0, 200))); }
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 300)}`));
        }
      });
    }).on('error', reject);
  });
}

function formatDate(d) {
  return d.toISOString().split('T')[0];
}

function addDays(d, n) {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

async function main() {
  const startDate = '2026-07-06';
  const endDate = '2026-07-10';
  const perDay = 3;

  const start = new Date(startDate + 'T00:00:00');
  const end = new Date(endDate + 'T23:59:59');
  const days = [];
  let cur = new Date(start);
  while (cur <= end) {
    days.push(new Date(cur));
    cur = addDays(cur, 1);
  }

  const allSessions = [];
  for (const day of days) {
    const dayStr = formatDate(day);
    const nextDay = addDays(day, 1);
    const nextDayStr = formatDate(nextDay);
    const url = `${apiUrl}websites/${websiteId}/recordings?fromDate=${dayStr}&toDate=${nextDayStr}&limit=${perDay}`;
    console.log(`\n→ Día ${dayStr}:`);
    console.log(`   URL: ${url}`);
    try {
      const data = await fetchJson(url);
      const recordings = data.recordings || data;
      const limited = recordings.slice(0, perDay);
      console.log(`   Sesiones: ${limited.length} (de ${recordings.length})`);
      for (const r of limited) {
        // Adaptar al formato del proyecto
        const session = {
          sessionId: r.id,
          recordingUrl: r.playbackUrl,
          date: formatDate(new Date(r.created)),
          startedAt: r.created,
          lastActivity: r.lastActivity,
          duration: r.duration,
          engagementTime: r.engagementTime,
          frictionScore: r.friction || 0,
          frictionLabel: r.friction >= 4 ? 'Very Unhappy' : r.friction >= 2 ? 'Unhappy' : 'none',
          frictionEvents: [],
          device: r.device,
          os: `${r.os} ${r.osVersion || ''}`.trim(),
          browser: `${r.browser} ${r.browserVersion || ''}`.trim(),
          screenRes: r.screenRes,
          pagesCount: r.pages,
          entryUrl: r.entry,
          entryPage: r.entryPage,
          visitedUrls: (r.pageViews || []).map(p => p.uri),
          country: r.country,
          city: r.city,
          region: r.region,
          referrer: r.referrer,
          referrerType: r.referrerType,
          variables: r.variables || {},
          tags: r.tags || [],
          hasMedia: !!r.playbackUrl,
          mediaUrl: r.playbackUrl,
          _dateFilter: dayStr,
        };
        allSessions.push(session);
        console.log(`     ✓ ${r.id.slice(0, 12)}... | ${r.city || '?'}, ${r.country} | ${r.entryPage || '?'} | friction: ${r.friction}`);
      }
    } catch (e) {
      console.log(`   ✗ Error: ${e.message}`);
    }
  }

  // Guardar
  const outputPath = path.join(__dirname, '..', 'mouseflow-friction-score', 'last_sessions_week.json');
  // alternativa: guardar en browser-use-env
  const out = path.join(process.env.USERPROFILE, '.browser-use-env', 'sessions_week_api.json');
  fs.writeFileSync(out, JSON.stringify({
    extractedAt: new Date().toISOString(),
    websiteId,
    dateRange: { start: startDate, end: endDate },
    perDay,
    totalSelected: allSessions.length,
    sessions: allSessions,
  }, null, 2), 'utf8');
  console.log(`\n📁 Guardado en: ${out}`);
  console.log(`✅ Total: ${allSessions.length} sesiones`);
  console.log(`\n=== Resumen final ===`);
  const byDay = {};
  for (const s of allSessions) byDay[s._dateFilter] = (byDay[s._dateFilter] || 0) + 1;
  for (const d of Object.keys(byDay).sort()) console.log(`  ${d}: ${byDay[d]} sesiones`);
}

main().catch(e => { console.error(e); process.exit(1); });
