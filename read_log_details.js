import { readFileSync } from 'fs';

const logPath = 'C:/Users/DianaCruzRosales/.gemini/antigravity-ide/brain/b4422057-cf71-4056-a477-ea3c1bba362e/.system_generated/tasks/task-217.log';
try {
  const content = readFileSync(logPath, 'utf8');
  console.log(`Log length: ${content.length} chars, ${content.split('\n').length} lines`);
  
  // Print all lines containing Error or Quota
  const lines = content.split('\n');
  console.log('--- Errors or Quota logs in task-217.log ---');
  lines.forEach((line, idx) => {
    if (line.includes('Error') || line.includes('Quota') || line.includes('exceeded') || line.includes('rate') || line.includes('limit')) {
      console.log(`Line ${idx + 1}: ${line}`);
    }
  });
  
  console.log('--- Last 20 lines ---');
  console.log(lines.slice(-20).join('\n'));
} catch (err) {
  console.error('Error reading log file:', err);
}
