import { readFileSync } from 'fs';

const data = JSON.parse(readFileSync('mouseflow_sessions_raw.json', 'utf8'));
const sessions = data.sessions || [];
const session = sessions.find(s => (s.sessionId || s.id) === 'd18328052155ded0da0929545f43966f');

if (!session) {
  console.log('Sesión no encontrada');
  process.exit(1);
}

const urls = session.visitedUrls || [];
console.log('=== SESIÓN', session.sessionId || session.id, '===');
console.log('Total de páginas visitadas:', session.pagesCount || session.pages || urls.length);
console.log('');
console.log('URLs visitadas:');

urls.forEach((u, i) => {
  const isLanding = !u.includes('app.woowtodobien.com') && !u.includes('widget-login');
  const tag = isLanding ? '[LANDING]' : '[APP]';
  const short = u.length > 80 ? u.substring(0, 80) + '...' : u;
  console.log('  ' + (i + 1) + '. ' + tag + ' ' + short);
});

const landingUrls = urls.filter(u => !u.includes('app.woowtodobien.com') && !u.includes('widget-login'));
console.log('');
console.log('Landing pages (externas):', landingUrls.length);
console.log('Páginas internas (app):', urls.length - landingUrls.length);
