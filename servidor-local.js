// servidor-local.js
// Servidor HTTP simple para servir el reporte en localhost

import { createServer } from 'http';
import { readFileSync, existsSync } from 'fs';
import { join, extname, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = 3456;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css',
  '.js':   'application/javascript',
  '.json': 'application/json',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
};

const server = createServer((req, res) => {
  // Ruta por default → reporte_friccion_julio2026.html
  let filePath = req.url === '/' 
    ? join(__dirname, 'reporte_friccion_julio2026.html')
    : join(__dirname, req.url);

  const ext = extname(filePath);
  const contentType = MIME[ext] || 'text/plain';

  if (!existsSync(filePath)) {
    res.writeHead(404);
    res.end('Archivo no encontrado: ' + req.url);
    return;
  }

  try {
    const content = readFileSync(filePath);
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  } catch (e) {
    res.writeHead(500);
    res.end('Error: ' + e.message);
  }
});

server.listen(PORT, () => {
  console.log('\n✅ Servidor local iniciado\n');
  console.log(`   👉 http://localhost:${PORT}`);
  console.log(`   👉 http://localhost:${PORT}/reporte_friccion_julio2026.html`);
  console.log('\n   Presiona Ctrl+C para detener\n');
});
