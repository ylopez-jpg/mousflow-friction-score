import dotenv from 'dotenv';
import { writeFileSync } from 'fs';
import { normalizeMouseflowSessions } from './normalizeMouseflow.js';

dotenv.config();

const API_URL = process.env.MOUSEFLOW_API_URL;
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID;
const EMAIL = process.env.MOUSEFLOW_EMAIL;
const API_KEY = process.env.MOUSEFLOW_API_KEY;

const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');
const baseUrl = API_URL.replace(/\/$/, '');

// Criterios de filtrado de filter-friction.js
const HIGH_FRICTION_LABELS = ['Very Unhappy', 'Unhappy'];
const HIGH_FRICTION_TAGS = ['Very Unhappy', 'Unhappy', 'friction', 'rage', 'dead'];
const HIGH_FRICTION_EVENTS = ['dead click', 'rage click', 'error', 'friction', 'mouse out', 'abandon', 'back', 'scroll'];

function hasHighFriction(session) {
  const label = session?.frictionLabel || '';
  const score = Number(session?.frictionScore ?? 0);
  const tags = session?.tags || [];
  const events = session?.frictionEvents || [];

  if (HIGH_FRICTION_LABELS.some(l => label.toLowerCase().includes(l.toLowerCase()))) return true;
  if (!Number.isNaN(score) && score >= 4) return true;
  if (Array.isArray(tags) && tags.some(tag => HIGH_FRICTION_TAGS.some(k => String(tag).toLowerCase().includes(k.toLowerCase())))) return true;
  if (Array.isArray(events) && events.some(e => {
    const type = typeof e === 'string' ? e : (e?.type || '');
    return HIGH_FRICTION_EVENTS.some(k => String(type).toLowerCase().includes(k.toLowerCase()));
  })) return true;
  return false;
}

function normalizeFilteredSession(session) {
  return {
    sessionId: session?.sessionId || session?.id || null,
    recordingUrl: session?.recordingUrl || session?.playbackUrl || null,
    date: session?.date || null,
    frictionScore: session?.frictionScore ?? 0,
    frictionLabel: session?.frictionLabel || 'unknown',
    frictionEvents: session?.frictionEvents || [],
    device: session?.device || null,
    os: session?.os || null,
    osVersion: session?.osVersion || null,
    browser: session?.browser || null,
    browserVersion: session?.browserVersion || null,
    pagesCount: session?.pagesCount ?? 0,
    visitedUrls: session?.visitedUrls || [],
    duration: session?.duration ?? 0,
    engagementTime: session?.engagementTime ?? 0,
    tags: session?.tags || [],
    city: session?.city || null,
    referrer: session?.referrer || null,
    referrerType: session?.referrerType || 'unknown',
    variables: session?.variables || {},
    screenRes: session?.screenRes || null,
    entryUrl: session?.entryUrl || null,
    entryPage: session?.entryPage || null,
    mediaUrl: session?.mediaUrl || session?.recordingUrl || null,
    hasMedia: Boolean(session?.hasMedia || session?.recordingUrl),
    raw: session?.raw || session
  };
}

async function fetchDay(dateStr) {
  const toDate = new Date(dateStr + 'T00:00:00-06:00');
  toDate.setDate(toDate.getDate() + 1);
  const toDateStr = toDate.toISOString().split('T')[0];

  const endpoint = `${baseUrl}/websites/${WEBSITE_ID}/recordings?fromdate=${dateStr}&todate=${toDateStr}`;

  console.log(`Fetching date: ${dateStr} (todate: ${toDateStr})...`);
  const response = await fetch(endpoint, {
    headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
  });

  if (!response.ok) {
    throw new Error(`Mouseflow error for ${dateStr}: ${response.statusText}`);
  }

  return response.json();
}

async function run() {
  const dates = [
    '2026-05-29',
    '2026-05-30',
    '2026-05-31',
    '2026-06-01',
    '2026-06-02',
    '2026-06-03',
    '2026-06-04',
    '2026-06-05'
  ];

  let allRawSessions = [];
  for (const date of dates) {
    const dayData = await fetchDay(date);
    const daySessions = Array.isArray(dayData) ? dayData : (dayData.recordings || dayData.sessions || []);
    console.log(`  Found ${daySessions.length} raw sessions for ${date}`);
    allRawSessions = allRawSessions.concat(daySessions);
    // Pause to respect potential rate limiting
    await new Promise(r => setTimeout(r, 500));
  }

  const sessions = normalizeMouseflowSessions(allRawSessions);
  const filtered = sessions.filter(hasHighFriction).map(normalizeFilteredSession)
    .sort((a, b) => (b.frictionScore ?? 0) - (a.frictionScore ?? 0));

  console.log(`\nEncontradas ${sessions.length} sesiones en total (rango completo).`);
  console.log(`Filtradas ${filtered.length} con fricción alta.`);

  const output = {
    generatedAt: new Date().toISOString(),
    sourceRange: `2026-05-29 a 2026-06-05`,
    totalRead: sessions.length,
    sessions: filtered
  };

  writeFileSync('last_sessions.json', JSON.stringify(output, null, 2));
  console.log('Resultados guardados en last_sessions.json');
}

run().catch(console.error);
