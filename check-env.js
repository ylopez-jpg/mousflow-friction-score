import dotenv from 'dotenv';

dotenv.config();

const REQUIRED_VARS = [
  'MOUSEFLOW_API_URL',
  'MOUSEFLOW_WEBSITE_ID',
  'MOUSEFLOW_EMAIL',
  'MOUSEFLOW_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_SHEETS_ID',
  'GOOGLE_SHEETS_TAB',
  'GOOGLE_SERVICE_ACCOUNT_FILE',
];

const SENSITIVE_KEYS = new Set([
  'MOUSEFLOW_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_SERVICE_ACCOUNT_FILE',
]);

function mask(value) {
  if (!value || value.length < 4) return value ? '****' : '(vacío)';
  return value.substring(0, 4) + '****';
}

console.log('========================================');
console.log('Mouseflow UX Analyzer - Paso 4');
console.log('Revisión de variables de entorno');
console.log('========================================\n');

const present = [];
const missing = [];

for (const key of REQUIRED_VARS) {
  const raw = process.env[key];
  const hasValue = raw && raw.trim().length > 0;

  if (hasValue) {
    present.push(key);
    const display = SENSITIVE_KEYS.has(key) ? mask(raw) : raw;
    console.log(`  [OK]  ${key} = ${display}`);
  } else {
    missing.push(key);
    console.log(`  [FALTA] ${key}`);
  }
}

console.log('\n========================================');
console.log('Resumen');
console.log('========================================');
console.log(`Configuradas: ${present.length}/${REQUIRED_VARS.length}`);
console.log(`Faltantes: ${missing.length}`);

if (missing.length > 0) {
  console.log('\nVariables faltantes:');
  for (const key of missing) {
    console.log(`  - ${key}`);
  }
  process.exit(1);
} else {
  console.log('\nTodas las variables están configuradas correctamente.');
  process.exit(0);
}
