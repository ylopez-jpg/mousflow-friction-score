import { readFileSync } from 'fs';

const sheetDataPath = 'c:/Users/DianaCruzRosales/.gemini/antigravity-ide/brain/b4422057-cf71-4056-a477-ea3c1bba362e/scratch/sheet_data.json';
const rows = JSON.parse(readFileSync(sheetDataPath, 'utf8'));

console.log(`Analyzing rows from 74 (index 73) onwards. Total rows: ${rows.length}`);

const afterMarkerRows = [];
for (let i = 73; i < rows.length; i++) {
  const row = rows[i];
  if (!row || row.length === 0) {
    afterMarkerRows.push({ index: i, empty: true });
  } else {
    afterMarkerRows.push({
      index: i,
      rowNum: i + 1,
      date: row[0] || '',
      product: row[1] || '',
      platform: row[2] || '',
      so: row[3] || '',
      etapa: row[4] || '',
      pages: row[5] || '',
      friction: row[6] || '',
      origen: row[7] || '',
      campana: row[8] || '',
      timeReal: row[9] || '',
      details: row[10] || '',
      url: row[11] || '',
      m: row[12] || '',
      n: row[13] || ''
    });
  }
}

console.log(JSON.stringify(afterMarkerRows, null, 2));
