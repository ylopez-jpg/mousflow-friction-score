import { readFileSync } from 'fs';

const data = JSON.parse(readFileSync('mouseflow_sessions_raw.json', 'utf8'));
const sessions = data.sessions || [];

const sorted = sessions.sort((a, b) => {
  const scoreA = a.frictionScore !== undefined ? a.frictionScore : (a.friction || 0);
  const scoreB = b.frictionScore !== undefined ? b.frictionScore : (b.friction || 0);
  return scoreB - scoreA;
});

console.log('=== TOP 10 SESIONES CON MAYOR FRICCIÓN ===\n');
sorted.slice(0, 10).forEach((s, i) => {
  const score = s.frictionScore !== undefined ? s.frictionScore : (s.friction || 0);
  const tags = s.tags || [];
  const urls = (s.visitedUrls || []).length;
  const id = s.sessionId || s.id;
  const entry = s.entryUrl || s.entry || '';
  const shortEntry = entry.substring(0, 60);

  console.log(`${i+1}. Session: ${id}`);
  console.log(`   Friction Score: ${score}`);
  console.log(`   Tags: ${JSON.stringify(tags)}`);
  console.log(`   Pages: ${urls}`);
  console.log(`   Device: ${s.device || 'N/A'}`);
  console.log(`   Duration: ${Math.round((s.duration || 0)/1000)}s`);
  console.log(`   Entry: ${shortEntry}...`);
  console.log(`   Playback: ${s.playbackUrl || s.recordingUrl || 'N/A'}`);
  console.log('');
});
