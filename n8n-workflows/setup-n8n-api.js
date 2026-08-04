/**
 * setup-n8n-api.js
 *
 * Importa los workflows de Mouseflow a tu instancia de n8n vía API REST.
 *
 * Uso:
 *   node n8n-workflows/setup-n8n-api.js                     # Importa todos los workflows
 *   node n8n-workflows/setup-n8n-api.js --only=1            # Solo Workflow 1 (Comentarios)
 *   node n8n-workflows/setup-n8n-api.js --only=2            # Solo Workflow 2 (Pipeline Diario)
 *   node n8n-workflows/setup-n8n-api.js --only=3            # Solo Workflow 3 (Resumen Semanal)
 *   node n8n-workflows/setup-n8n-api.js --list              # Lista workflows existentes
 *   node n8n-workflows/setup-n8n-api.js --activate          # Importa y activa los workflows
 */

import dotenv from 'dotenv';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ─── Configuración ───────────────────────────────────────────────
const N8N_URL = (process.env.N8N || '').replace(/\/$/, '');
// Soporta N8N_TOKEN (nuevo) o TOKEN (legacy) o CONTRASEÑA
const N8N_TOKEN = process.env.N8N_TOKEN || process.env.TOKEN || '';

if (!N8N_URL) {
  console.error('Error: La variable N8N no está configurada en .env');
  console.error('Ejemplo: N8N=https://tu-instancia-n8n.com');
  process.exit(1);
}

if (!N8N_TOKEN) {
  console.error('Error: La variable N8N_TOKEN no está configurada en .env');
  console.error('Este es el API Key de tu instancia n8n.');
  console.error('Obtenerlo: n8n Settings → API → Create API Key');
  process.exit(1);
}

const API_BASE = `${N8N_URL}/api/v1`;
const headers = {
  'Content-Type': 'application/json',
  'X-N8N-API-KEY': N8N_TOKEN,
};

// ─── Parsear argumentos ──────────────────────────────────────────
const args = process.argv.slice(2);
const onlyArg = args.find(a => a.startsWith('--only='));
const onlyWorkflow = onlyArg ? parseInt(onlyArg.split('=')[1], 10) : null;
const listOnly = args.includes('--list');
const activateAfter = args.includes('--activate');

// ─── Definición de workflows ─────────────────────────────────────
const WORKFLOWS = [
  {
    id: 1,
    name: 'Workflow 1: Trigger por Comentarios',
    file: 'workflow-1-comment-trigger.json',
    description: 'Reactivo: detecta comentarios nuevos cada 15 min, re-analiza con Gemini',
  },
  {
    id: 2,
    name: 'Workflow 2: Pipeline Diario',
    file: 'workflow-2-daily-pipeline.json',
    description: 'Cron 8 AM: ejecuta pipeline completo del día anterior',
  },
  {
    id: 3,
    name: 'Workflow 3: Resumen Semanal',
    file: 'workflow-3-weekly-summary.json',
    description: 'Cron Lunes 9 AM: genera resumen ejecutivo con Gemini',
  },
];

// ─── Funciones API ───────────────────────────────────────────────

// Variable global para almacenar headers de auth (cookie o API key)
let authHeaders = {};
let authMethod = 'none';

async function testConnection() {
  // Intento 1: Cookie-based auth (login con email + password)
  console.log('  Intentando autenticación por sesión (login)...');
  try {
    const loginRes = await fetch(`${API_BASE.replace('/api/v1', '')}/rest/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        emailOrLdapLoginId: process.env.N8N_EMAIL || process.env.MOUSEFLOW_EMAIL || '',
        password: N8N_TOKEN,
      }),
    });

    if (loginRes.ok) {
      const loginData = await loginRes.json();
      const setCookies = loginRes.headers.getSetCookie ? loginRes.headers.getSetCookie() : [];
      const cookieStr = setCookies.map(c => c.split(';')[0]).join('; ');

      // n8n puede devolver un token en el body o un cookie de sesión
      if (cookieStr) {
        authHeaders = { 'Cookie': cookieStr, 'Content-Type': 'application/json' };
        authMethod = 'cookie';
        console.log('  ✅ Login exitoso (cookie session)');
        console.log(`     Usuario: ${loginData.data?.firstName || ''} ${loginData.data?.lastName || ''}`);
      }

      // Verificar que funciona listando workflows
      const testRes = await fetch(`${API_BASE.replace('/api/v1', '')}/rest/workflows?limit=1`, {
        headers: authHeaders,
      });
      if (testRes.ok) {
        const testData = await testRes.json();
        console.log(`     Workflows en n8n: ${testData.count || testData.data?.length || '?'}`);
        return true;
      }
    }
  } catch (err) {
    console.log(`  ⚠️  Login por sesión falló: ${err.message}`);
  }

  // Intento 2: API Key header
  console.log('  Intentando autenticación por API Key...');
  try {
    const res = await fetch(`${API_BASE}/workflows?limit=1`, {
      headers: { 'X-N8N-API-KEY': N8N_TOKEN, 'Content-Type': 'application/json' },
    });
    if (res.ok) {
      authHeaders = { 'X-N8N-API-KEY': N8N_TOKEN, 'Content-Type': 'application/json' };
      authMethod = 'apikey';
      const data = await res.json();
      console.log('  ✅ Conexión con API Key exitosa');
      console.log(`     Workflows existentes: ${data.count || data.data?.length || '?'}`);
      return true;
    }
  } catch (err) {
    console.log(`  ⚠️  API Key falló: ${err.message}`);
  }

  console.error('\\n❌ No se pudo autenticar con n8n.');
  console.error('   Verifica N8N_TOKEN en .env');
  return false;
}

function getEndpoint(path) {
  // Cookie auth usa /rest/, API key usa /api/v1/
  if (authMethod === 'cookie') return `${N8N_URL}/rest/${path}`;
  return `${API_BASE}/${path}`;
}

async function listWorkflows() {
  const res = await fetch(getEndpoint('workflows'), { headers: authHeaders });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const workflows = data.data || data;
  console.log(`\nWorkflows en n8n (${Array.isArray(workflows) ? workflows.length : '?'}):`); 
  if (Array.isArray(workflows)) {
    for (const wf of workflows) {
      const status = wf.active ? '🟢 Activo' : '⚪ Inactivo';
      console.log(`  ${status}  [${wf.id}] ${wf.name}`);
    }
  }
  return workflows;
}

async function importWorkflow(workflowDef) {
  const filePath = join(__dirname, workflowDef.file);
  let workflowJson;

  try {
    workflowJson = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error(`  ❌ No se pudo leer ${workflowDef.file}: ${err.message}`);
    return null;
  }

  // Inyectar variables de entorno como settings del workflow
  // n8n usa el concepto de "environment variables" que se configuran en la instancia
  console.log(`  📦 Importando "${workflowJson.name}"...`);

  try {
    const res = await fetch(getEndpoint('workflows'), {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(workflowJson),
    });

    if (!res.ok) {
      const errorText = await res.text();
      if (res.status === 409 || errorText.includes('duplicate') || errorText.includes('already exists')) {
        console.log(`  ⚠️  Ya existe un workflow con ese nombre. Saltando...`);
        return null;
      }
      throw new Error(`HTTP ${res.status}: ${errorText}`);
    }

    const created = await res.json();
    const wfData = created.data || created;
    console.log(`  ✅ Importado exitosamente`);
    console.log(`     ID: ${wfData.id}`);
    console.log(`     URL: ${N8N_URL}/workflow/${wfData.id}`);
    return wfData;
  } catch (err) {
    console.error(`  ❌ Error al importar: ${err.message}`);
    return null;
  }
}

async function activateWorkflow(workflowId) {
  try {
    // Intentar con PATCH (funciona en la mayoría de versiones de n8n)
    const res = await fetch(getEndpoint(`workflows/${workflowId}`), {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ active: true }),
    });
    if (res.ok) {
      console.log(`  🟢 Workflow ${workflowId} activado`);
      return true;
    }

    // Fallback: POST /activate
    const res2 = await fetch(getEndpoint(`workflows/${workflowId}/activate`), {
      method: 'POST',
      headers: authHeaders,
    });
    if (res2.ok) {
      console.log(`  🟢 Workflow ${workflowId} activado`);
      return true;
    }

    throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    console.error(`  ⚠️  No se pudo activar automáticamente: ${err.message}`);
    console.error(`     Actívalo manualmente en: ${N8N_URL}/workflow/${workflowId}`);
    return false;
  }
}

// ─── Main ────────────────────────────────────────────────────────

async function main() {
  console.log('='.repeat(60));
  console.log('Setup n8n - Mouseflow Friction Score Analyzer');
  console.log('='.repeat(60));
  console.log(`n8n URL: ${N8N_URL}`);
  console.log('');

  // 1. Probar conexión
  const connected = await testConnection();
  if (!connected) process.exit(1);

  // 2. Listar workflows existentes
  if (listOnly) {
    await listWorkflows();
    process.exit(0);
  }

  // 3. Filtrar workflows a importar
  const toImport = onlyWorkflow
    ? WORKFLOWS.filter(w => w.id === onlyWorkflow)
    : WORKFLOWS;

  if (toImport.length === 0) {
    console.error(`Error: Workflow --only=${onlyWorkflow} no encontrado.`);
    process.exit(1);
  }

  console.log(`\nWorkflows a importar: ${toImport.length}`);
  for (const w of toImport) {
    console.log(`  ${w.id}. ${w.name} — ${w.description}`);
  }

  // 4. Importar
  console.log('\n' + '─'.repeat(60));
  const imported = [];

  for (const wf of toImport) {
    console.log(`\n[${wf.id}/3] ${wf.name}`);
    const result = await importWorkflow(wf);
    if (result) {
      imported.push(result);

      // Activar si se pidió
      if (activateAfter) {
        await activateWorkflow(result.id);
      }
    }
  }

  // 5. Resumen
  console.log('\n' + '='.repeat(60));
  console.log('Resumen de Importación');
  console.log('='.repeat(60));
  console.log(`Importados exitosamente: ${imported.length}/${toImport.length}`);

  if (imported.length > 0) {
    console.log('\nWorkflows importados:');
    for (const wf of imported) {
      console.log(`  🔗 ${wf.name}: ${N8N_URL}/workflow/${wf.id}`);
    }

    console.log('\n📋 Pasos siguientes:');
    console.log('  1. Abre cada workflow en n8n y configura las credenciales:');
    console.log('     - Google Sheets: OAuth2 o Service Account');
    console.log('     - SMTP: Para notificaciones por email');
    console.log('  2. Configura las Variables de Entorno en n8n:');
    console.log('     Settings → Variables → Agregar:');
    console.log(`     - GOOGLE_SHEETS_ID = ${process.env.GOOGLE_SHEETS_ID || 'tu-sheets-id'}`);
    console.log(`     - GEMINI_API_KEY = ${process.env.GEMINI_API_KEY ? '(ya configurada)' : 'tu-gemini-key'}`);
    console.log(`     - NOTIFICATION_EMAIL = tu-email@empresa.com`);
    console.log(`     - PROJECT_PATH = ${process.cwd()}`);
    console.log('  3. Activa los workflows que desees usar');
    if (!activateAfter) {
      console.log('     (Tip: usa --activate para activarlos automáticamente)');
    }
  }

  console.log('\n' + '='.repeat(60));
}

main().catch(err => {
  console.error('\n[FATAL]', err.message);
  process.exit(1);
});
