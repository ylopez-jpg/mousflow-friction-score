/**
 * launch-finetuning.js
 *
 * Guía interactiva y script para lanzar un job de fine-tuning de Gemini en Vertex AI.
 *
 * Prerequisitos:
 *   1. Tener `gcloud` CLI instalado y autenticado
 *   2. Proyecto de GCP con Vertex AI API habilitada y billing activo
 *   3. Un bucket de GCS con los archivos training_data.jsonl y validation_data.jsonl
 *
 * Uso:
 *   node launch-finetuning.js                    # Muestra instrucciones paso a paso
 *   node launch-finetuning.js --check             # Verifica prerequisitos
 *   node launch-finetuning.js --upload            # Sube archivos a GCS
 *   node launch-finetuning.js --launch            # Lanza el job de fine-tuning
 *
 * Variables de entorno opcionales:
 *   GCP_PROJECT_ID       - ID del proyecto de GCP
 *   GCS_BUCKET           - Nombre del bucket de GCS (sin gs://)
 *   GCP_REGION           - Región (default: us-central1)
 *   TUNING_BASE_MODEL    - Modelo base para fine-tuning (default: gemini-2.0-flash-lite-001)
 *   TUNING_EPOCHS        - Número de epochs (default: 3)
 *   TUNING_DISPLAY_NAME  - Nombre para el modelo tuneado (default: mouseflow-ux-analyzer-v1)
 */

import dotenv from 'dotenv';
import { existsSync, readFileSync } from 'fs';
import { execSync } from 'child_process';

dotenv.config();

const args = process.argv.slice(2);
const doCheck  = args.includes('--check');
const doUpload = args.includes('--upload');
const doLaunch = args.includes('--launch');

// ─── Configuración ───────────────────────────────────────────────
const PROJECT_ID    = process.env.GCP_PROJECT_ID    || '';
const GCS_BUCKET    = process.env.GCS_BUCKET        || '';
const REGION        = process.env.GCP_REGION         || 'us-central1';
const BASE_MODEL    = process.env.TUNING_BASE_MODEL  || 'gemini-2.0-flash-lite-001';
const EPOCHS        = process.env.TUNING_EPOCHS      || '3';
const DISPLAY_NAME  = process.env.TUNING_DISPLAY_NAME || 'mouseflow-ux-analyzer-v1';

const TRAIN_FILE = 'training_data.jsonl';
const VAL_FILE   = 'validation_data.jsonl';

// ─── Utilidades ──────────────────────────────────────────────────
function runCmd(cmd) {
  try {
    return execSync(cmd, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch (err) {
    return null;
  }
}

function fileLineCount(path) {
  try {
    return readFileSync(path, 'utf8').trim().split('\n').length;
  } catch {
    return 0;
  }
}

// ─── CHECK: Verificar prerequisitos ──────────────────────────────
function checkPrerequisites() {
  console.log('='.repeat(60));
  console.log('Verificación de Prerequisitos para Fine-Tuning');
  console.log('='.repeat(60));

  // 1. gcloud CLI
  const gcloudVersion = runCmd('gcloud --version');
  if (gcloudVersion) {
    console.log('✅ gcloud CLI instalado');
  } else {
    console.log('❌ gcloud CLI no encontrado');
    console.log('   Instala desde: https://cloud.google.com/sdk/docs/install');
    return false;
  }

  // 2. Autenticación
  const account = runCmd('gcloud auth list --filter=status:ACTIVE --format="value(account)"');
  if (account) {
    console.log(`✅ Autenticado como: ${account}`);
  } else {
    console.log('❌ No hay cuenta autenticada');
    console.log('   Ejecuta: gcloud auth login');
    return false;
  }

  // 3. Proyecto
  const project = PROJECT_ID || runCmd('gcloud config get-value project');
  if (project && project !== '(unset)') {
    console.log(`✅ Proyecto: ${project}`);
  } else {
    console.log('❌ No hay proyecto configurado');
    console.log('   Ejecuta: gcloud config set project TU_PROJECT_ID');
    console.log('   O agrega GCP_PROJECT_ID al archivo .env');
    return false;
  }

  // 4. Vertex AI API
  const apis = runCmd(`gcloud services list --enabled --filter="name:aiplatform.googleapis.com" --format="value(name)" --project=${project}`);
  if (apis && apis.includes('aiplatform')) {
    console.log('✅ Vertex AI API habilitada');
  } else {
    console.log('⚠️  Vertex AI API posiblemente no habilitada');
    console.log(`   Ejecuta: gcloud services enable aiplatform.googleapis.com --project=${project}`);
  }

  // 5. Archivos de entrenamiento
  if (existsSync(TRAIN_FILE)) {
    const trainLines = fileLineCount(TRAIN_FILE);
    console.log(`✅ ${TRAIN_FILE}: ${trainLines} ejemplos`);
  } else {
    console.log(`❌ ${TRAIN_FILE} no existe. Ejecuta: node export-training-data.js`);
    return false;
  }

  if (existsSync(VAL_FILE)) {
    const valLines = fileLineCount(VAL_FILE);
    console.log(`✅ ${VAL_FILE}: ${valLines} ejemplos`);
  } else {
    console.log(`❌ ${VAL_FILE} no existe. Ejecuta: node export-training-data.js`);
    return false;
  }

  // 6. Bucket GCS
  if (GCS_BUCKET) {
    console.log(`✅ Bucket GCS configurado: gs://${GCS_BUCKET}`);
  } else {
    console.log('⚠️  GCS_BUCKET no configurado en .env');
    console.log(`   Crea uno: gcloud storage buckets create gs://mouseflow-finetuning-${project} --location=${REGION}`);
    console.log('   Y agrega GCS_BUCKET=mouseflow-finetuning-... al .env');
  }

  console.log('\n' + '='.repeat(60));
  return true;
}

// ─── UPLOAD: Subir archivos a GCS ────────────────────────────────
function uploadToGCS() {
  if (!GCS_BUCKET) {
    console.error('❌ GCS_BUCKET no está configurado en .env');
    console.error('   Agrega: GCS_BUCKET=tu-bucket-name');
    process.exit(1);
  }

  console.log('='.repeat(60));
  console.log('Subiendo archivos a Google Cloud Storage');
  console.log('='.repeat(60));

  const gcsPath = `gs://${GCS_BUCKET}/finetuning`;

  for (const file of [TRAIN_FILE, VAL_FILE]) {
    if (!existsSync(file)) {
      console.error(`❌ ${file} no existe. Ejecuta: node export-training-data.js`);
      process.exit(1);
    }

    console.log(`Subiendo ${file} → ${gcsPath}/${file}...`);
    const result = runCmd(`gcloud storage cp ${file} ${gcsPath}/${file}`);
    if (result !== null) {
      console.log(`✅ ${file} subido exitosamente`);
    } else {
      console.error(`❌ Error subiendo ${file}`);
      process.exit(1);
    }
  }

  console.log('\n✅ Archivos subidos a GCS');
  console.log(`   Training: ${gcsPath}/${TRAIN_FILE}`);
  console.log(`   Validation: ${gcsPath}/${VAL_FILE}`);
}

// ─── LAUNCH: Lanzar el job de fine-tuning ────────────────────────
function launchFineTuning() {
  const project = PROJECT_ID || runCmd('gcloud config get-value project');
  if (!project || project === '(unset)') {
    console.error('❌ No hay proyecto GCP configurado');
    process.exit(1);
  }
  if (!GCS_BUCKET) {
    console.error('❌ GCS_BUCKET no configurado');
    process.exit(1);
  }

  const gcsPath = `gs://${GCS_BUCKET}/finetuning`;

  console.log('='.repeat(60));
  console.log('Lanzando Job de Fine-Tuning en Vertex AI');
  console.log('='.repeat(60));
  console.log(`Proyecto: ${project}`);
  console.log(`Región: ${REGION}`);
  console.log(`Modelo base: ${BASE_MODEL}`);
  console.log(`Nombre del modelo: ${DISPLAY_NAME}`);
  console.log(`Epochs: ${EPOCHS}`);
  console.log(`Training data: ${gcsPath}/${TRAIN_FILE}`);
  console.log(`Validation data: ${gcsPath}/${VAL_FILE}`);
  console.log('');

  const cmd = [
    'gcloud ai tuning-jobs create',
    `--region=${REGION}`,
    `--base-model=${BASE_MODEL}`,
    `--training-dataset-uri=${gcsPath}/${TRAIN_FILE}`,
    `--validation-dataset-uri=${gcsPath}/${VAL_FILE}`,
    `--tuned-model-display-name="${DISPLAY_NAME}"`,
    `--epoch-count=${EPOCHS}`,
    `--learning-rate-multiplier=1.0`,
    `--project=${project}`
  ].join(' ');

  console.log('Comando a ejecutar:');
  console.log(`  ${cmd}\n`);

  try {
    const result = execSync(cmd, { encoding: 'utf8', stdio: 'inherit' });
    console.log('\n✅ Job de fine-tuning creado exitosamente');
    console.log('   Monitorea el progreso en: https://console.cloud.google.com/vertex-ai/generative/tuning');
  } catch (err) {
    console.error('\n❌ Error al lanzar el job:', err.message);
    process.exit(1);
  }
}

// ─── INSTRUCCIONES (default) ─────────────────────────────────────
function showInstructions() {
  const trainLines = existsSync(TRAIN_FILE) ? fileLineCount(TRAIN_FILE) : 0;
  const valLines = existsSync(VAL_FILE) ? fileLineCount(VAL_FILE) : 0;

  console.log(`
${'═'.repeat(60)}
 GUÍA DE FINE-TUNING DE GEMINI PARA MOUSEFLOW UX ANALYZER
${'═'.repeat(60)}

Estado actual del dataset:
  • training_data.jsonl:   ${trainLines > 0 ? `${trainLines} ejemplos ✅` : 'No generado ❌'}
  • validation_data.jsonl: ${valLines > 0 ? `${valLines} ejemplos ✅` : 'No generado ❌'}

${'─'.repeat(60)}
PASO 1: Verificar prerequisitos
${'─'.repeat(60)}
  node launch-finetuning.js --check

${'─'.repeat(60)}
PASO 2: Configurar variables en .env
${'─'.repeat(60)}
  Agrega estas líneas al archivo .env:

  GCP_PROJECT_ID=tu-project-id
  GCS_BUCKET=mouseflow-finetuning
  GCP_REGION=us-central1
  TUNING_BASE_MODEL=gemini-2.0-flash-lite-001
  TUNING_EPOCHS=3
  TUNING_DISPLAY_NAME=mouseflow-ux-analyzer-v1

${'─'.repeat(60)}
PASO 3: Crear bucket de GCS (una sola vez)
${'─'.repeat(60)}
  gcloud storage buckets create gs://mouseflow-finetuning --location=us-central1

${'─'.repeat(60)}
PASO 4: Subir archivos a GCS
${'─'.repeat(60)}
  node launch-finetuning.js --upload

${'─'.repeat(60)}
PASO 5: Lanzar el job de fine-tuning
${'─'.repeat(60)}
  node launch-finetuning.js --launch

${'─'.repeat(60)}
PASO 6: Integrar modelo tuneado en el pipeline
${'─'.repeat(60)}
  Una vez completado el job (típicamente 1-3 horas):
  1. Obtén el endpoint ID desde la consola de Vertex AI
  2. Agrega a .env: TUNED_MODEL_ENDPOINT=projects/PROJECT/locations/REGION/endpoints/ENDPOINT
  3. El pipeline usará automáticamente el modelo tuneado

${'═'.repeat(60)}
`);
}

// ─── Main ────────────────────────────────────────────────────────
if (doCheck) {
  checkPrerequisites();
} else if (doUpload) {
  uploadToGCS();
} else if (doLaunch) {
  launchFineTuning();
} else {
  showInstructions();
}
