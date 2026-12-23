// Zero-dependency static server + live state relay (Server-Sent Events).
// The GM console POSTs game state; every display window receives it instantly.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 5173;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

let state = null;
const clients = new Set();

function broadcast() {
  const msg = `data: ${JSON.stringify(state)}\n\n`;
  for (const res of clients) res.write(msg);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/state') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(state));
    }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 2e6) req.destroy();
      });
      req.on('end', () => {
        try {
          const next = JSON.parse(body);
          // Ignore out-of-order (older) updates.
          if (!state || !next || (next.rev ?? 0) >= (state.rev ?? 0)) {
            state = next;
            broadcast();
          }
          res.writeHead(204).end();
        } catch {
          res.writeHead(400).end('bad json');
        }
      });
      return;
    }
    return res.writeHead(405).end();
  }

  if (url.pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('retry: 1500\n\n');
    if (state) res.write(`data: ${JSON.stringify(state)}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  let p = url.pathname;
  if (p === '/') p = '/index.html';
  if (p === '/display') p = '/display.html';
  const file = path.normalize(path.join(ROOT, decodeURIComponent(p)));
  if (!file.startsWith(ROOT)) return res.writeHead(403).end();
  fs.readFile(file, (err, data) => {
    if (err) return res.writeHead(404).end('Not found');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

setInterval(() => {
  for (const res of clients) res.write(': ping\n\n');
}, 20000);

let port = PORT;
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && port < PORT + 10) {
    console.log(`⚠️  Port ${port} is busy (is the game already running in another terminal?) — trying ${port + 1}…`);
    port++;
    setTimeout(() => server.listen(port, '0.0.0.0'), 100);
  } else {
    console.error(`\n❌  Could not start the server: ${err.message}\n`);
    process.exit(1);
  }
});

server.listen(port, '0.0.0.0');
server.on('listening', () => {
  const PORT = port;
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
  console.log('\n🎄  The Great Christmas Heist is running!\n');
  console.log(`   GM Console : http://localhost:${PORT}/`);
  console.log(`   Display    : http://localhost:${PORT}/display`);
  for (const ip of lan) console.log(`   On Wi-Fi   : http://${ip}:${PORT}/display  (for a TV / second device)`);
  console.log('\n   Press Ctrl+C to stop.\n');
});
