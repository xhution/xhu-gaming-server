import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from './config.js';

const FILES = { '/': ['panel.html', 'text/html; charset=utf-8'], '/logo.png': ['logo.png', 'image/png'], '/favicon.ico': ['xhu.ico', 'image/x-icon'] };

/** Kontrollpanel som bara går att nå från den här datorn. */
export function createPanel({ port, getState, actions }) {
  const server = createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      // Stoppar andra webbsidor: fel värdnamn (DNS-rebinding) eller saknad egen header (CSRF).
      const actual = server.address().port;
      if (![`127.0.0.1:${actual}`, `localhost:${actual}`].includes(req.headers.host)) return send(403, { error: 'Nekad' });
      const { pathname } = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && Object.hasOwn(FILES, pathname)) {
        const [file, type] = FILES[pathname];
        const body = await readFile(join(ROOT, 'public', file));
        res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff' });
        return res.end(body);
      }
      if (req.headers['x-xhu'] !== '1') return send(403, { error: 'Nekad' });
      if (req.method === 'GET' && pathname === '/api/state') return send(200, getState());
      const name = pathname.match(/^\/api\/([a-z]+)$/)?.[1];
      if (req.method === 'POST' && name && Object.hasOwn(actions, name)) {
        let raw = '';
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 2000) return send(413, { error: 'För stor' });
        }
        let body;
        try { body = raw ? JSON.parse(raw) : {}; } catch { return send(400, { error: 'Ogiltig begäran' }); }
        try {
          await actions[name](body ?? {});
          return send(200, getState());
        } catch (error) { return send(409, { error: error.message }); }
      }
      send(404, { error: 'Finns inte' });
    } catch { if (!res.headersSent) send(500, { error: 'Internt fel' }); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
