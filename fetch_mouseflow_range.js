import dotenv from 'dotenv';
import { writeFileSync, mkdirSync } from 'fs';

dotenv.config();

const API_URL    = process.env.MOUSEFLOW_API_URL || 'https://api-us.mouseflow.com/';
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID;
const EMAIL      = process.env.MOUSEFLOW_EMAIL;
const API_KEY    = process.env.MOUSEFLOW_API_KEY;

const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');

const dates = [
  '2026-05-21',
  '2026-05-22',
  '2026-05-23',
  '2026-05-24',
  '2026-05-25',
  '2026-05-26',
  '2026-05-27',
  '2026-05-28'
];

mkdirSync('c:/Users/DianaCruzRosales/.gemini/antigravity-ide/brain/b4422057-cf71-4056-a477-ea3c1bba362e/scratch/raw_days', { recursive: true });

async function fetchDay(dateStr) {
  const toDate = new Date(dateStr + 'T00:00:00-06:00');
  toDate.setDate(toDate.getDate() + 1);
  const toDateStr = toDate.toISOString().split('T')[0];

  const baseUrl = API_URL.replace(/\/$/, '');
  const endpoint = `${baseUrl}/websites/${WEBSITE_ID}/recordings?fromdate=${dateStr}&todate=${toDateStr}`;

  console.log(`Fetching date: ${dateStr} (todate: ${toDateStr})...`);
  try {
    const response = await fetch(endpoint, {
      headers: {
        'Authorization': basicAuth,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
      console.error(`  Error for ${dateStr}: ${response.status} ${response.statusText}`);
      return;
    }

    const rawData = await response.json();
    const sessions = Array.isArray(rawData) ? rawData : (rawData.recordings || rawData.sessions || rawData.data || rawData.results || rawData.items || []);
    console.log(`  Found ${sessions.length} sessions for ${dateStr}`);
    
    writeFileSync(`c:/Users/DianaCruzRosales/.gemini/antigravity-ide/brain/b4422057-cf71-4056-a477-ea3c1bba362e/scratch/raw_days/${dateStr}.json`, JSON.stringify(sessions, null, 2));
  } catch (err) {
    console.error(`  Network error for ${dateStr}:`, err.message);
  }
}

async function main() {
  for (const date of dates) {
    await fetchDay(date);
    await new Promise(r => setTimeout(r, 1000)); // Sleep to prevent rate limit
  }
  console.log('Fetch completed!');
}

main();
