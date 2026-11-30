/**
 * Servidor estático mínimo, sem dependências, para desenvolvimento local.
 *
 * O Service Worker só funciona em http://localhost ou HTTPS. Abrir o
 * index.html com file:// não registra o SW e quebra o modo offline.
 *
 * Uso: npm start   (ou: node scripts/dev-server.mjs)
 * Porta: 5173 (altere com a variável de ambiente PORT)
 */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REQUESTED_PORT = Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 5173;
const HOST = '127.0.0.1';
const MAX_PORT_ATTEMPTS = 20;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.icc': 'application/vnd.iccprofile',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${HOST}`);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';

    const filePath = path.resolve(ROOT, `.${pathname}`);
    // Impede acesso fora da pasta do projeto.
    if (!filePath.startsWith(ROOT + path.sep) && filePath !== ROOT) {
      res.writeHead(403).end('Acesso negado');
      return;
    }

    const info = await stat(filePath);
    if (!info.isFile()) {
      res.writeHead(404).end('Não encontrado');
      return;
    }

    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': body.length,
      // Sem cache no servidor de dev para o SW detectar atualizações.
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Não encontrado');
  }
});

/** Sobe na porta pedida ou na próxima livre (5173, 5174, …). */
function listen(port, attempt = 0) {
  server.once('error', (error) => {
    if (error.code === 'EADDRINUSE' && attempt < MAX_PORT_ATTEMPTS) {
      listen(port + 1, attempt + 1);
      return;
    }
    console.error('Não foi possível iniciar o servidor:', error.message);
    process.exitCode = 1;
  });

  server.listen(port, HOST, () => {
    console.log(`Juntar PDFs rodando em http://localhost:${port}`);
    console.log('Pressione Ctrl+C para parar.');
  });
}

listen(REQUESTED_PORT);
