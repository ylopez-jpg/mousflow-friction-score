import { chromium } from 'playwright';

const CDP_URL = 'http://localhost:9222';

async function main() {
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  console.log('URL actual:', page.url());

  // Extraer todos los textos de enlaces y botones
  const links = await page.$$eval('a, button, [role="button"], [class*="menu"], [class*="nav"]', elements => {
    return elements.map(el => ({
      tag: el.tagName,
      text: el.textContent?.trim()?.substring(0, 50),
      href: el.href || '',
      className: el.className?.substring(0, 100),
      id: el.id
    })).filter(item => item.text);
  });

  console.log('\n=== ELEMENTOS INTERACTIVOS ===\n');
  links.forEach((link, i) => {
    console.log(`${i + 1}. [${link.tag}] "${link.text}"`);
    if (link.className) console.log(`   class: ${link.className}`);
    if (link.href) console.log(`   href: ${link.href}`);
    if (link.id) console.log(`   id: ${link.id}`);
  });

  // Buscar específicamente Session Replay / Recorded Sessions
  const target = links.find(l => l.text.toLowerCase().includes('session replay') || l.text.toLowerCase().includes('recorded'));
  console.log('\n=== ELEMENTO OBJETIVO ===');
  if (target) {
    console.log(JSON.stringify(target, null, 2));
  } else {
    console.log('No encontrado. Busca en el listado arriba.');
  }

  await browser.disconnect();
}

main().catch(console.error);
