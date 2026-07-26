import dotenv from 'dotenv';
import { writeFileSync } from 'fs';

dotenv.config();

const API_URL = process.env.MOUSEFLOW_API_URL || 'https://api-us.mouseflow.com/';
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID || '24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19';
const EMAIL = process.env.MOUSEFLOW_EMAIL || 'ylopez@tiprotec.com';
const API_KEY = process.env.MOUSEFLOW_API_KEY || '67EB452A143340EEA75B706D75F327A7';

const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');
const baseUrl = API_URL.replace(/\/$/, '');

// Recent week: July 13th to July 21st, 2026
const FROM_DATE = '2026-07-13';
const TO_DATE = '2026-07-22';

async function main() {
  console.log(`Fetching 500 Mouseflow recordings from ${FROM_DATE} to ${TO_DATE}...`);
  const url = `${baseUrl}/websites/${WEBSITE_ID}/recordings?fromdate=${FROM_DATE}&todate=${TO_DATE}&limit=500&page=1`;
  
  const res = await fetch(url, {
    headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
  });
  
  const data = await res.json();
  const sessions = Array.isArray(data) ? data : (data.recordings || data.sessions || []);
  console.log(`Fetched ${sessions.length} sessions.`);

  const urlCheck = {
    seguro_singular: 0,
    seguros_plural: 0,
    subdomains: 0,
    others: 0
  };

  const landingStats = {};

  function getCategory(url) {
    if (!url) return 'Unknown / Direct';
    let clean = url.split('?')[0].split('#')[0].toLowerCase();
    
    if (clean.includes('/seguro/')) urlCheck.seguro_singular++;
    if (clean.includes('/seguros/')) urlCheck.seguros_plural++;
    if (clean.includes('woowtodobien.com') && !clean.includes('www.woowtodobien.com') && !clean.includes('app.woowtodobien.com')) {
      urlCheck.subdomains++;
    }

    if (clean.includes('/seguros/mascotas/gnp') || clean.includes('seguromascotas.woowtodobien.com/gnp')) return 'Mascotas > GNP (/seguros/mascotas/gnp)';
    if (clean.includes('/seguros/mascotas/gmx') || clean.includes('seguromascotas.woowtodobien.com/gmx')) return 'Mascotas > GMX (/seguros/mascotas/gmx)';
    if (clean.includes('/seguros/mascotas') || clean.includes('seguromascotas.woowtodobien.com')) return 'Mascotas > General (/seguros/mascotas)';
    if (clean.includes('/seguros/auto') || clean.includes('seguroauto.woowtodobien.com') || clean.includes('woowautos.com.mx')) {
      if (clean.includes('/chubb')) return 'Autos > Chubb (/seguros/auto/chubb)';
      if (clean.includes('/crabi')) return 'Autos > Crabi (/seguros/auto/crabi)';
      return 'Autos > General (/seguros/auto)';
    }
    if (clean.includes('/seguros/moto') || clean.includes('seguromoto.woowtodobien.com')) return 'Motos > General (/seguros/moto)';
    if (clean.includes('/seguros/ciclistas') || clean.includes('segurociclistas.woowtodobien.com')) {
      if (clean.includes('/clupp')) return 'Ciclistas > Clupp (/seguros/ciclistas/clupp)';
      if (clean.includes('/hir')) return 'Ciclistas > HIR (/seguros/ciclistas/hir)';
      return 'Ciclistas > General (/seguros/ciclistas)';
    }
    if (clean.includes('/seguros/vida') || clean.includes('cotizadorvida.woowtodobien.com')) return 'Vida > General (/seguros/vida)';
    if (clean.includes('/seguros/gastos-medicos-hospitalarios') || clean.includes('seguromedico.woowtodobien.com')) return 'Gastos Médicos > General (/seguros/gastos-medicos-hospitalarios)';
    if (clean.includes('/seguros/deportivo') || clean.includes('segurodeportivo.woowtodobien.com')) return 'Deportivo > General (/seguros/deportivo)';
    if (clean.includes('/asistencias') || clean.includes('asistencias.woowtodobien.com')) return 'Asistencias / Membresías';
    if (clean.includes('app.woowtodobien.com') || clean.includes('/vertical/')) return 'WOOW App Flow / Portal';
    if (clean.includes('woowtodobien.com') && (clean.endsWith('/') || clean.endsWith('/home'))) return 'Home Page (woowtodobien.com)';

    return `Otros URLs (${clean.replace('https://', '').split('/')[0]}...)`;
  }

  sessions.forEach(s => {
    const entryUrl = s.entry || s.entryPage || s.entryUrl || (s.pages && s.pages[0] && s.pages[0].url) || '';
    const cat = getCategory(entryUrl);

    if (!landingStats[cat]) {
      landingStats[cat] = {
        category: cat,
        totalVisits: 0,
        quoteIntents: 0,
        registrations: 0,
        durationSum: 0,
        frictionSum: 0,
        bounceCount: 0,
        samplePlayback: s.playbackUrl || `https://us.mouseflow.com/recordings/${s.id}`
      };
    }

    const stat = landingStats[cat];
    stat.totalVisits++;

    const pages = Array.isArray(s.pages) ? s.pages : [];
    const pv = typeof s.pageViews === 'number' ? s.pageViews : (pages.length || 1);
    const dur = s.duration || 0;
    const fric = typeof s.friction === 'number' ? s.friction : 0;

    stat.durationSum += dur;
    stat.frictionSum += fric;
    if (pv === 1 && dur < 15) stat.bounceCount++;

    const visited = pages.map(p => (typeof p === 'string' ? p : (p.url || ''))).concat([entryUrl]);
    let hasIntent = false;
    let hasReg = false;

    visited.forEach(u => {
      const lower = u.toLowerCase();
      if (lower.includes('/cotizacion') || lower.includes('/step') || lower.includes('/paquetes') || lower.includes('/coberturas') || lower.includes('/cuestionario') || lower.includes('detalles')) {
        hasIntent = true;
      }
      if (lower.includes('/gracias') || lower.includes('/confirmar-registro') || lower.includes('/typ') || lower.includes('/emision') || lower.includes('/pago') || lower.includes('/perfil')) {
        hasReg = true;
      }
    });

    if (pv > 1 || dur > 25) hasIntent = true;
    if (hasIntent) stat.quoteIntents++;
    if (hasReg) stat.registrations++;
  });

  const output = {
    period: `${FROM_DATE} to ${TO_DATE}`,
    totalAnalyzed: sessions.length,
    urlCheck,
    landingStats
  };

  writeFileSync('quick_analysis_result.json', JSON.stringify(output, null, 2));
  console.log('Saved quick_analysis_result.json successfully!');
}

main().catch(console.error);
