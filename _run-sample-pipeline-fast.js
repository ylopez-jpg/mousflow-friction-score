/**
 * Ejecuta el pipeline rápido (sin capturas) para subir
 * las sesiones extraídas de la fecha 2026-07-28 al Google Sheet.
 */
import { execSync } from 'child_process';
import dotenv from 'dotenv';
dotenv.config();

// Forzar fila de inicio a 159 (después de tus 158 filas existentes)
process.env.GOOGLE_SHEETS_START_ROW = '159';
process.env.GOOGLE_SHEETS_MODE = 'append';

console.log('🤖 Generando análisis consolidado final (usando metadata y sin capturas)...');
try {
  // 1. Ejecutar análisis consolidado con la metadata de report_rows.json
  execSync('node analyze-consolidated.js', { stdio: 'inherit' });

  // 2. Subir a Google Sheets
  console.log('\n📤 Subiendo resultados al final del Sheet (Fila 159)...');
  execSync('node google-sheets.js report_rows_enriched.json', { stdio: 'inherit' });

  console.log('\n🎉 ¡Pipeline rápido completado! Dos sesiones agregadas al final del Google Sheet.');
} catch (error) {
  console.error('\n❌ Error:', error.message);
}
