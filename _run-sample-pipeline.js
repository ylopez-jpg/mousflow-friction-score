/**
 * Ejecuta el pipeline completo de Mouseflow del 28 de julio de 2026
 * forzando que se escriba al final del Google Sheet (fila 159).
 */
import { execSync } from 'child_process';
import dotenv from 'dotenv';
dotenv.config();

// Forzar la fila de inicio en 159 en las variables de entorno para que el script de google-sheets no pregunte
process.env.GOOGLE_SHEETS_START_ROW = '159';
process.env.GOOGLE_SHEETS_MODE = 'append';

console.log('🚀 Iniciando extracción de Mouseflow para 2026-07-28...');
try {
  // 1. Extraer sesiones
  execSync('node mouseflow.js --date=2026-07-28', { stdio: 'inherit' });

  // 2. Filtrar fricción
  console.log('\n🔍 Filtrando sesiones con alta fricción...');
  execSync('node filter-friction.js', { stdio: 'inherit' });

  // 3. Crear reporte base metadata
  console.log('\n📊 Generando reporte base...');
  execSync('node build-report.js', { stdio: 'inherit' });

  // 4. Capturar evidencia visual (Paso 2)
  console.log('\n📸 Capturando collages visuales en Downloads...');
  execSync('node capture-screenshots.js', { stdio: 'inherit' });

  // 5. Análisis visual individual (Gemini)
  console.log('\n🧠 Analizando capturas con Gemini Visual...');
  execSync('node gemini-visual.js', { stdio: 'inherit' });

  // 6. Consolidación de negocio con IA (Paso 3)
  console.log('\n🤖 Generando análisis consolidado final...');
  execSync('node analyze-consolidated.js', { stdio: 'inherit' });

  // 7. Subir a Google Sheets
  console.log('\n📤 Subiendo resultados nuevos a Google Sheets a partir de la fila 159...');
  execSync('node google-sheets.js report_rows_enriched.json', { stdio: 'inherit' });

  console.log('\n🎉 ¡Pipeline terminado exitosamente! Sesiones agregadas al final del Google Sheet.');
} catch (error) {
  console.error('\n❌ Error ejecutando el pipeline:', error.message);
}
