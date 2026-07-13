import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

const CDP_URL = 'http://localhost:9222';

async function main() {
  console.log('=== BUSCANDO FILTROS EN EL DOM ===\n');

  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  const page = context.pages()[0];

  // Buscar cualquier elemento que contenga "Very Unhappy", "Unhappy", "Friction"
  const elements = await page.evaluate(() => {
    const results = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while (node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (text && (text.toLowerCase().includes('unhappy') || text.toLowerCase().includes('friction') || text.toLowerCase().includes('very'))) {
        const parent = node.parentElement;
        results.push({
          text: text.substring(0, 100),
          tagName: parent?.tagName,
          className: parent?.className?.substring(0, 100),
          id: parent?.id,
          clickable: parent && (parent.tagName === 'BUTTON' || parent.tagName === 'A' || parent.tagName === 'LABEL' || parent.tagName === 'INPUT')
        });
      }
    }
    return results.slice(0, 30);
  });

  console.log('Elementos encontrados:', elements.length);
  elements.forEach((el, i) => {
    console.log(`${i + 1}. [${el.tagName}] "${el.text}"`);
    console.log(`   Clickable: ${el.clickable}, Class: ${el.className || 'N/A'}`);
  });

  // También buscar inputs/checkboxes
  const inputs = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('input[type="checkbox"], input[type="radio"], [role="checkbox"]'))
      .map(el => ({
        type: el.type || el.getAttribute('role'),
        value: el.value,
        checked: el.checked,
        id: el.id,
        label: el.closest('label')?.textContent?.trim() ||
               document.querySelector(`label[for="${el.id}"]`)?.textContent?.trim() || ''
      }));
  });

  console.log('\n=== INPUTS ENCONTRADOS ===');
  inputs.forEach((inp, i) => {
    console.log(`${i + 1}. ${inp.type} | Label: "${inp.label}" | Checked: ${inp.checked}`);
  });

  // Screenshot
  const screenshot = await page.screenshot({ type: 'png', fullPage: true });
  writeFileSync('capturas/step5_dom_inspection.png', screenshot);
  console.log('\nScreenshot: capturas/step5_dom_inspection.png');

  await browser.close();
}

main().catch(console.error);
