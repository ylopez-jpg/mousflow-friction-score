import dotenv from 'dotenv';
import { writeFileSync, readFileSync, existsSync } from 'fs';

dotenv.config();

const API_URL = process.env.MOUSEFLOW_API_URL || 'https://api-us.mouseflow.com/';
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID || '24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19';
const EMAIL = process.env.MOUSEFLOW_EMAIL || 'ylopez@tiprotec.com';
const API_KEY = process.env.MOUSEFLOW_API_KEY || '67EB452A143340EEA75B706D75F327A7';

const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');
const baseUrl = API_URL.replace(/\/$/, '');

// Range: July 13th to July 21st, 2026 (Recent week: Mon-Sun + Mon/Tue)
const FROM_DATE = '2026-07-13';
const TO_DATE = '2026-07-22';

async function fetchAllSessions() {
  let allSessions = [];
  let page = 1;
  let limit = 500;
  let hasMore = true;

  console.log(`Fetching Mouseflow recordings from ${FROM_DATE} to ${TO_DATE}...`);

  let MAX_PAGES = 3;
  while (hasMore && page <= MAX_PAGES) {
    const url = `${baseUrl}/websites/${WEBSITE_ID}/recordings?fromdate=${FROM_DATE}&todate=${TO_DATE}&limit=${limit}&page=${page}`;
    console.log(`Fetching page ${page}... (${url})`);
    
    try {
      const res = await fetch(url, {
        headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
      });
      if (!res.ok) {
        console.error(`Error HTTP ${res.status}: ${res.statusText}`);
        break;
      }
      const data = await res.json();
      const list = Array.isArray(data) ? data : (data.recordings || data.sessions || []);
      
      console.log(` -> Page ${page} returned ${list.length} sessions`);
      if (list.length === 0) {
        hasMore = false;
      } else {
        allSessions = allSessions.concat(list);
        if (list.length < limit) {
          hasMore = false;
        } else {
          page++;
        }
      }
    } catch (e) {
      console.error('Fetch error:', e);
      break;
    }
  }

  console.log(`\nTotal sessions fetched: ${allSessions.length}`);
  return allSessions;
}

function processAnalysis(sessions) {
  console.log('\n--- ANALYZING LANDING PAGES & UX EFFECTIVENESS ---\n');

  // URL pattern counters & detail mapping
  const urlCheck = {
    seguro_singular: 0,
    seguros_plural: 0,
    subdomains: 0,
    others: 0
  };

  const landingStats = {};
  // Structure per landing:
  // {
  //   totalVisits: 0,
  //   quoteIntents: 0, // reached step 1, cotizacion, click cotizar
  //   registrations: 0, // reached gracias, typ, emision, login
  //   frictionSum: 0,
  //   durationSum: 0,
  //   pageViewsSum: 0,
  //   bounceCount: 0, // 1 page view, < 15s
  //   frictionEventsCount: 0,
  //   sampleSessions: []
  // }

  function getLandingCategory(url) {
    if (!url) return 'Unknown / Direct';
    
    let cleanUrl = url.split('?')[0].split('#')[0].toLowerCase();
    
    // Check singular vs plural
    if (cleanUrl.includes('/seguro/')) urlCheck.seguro_singular++;
    if (cleanUrl.includes('/seguros/')) urlCheck.seguros_plural++;
    if (cleanUrl.includes('woowtodobien.com') && !cleanUrl.includes('www.woowtodobien.com') && !cleanUrl.includes('app.woowtodobien.com')) {
      urlCheck.subdomains++;
    }

    // Map to specific categories
    if (cleanUrl.includes('/seguros/mascotas/gnp') || cleanUrl.includes('seguromascotas.woowtodobien.com/gnp')) {
      return 'Mascotas > GNP (/seguros/mascotas/gnp)';
    }
    if (cleanUrl.includes('/seguros/mascotas/gmx') || cleanUrl.includes('seguromascotas.woowtodobien.com/gmx')) {
      return 'Mascotas > GMX (/seguros/mascotas/gmx)';
    }
    if (cleanUrl.includes('/seguros/mascotas') || cleanUrl.includes('seguromascotas.woowtodobien.com')) {
      return 'Mascotas > General (/seguros/mascotas)';
    }
    if (cleanUrl.includes('/seguros/auto') || cleanUrl.includes('seguroauto.woowtodobien.com') || cleanUrl.includes('woowautos.com.mx')) {
      if (cleanUrl.includes('/chubb')) return 'Autos > Chubb (/seguros/auto/chubb)';
      if (cleanUrl.includes('/crabi')) return 'Autos > Crabi (/seguros/auto/crabi)';
      return 'Autos > General (/seguros/auto)';
    }
    if (cleanUrl.includes('/seguros/moto') || cleanUrl.includes('seguromoto.woowtodobien.com')) {
      return 'Motos > General (/seguros/moto)';
    }
    if (cleanUrl.includes('/seguros/ciclistas') || cleanUrl.includes('segurociclistas.woowtodobien.com')) {
      if (cleanUrl.includes('/clupp')) return 'Ciclistas > Clupp (/seguros/ciclistas/clupp)';
      if (cleanUrl.includes('/hir')) return 'Ciclistas > HIR (/seguros/ciclistas/hir)';
      return 'Ciclistas > General (/seguros/ciclistas)';
    }
    if (cleanUrl.includes('/seguros/vida') || cleanUrl.includes('cotizadorvida.woowtodobien.com')) {
      return 'Vida > General (/seguros/vida)';
    }
    if (cleanUrl.includes('/seguros/gastos-medicos-hospitalarios') || cleanUrl.includes('seguromedico.woowtodobien.com')) {
      return 'Gastos Médicos > General (/seguros/gastos-medicos-hospitalarios)';
    }
    if (cleanUrl.includes('/seguros/deportivo') || cleanUrl.includes('segurodeportivo.woowtodobien.com')) {
      return 'Deportivo > General (/seguros/deportivo)';
    }
    if (cleanUrl.includes('/asistencias') || cleanUrl.includes('asistencias.woowtodobien.com')) {
      return 'Asistencias / Membresías';
    }
    if (cleanUrl.includes('/app.woowtodobien.com') || cleanUrl.includes('/vertical/')) {
      return 'WOOW App Flow / Portal';
    }
    if (cleanUrl.includes('woowtodobien.com') && (cleanUrl.endsWith('/') || cleanUrl.endsWith('/home'))) {
      return 'Home Page (woowtodobien.com)';
    }

    return `Otros URLs (${cleanUrl.replace('https://', '').split('/')[0]}...)`;
  }

  sessions.forEach(s => {
    const entryUrl = s.entry || s.entryPage || s.entryUrl || (s.pages && s.pages[0] && s.pages[0].url) || '';
    const category = getLandingCategory(entryUrl);

    if (!landingStats[category]) {
      landingStats[category] = {
        category,
        totalVisits: 0,
        quoteIntents: 0,
        registrations: 0,
        frictionSum: 0,
        durationSum: 0,
        pageViewsSum: 0,
        bounceCount: 0,
        frictionEventsCount: 0,
        sampleSessions: []
      };
    }

    const stat = landingStats[category];
    stat.totalVisits++;

    const pages = Array.isArray(s.pages) ? s.pages : [];
    const pageViews = typeof s.pageViews === 'number' ? s.pageViews : (pages.length || 1);
    const duration = s.duration || 0;
    const frictionScore = typeof s.friction === 'number' ? s.friction : (s.frictionScore || 0);

    stat.durationSum += duration;
    stat.pageViewsSum += pageViews;
    stat.frictionSum += frictionScore;

    if (pageViews === 1 && duration < 15) {
      stat.bounceCount++;
    }

    // Check quote intention vs registration completion
    let hasQuoteIntent = false;
    let hasRegistration = false;

    // Check entryUrl & visited pages
    const visitedUrls = pages.map(p => (typeof p === 'string' ? p : (p.url || ''))).concat([entryUrl]);
    
    visitedUrls.forEach(u => {
      const lower = u.toLowerCase();
      if (lower.includes('/cotizacion') || lower.includes('/step') || lower.includes('/paquetes') || lower.includes('/coberturas') || lower.includes('/cuestionario') || lower.includes('cotizador') || lower.includes('detalles')) {
        hasQuoteIntent = true;
      }
      if (lower.includes('/gracias') || lower.includes('/confirmar-registro') || lower.includes('/typ') || lower.includes('/emision') || lower.includes('/pago') || lower.includes('/home') || lower.includes('/perfil')) {
        hasRegistration = true;
      }
    });

    if (pageViews > 1 || duration > 30) {
      hasQuoteIntent = true; // Minimum engagement threshold
    }

    if (hasQuoteIntent) stat.quoteIntents++;
    if (hasRegistration) stat.registrations++;

    if (frictionScore >= 3 || (s.tags && s.tags.length > 0)) {
      stat.frictionEventsCount++;
    }

    if (stat.sampleSessions.length < 3) {
      stat.sampleSessions.push({
        id: s.id,
        duration,
        pageViews,
        entryUrl,
        frictionScore,
        playbackUrl: s.playbackUrl || `https://us.mouseflow.com/recordings/${s.id}`
      });
    }
  });

  return {
    urlCheck,
    landingStats,
    totalSessions: sessions.length
  };
}

async function main() {
  const sessions = await fetchAllSessions();
  const result = processAnalysis(sessions);
  
  writeFileSync('recent_week_mouseflow_analysis.json', JSON.stringify({
    fetchedAt: new Date().toISOString(),
    period: `${FROM_DATE} to ${TO_DATE}`,
    ...result
  }, null, 2));

  console.log('\n=== URL PATTERN COMPARISON ===');
  console.log(`Singular '/seguro/': ${result.urlCheck.seguro_singular}`);
  console.log(`Plural '/seguros/':   ${result.urlCheck.seguros_plural}`);
  console.log(`Old Subdomains:     ${result.urlCheck.subdomains}`);

  console.log('\n=== LANDING PAGE PERFORMANCE BREAKDOWN ===\n');
  console.table(Object.values(result.landingStats).map(s => ({
    Category: s.category,
    Visits: s.totalVisits,
    'Quote Intent': s.quoteIntents,
    'Intent %': `${((s.quoteIntents / (s.totalVisits || 1)) * 100).toFixed(1)}%`,
    Registrations: s.registrations,
    'Reg Conv %': `${((s.registrations / (s.totalVisits || 1)) * 100).toFixed(1)}%`,
    'Eff vs Intent %': `${((s.registrations / (s.quoteIntents || 1)) * 100).toFixed(1)}%`,
    'Avg Dur (s)': Math.round(s.durationSum / (s.totalVisits || 1)),
    'Avg Friction': (s.frictionSum / (s.totalVisits || 1)).toFixed(2),
    'Bounce %': `${((s.bounceCount / (s.totalVisits || 1)) * 100).toFixed(1)}%`
  })));
}

main();
