const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  
  console.log('Navegando...');
  await page.goto('https://app.mouseflow.com/login', { waitUntil: 'load', timeout: 30000 });
  console.log('Pagina cargada, esperando SPA...');
  
  // Esperar hasta 20 segundos para que aparezcan inputs
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(1000);
    
    // Buscar inputs con evaluate
    const inputs = await page.evaluate(() => {
      const allInputs = document.querySelectorAll('input');
      return Array.from(allInputs).map(inp => ({
        tag: inp.tagName,
        type: inp.type,
        name: inp.name,
        id: inp.id,
        placeholder: inp.placeholder,
        className: inp.className,
        outerHTML: inp.outerHTML.substring(0, 200)
      }));
    });
    
    if (inputs.length > 0) {
      console.log(`Segundo ${i+1}: Encontrados ${inputs.length} inputs:`);
      inputs.forEach(inp => console.log(JSON.stringify(inp)));
      break;
    }
    console.log(`Segundo ${i+1}: ${inputs.length} inputs`);
  }
  
  await page.screenshot({ path: 'login_screenshot_spa.png' });
  console.log('Screenshot guardado');
  
  await browser.close();
})();
