import dotenv from 'dotenv';
import { writeFileSync } from 'fs';

dotenv.config();

const API_URL = process.env.MOUSEFLOW_API_URL || 'https://api-us.mouseflow.com/';
const WEBSITE_ID = process.env.MOUSEFLOW_WEBSITE_ID || '24c1aed8-bcae-4d1e-9db0-0b0e5fdbcc19';
const EMAIL = process.env.MOUSEFLOW_EMAIL || 'ylopez@tiprotec.com';
const API_KEY = process.env.MOUSEFLOW_API_KEY || '67EB452A143340EEA75B706D75F327A7';
const basicAuth = 'Basic ' + Buffer.from(`${EMAIL}:${API_KEY}`).toString('base64');
const baseUrl = API_URL.replace(/\/$/, '');

async function fetchAllForms() {
  console.log('Fetching forms list from Mouseflow...');
  const listRes = await fetch(`${baseUrl}/websites/${WEBSITE_ID}/forms`, {
    headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
  });

  if (!listRes.ok) {
    throw new Error(`HTTP Error ${listRes.status}: ${listRes.statusText}`);
  }

  const formsList = await listRes.json();
  console.log(`Found ${formsList.length} forms configured in Mouseflow.`);

  const detailedForms = [];

  for (const item of formsList) {
    const formId = item.formId;
    console.log(`Fetching details for form: ${item.alias || formId} (${urlShort(item.url)})...`);
    try {
      const detailRes = await fetch(`${baseUrl}/websites/${WEBSITE_ID}/forms/${formId}`, {
        headers: { 'Authorization': basicAuth, 'Content-Type': 'application/json' }
      });

      if (detailRes.ok) {
        const detail = await detailRes.json();
        detailedForms.push(detail);
      } else {
        detailedForms.push(item);
      }
    } catch (e) {
      console.error(`Failed to fetch form ${formId}:`, e.message);
      detailedForms.push(item);
    }
  }

  return detailedForms;
}

function urlShort(url) {
  if (!url) return 'Unknown';
  return url.replace('https://', '').replace('http://', '').replace('www.', '');
}

function processFormsReport(forms) {
  console.log('\n--- PROCESSING MOUSEFLOW FORM FIELD METRICS ---\n');

  const summary = forms.map(f => {
    const visits = f.visits || 0;
    const interactions = f.interactions || 0;
    const submits = f.submits || 0;
    const success = f.success || 0;

    const interactionRate = visits > 0 ? ((interactions / visits) * 100).toFixed(2) + '%' : '0.00%';
    const submitRate = interactions > 0 ? ((submits / interactions) * 100).toFixed(2) + '%' : '0.00%';

    const fields = (f.fields || []).map(fd => ({
      name: fd.alias || fd.target,
      type: fd.type || 'text',
      interactions: fd.interactions || 0,
      avgTimeMs: fd.duration || 0,
      startTimeMs: fd.startTime || 0,
      droppedCount: fd.dropped || 0,
      blanks: fd.blanks || 0,
      refills: fd.refills || 0
    })).sort((a, b) => b.droppedCount - a.droppedCount);

    const highestDropField = fields.length > 0 ? fields[0] : null;

    return {
      formId: f.formId,
      alias: f.alias || 'Form sin alias',
      url: f.url || '',
      category: getCategoryFromUrl(f.url),
      visits,
      interactions,
      interactionRate,
      submits,
      submitRate,
      success,
      fieldsCount: fields.length,
      highestDropField: highestDropField ? `${highestDropField.name} (${highestDropField.droppedCount} abandons)` : 'N/A',
      fields
    };
  });

  return summary;
}

function getCategoryFromUrl(url) {
  if (!url) return 'General / Widget';
  const clean = url.toLowerCase();
  if (clean.includes('/moto')) return 'Motos (/seguros/moto)';
  if (clean.includes('/mascotas')) return 'Mascotas (/seguros/mascotas)';
  if (clean.includes('/auto')) return 'Autos (/seguros/auto)';
  if (clean.includes('/ciclistas')) return 'Ciclistas (/seguros/ciclistas)';
  if (clean.includes('/gastos-medicos')) return 'Gastos Médicos';
  if (clean.includes('/vida')) return 'Vida';
  if (clean.includes('app.woowtodobien.com')) return 'WOOW App Portal';
  return urlShort(url);
}

async function main() {
  const forms = await fetchAllForms();
  const report = processFormsReport(forms);

  writeFileSync('mouseflow_all_forms_report.json', JSON.stringify({
    fetchedAt: new Date().toISOString(),
    totalForms: report.length,
    forms: report
  }, null, 2));

  console.log('\n=== MOUSEFLOW FORMS ANALYTICS SUMMARY ===\n');
  console.table(report.map(r => ({
    Form: r.alias,
    Category: r.category,
    Visits: r.visits,
    Interactions: r.interactions,
    'Interact %': r.interactionRate,
    Submits: r.submits,
    'Submit %': r.submitRate,
    'Main Dropoff Field': r.highestDropField
  })));
}

main().catch(console.error);
