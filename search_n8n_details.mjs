import dotenv from 'dotenv';
import { readFileSync, writeFileSync } from 'fs';

dotenv.config();

const N8N_HOST = process.env.N8N_HOST || 'http://localhost:5678';
const N8N_API_KEY = process.env.N8N_API_KEY;

async function main() {
  const summaryFile = '/Users/ov/.gemini/antigravity/brain/bb743ce0-f40c-4364-b5b5-ed8acadf2d8a/.system_generated/steps/208/output.txt';
  const data = JSON.parse(readFileSync(summaryFile, 'utf8'));
  const workflows = data.data.workflows || [];

  console.log(`Checking ${workflows.length} workflows in detail...`);

  const results = [];

  for (const wf of workflows) {
    try {
      const res = await fetch(`http://localhost:5678/api/v1/workflows/${wf.id}`, {
        headers: { 'X-N8N-API-KEY': N8N_API_KEY || '' }
      });
      if (res.ok) {
        const fullWf = await res.json();
        const jsonStr = JSON.stringify(fullWf).toLowerCase();
        
        const matches = [];
        if (jsonStr.includes('hubspot')) matches.push('hubspot');
        if (jsonStr.includes('registro_woow')) matches.push('registro_woow');
        if (jsonStr.includes('registro')) matches.push('registro');
        if (jsonStr.includes('woowbusquedas')) matches.push('woowbusquedas');
        if (jsonStr.includes('busqueda')) matches.push('busqueda');
        if (jsonStr.includes('firebase')) matches.push('firebase');
        if (jsonStr.includes('posthog')) matches.push('posthog');

        if (matches.length > 0) {
          results.push({
            id: wf.id,
            name: wf.name,
            matches
          });
        }
      }
    } catch (e) {
      // ignore
    }
  }

  console.log(`Found ${results.length} matching workflows:`);
  console.log(JSON.stringify(results, null, 2));
}

main().catch(console.error);
