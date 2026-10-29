import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sendJson } from './server/http.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const isPublic = pathname =>
  /^\/(?:index\.html|styles\.css|assets\/favicon\.svg|src\/(?:data\/)?[a-z-]+\.js)$/.test(pathname)
  || /^\/assets\/fonts\/(?:manrope|geist-mono)-(?:[0-9-]+latin(?:-ext)?\.woff2|LICENSE\.txt)$/.test(pathname);

// API routes: every server/routes/*.mjs default-exports [{ method, path, handler(req, res, url) }].
// Each domain owns its own route file, so adding an endpoint never edits this server.
const routes = new Map();
const routeDir = resolve(root, 'server', 'routes');
for (const file of (await readdir(routeDir)).filter(f => f.endsWith('.mjs')).sort()) {
  const { default: list } = await import(pathToFileURL(resolve(routeDir, file)).href);
  for (const route of list) {
    const key = `${route.method} ${route.path}`;
    if (routes.has(key)) throw new Error(`${key} hem ${routes.get(key).file} hem ${file} içinde tanımlı.`);
    routes.set(key, { ...route, file });
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const route = routes.get(`${req.method} ${url.pathname}`);
      if (!route) { sendJson(res, 404, { error: 'not_found' }); return; }
      await route.handler(req, res, url);
      return;
    }
    const pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = resolve(root, '.' + pathname);
    if (!isPublic(pathname) || !file.startsWith(root + sep)) {
      res.writeHead(404); res.end('Not found'); return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (error) {
    if (res.headersSent) { res.end(); return; }
    if (req.url.startsWith('/api/')) { console.error(error); sendJson(res, 500, { error: 'internal_error' }); return; }
    res.writeHead(404); res.end('Not found');
  }
});
server.on('error', error => {
  console.error(`Ön izleme başlatılamadı: ${error.message}`);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => console.log(`UKUŞ AI: http://127.0.0.1:${port}`));
