import dotenv from 'dotenv';
import { normalizeMouseflowSessions } from './normalizeMouseflow.js';

dotenv.config();

const API_URL    = process.env.MOUSEFLOW_API_URL;
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID;
const EMAIL      = process.env.MOUSEFLOW_EMAIL;
const API_KEY    = process.env.MOUSEFLOW_API_KEY;

const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');
const baseUrl = API_URL.replace(/\/$/, '');

async function checkRange() {
  const fromdate = '2026-05-29';
  const todate = '2026-06-06'; // exclusive, to include 2026-06-05
  const endpoint = `${baseUrl}/websites/${WEBSITE_ID}/recordings?fromdate=${fromdate}&todate=${todate}`;
  
  console.log(`Checking sessions from ${fromdate} to ${todate}...`);
  try {
    const response = await fetch(endpoint, {
      headers: {
        'Authorization': basicAuth,
        'Content-Type': 'application/json'
      }
    });

    console.log('Status:', response.status);
    if (!response.ok) {
      console.error(await response.text());
      return;
    }

    const rawData = await response.json();
    const sessions = normalizeMouseflowSessions(rawData);

    // Check friction using exact criteria
    const HIGH_FRICTION_LABELS = ['Very Unhappy', 'Unhappy'];
    const HIGH_FRICTION_TAGS = ['Very Unhappy', 'Unhappy', 'friction', 'rage', 'dead'];
    const HIGH_FRICTION_EVENTS = ['dead click', 'rage click', 'error', 'friction', 'mouse out', 'abandon', 'back', 'scroll'];

    function hasHighFriction(session) {
      const label = session?.frictionLabel || '';
      const score = Number(session?.frictionScore ?? 0);
      const tags = session?.tags || [];
      const events = session?.frictionEvents || [];

      if (HIGH_FRICTION_LABELS.some(l => label.toLowerCase().includes(l.toLowerCase()))) {
        return true;
      }
      if (!Number.isNaN(score) && score >= 4) {
        return true;
      }
      if (Array.isArray(tags) && tags.some(tag =>
        HIGH_FRICTION_TAGS.some(keyword =>
          String(tag).toLowerCase().includes(keyword.toLowerCase())
        )
      )) {
        return true;
      }
      if (Array.isArray(events) && events.some(event => {
        const eventType = typeof event === 'string' ? event : (event?.type || '');
        return HIGH_FRICTION_EVENTS.some(keyword =>
          String(eventType).toLowerCase().includes(keyword.toLowerCase())
        );
      })) {
        return true;
      }
      return false;
    }

    const highFrictionSessions = sessions.filter(hasHighFriction);
    console.log(`Total sessions found in range: ${sessions.length}`);
    console.log(`High friction sessions count (exact filter): ${highFrictionSessions.length}`);
    console.log('High friction sessions IDs:', highFrictionSessions.map(s => s.sessionId));
  } catch (err) {
    console.error('Error checking range:', err.message);
  }
}

checkRange();
