import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

const input = await FileBlob.load('C:/Users/DianaCruzRosales/.codex/plugins/cache/openai-curated-remote/openai-templates/0.1.0/skills/artifact-template-analytics-dashboard/assets/reference.xlsx');
const workbook = await SpreadsheetFile.importXlsx(input);
const inspected = await workbook.inspect({ kind: 'sheet', include: 'id,name' });
console.log(inspected.ndjson);
for (const sheetName of ['Dashboard', 'Data', 'Datos']) {
  try {
    const preview = await workbook.inspect({ kind: 'table', range: `${sheetName}!A1:Z30`, include: 'values,formulas', tableMaxRows: 30, tableMaxCols: 26 });
    console.log(`--- ${sheetName} ---\n${preview.ndjson}`);
  } catch {}
}
