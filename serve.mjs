// Minimal local server. Usage: node serve.mjs [port]
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { join, normalize, extname } from 'node:path';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp4': 'video/mp4' };
const root = new URL(process.env.ROOT ?? './app/', import.meta.url).pathname, port = +(process.argv[2] ?? 8080);
createServer(async (q, r) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (q.method !== 'GET') { r.writeHead(405).end(); return; }
  try { const b = await readFile(join(root, p.endsWith('/') ? p + 'index.html' : p)); r.writeHead(200, { 'content-type': T[extname(p)] ?? (p.endsWith('/') ? 'text/html' : 'application/octet-stream'), 'x-content-type-options': 'nosniff' }).end(b); } catch { r.writeHead(404).end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`RimCount on http://localhost:${port}`));
