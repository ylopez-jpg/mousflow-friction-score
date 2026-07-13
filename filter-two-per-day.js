import { readFileSync, writeFileSync } from 'fs';

const SOURCE_FILE = 'last_sessions.json';

try {
  const data = JSON.parse(readFileSync(SOURCE_FILE, 'utf8'));
  const sessions = data.sessions || [];

  console.log(`Leídas ${sessions.length} sesiones de ${SOURCE_FILE}`);

  // Días del rango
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

  // Agrupar por día
  const grouped = {};
  for (const date of dates) {
    grouped[date] = [];
  }

  for (const s of sessions) {
    const d = s.date || s.startedAt?.split('T')[0];
    if (grouped[d] !== undefined) {
      grouped[d].push(s);
    }
  }

  const selectedSessions = [];

  console.log('\n--- Selección de 2 sesiones por día ---');
  for (const date of dates) {
    const daySessions = grouped[date];
    // Ordenar de forma descendente por frictionScore y luego por engagementTime
    daySessions.sort((a, b) => {
      const diffScore = (b.frictionScore ?? 0) - (a.frictionScore ?? 0);
      if (diffScore !== 0) return diffScore;
      return (b.engagementTime ?? 0) - (a.engagementTime ?? 0);
    });

    console.log(`Día ${date}: total disponibles = ${daySessions.length}`);

    // Tomar exactamente las 2 mejores
    const topTwo = daySessions.slice(0, 2);
    if (topTwo.length < 2) {
      console.warn(`[WARN] El día ${date} solo tiene ${topTwo.length} sesiones con fricción alta.`);
    }

    for (const s of topTwo) {
      console.log(`  - ID: ${s.sessionId} | Score: ${s.frictionScore} | Engagement: ${Math.round(s.engagementTime/1000)}s | URL: ${s.recordingUrl}`);
      selectedSessions.push(s);
    }
  }

  // Guardar de vuelta
  data.sessions = selectedSessions;
  data.totalRead = sessions.length;
  data.slicedCount = selectedSessions.length;
  data.generatedAt = new Date().toISOString();

  writeFileSync(SOURCE_FILE, JSON.stringify(data, null, 2));
  console.log(`\nGuardadas ${selectedSessions.length} sesiones seleccionadas en ${SOURCE_FILE}`);

} catch (err) {
  console.error('Error al filtrar sesiones:', err.message);
  process.exit(1);
}
