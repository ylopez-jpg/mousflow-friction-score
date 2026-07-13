const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ 
    headless: false,
    args: ['--disable-blink-features=AutomationControlled']
  });
  const page = await browser.newPage();
  
  console.log('Abriendo login de Mouseflow en modo visible...');
  console.log('Por favor, verifica si el formulario aparece.');
  
  await page.goto('https://app.mouseflow.com/login', { waitUntil: 'networkidle', timeout: 30000 });
  
  // Esperar 30 segundos para que el usuario vea
  await page.waitForTimeout(30000);
  
  const inputs = await page.locator('input').count();
  const forms = await page.locator('form').count();
  console.log(`Inputs: ${inputs}, Forms: ${forms}`);
  
  await browser.close();
})();
