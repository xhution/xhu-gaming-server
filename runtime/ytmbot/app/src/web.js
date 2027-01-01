import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { playNow, search } from './search.js';
import { ROOT, config } from './config.js';

const FILES = {
  '/': ['web.html', 'text/html; charset=utf-8'], '/logo.png': ['logo.png', 'image/png'], '/icon.png': ['icon.png', 'image/png'],
  '/favicon.ico': ['xhu.ico', 'image/x-icon'], '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
};
const SCREEN = { '/window': ['window.html', 'text/html; charset=utf-8'] };
const NOVNC = '/usr/share/novnc';
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: https:; media-src 'self'; connect-src 'self' ws: wss:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Omvandlar ett kommando från webbsidan till ett som ytm-rs förstår. Annat släpps inte igenom. */
export function toCommand({ cmd, value, id }) {
  if (['toggle', 'next', 'prev', 'shuffle', 'like', 'repeat'].includes(cmd)) return { cmd };
  if (cmd === 'seek' && Number.isFinite(value) && value >= 0 && value < 1e6) return { cmd, value };
  if (['jump', 'remove'].includes(cmd) && Number.isSafeInteger(value) && value >= 0 && typeof id === 'string' && /^[\w:.-]{1,100}$/.test(id)) return { cmd, value, id };
  if (cmd === 'add' && typeof id === 'string' && /^[\w-]{11}$/.test(id)) return { cmd: 'enqueue', value: id, next: false };
  if (cmd === 'enqueue') {
    const link = String(value).trim();
    const url = URL.canParse(link) ? new URL(link) : null;
    const video = url?.hostname === 'youtu.be' ? url.pathname.slice(1)
      : url && /^(?:(?:www|m|music)\.)?youtube\.com$/.test(url.hostname) ? url.searchParams.get('v') : null;
    if (!/^[\w-]{11}$/.test(video ?? '')) throw new Error('Klistra in en låtlänk från YouTube eller YouTube Music.');
    return { cmd, value: video, next: true };
  }
  throw new Error('Okänt kommando.');
}

// Cloudflares adressrad gäller bara när anropet kommer från tunneln på samma dator.
function visitor(req) {
  const remote = req.socket.remoteAddress ?? '';
  return (/^(?:::ffff:)?127\.|^::1$/.test(remote) && req.headers['cf-connecting-ip']) || remote;
}

/** Spelaren som nås över internet. Skild från kontrollpanelen: här går det att lyssna, styra musiken och styra boten i Discord, men inte stänga av den. */
export function createWeb({ port, auth, radio, link, media, bot, find = search, screen = false, hosts = () => [], address = '127.0.0.1' }) {
  let cached = { at: 0, reply: null };
  async function smtc() {
    if (Date.now() - cached.at > 1500) {
      cached.at = Date.now();
      cached.reply = media.send('status');
    }
    return cached.reply;
  }

  async function state() {
    const common = { listeners: radio.listeners, bot: bot.state(), screen };
    if (link.ready) return { ...common, full: true, online: true, ...link.state };
    const s = await smtc();
    return { ...common, full: false, online: s.ok, title: s.title ?? '', artist: s.artist ?? '', playing: s.status === 'Playing', queue: [] };
  }

  async function command(body) {
    const wanted = toCommand(body);
    if (link.send(wanted)) return;
    const simple = { next: 'next', prev: 'previous' }[wanted.cmd] ?? (wanted.cmd === 'toggle' ? ((await media.send('status')).status === 'Playing' ? 'pause' : 'play') : null);
    if (!simple && config.server) throw new Error('ytm-rs startar. Försök igen om en stund.');
    if (!simple) throw new Error('Slå på Stream Deck i inställningarna i ytm-rs på datorn.');
    if (!(await media.send(simple)).ok) throw new Error('ytm-rs svarar inte. Är det igång på datorn?');
    cached.at = 0;
  }

  const server = createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      const own = server.address().port;
      // I hemnätverket nås servern under flera namn. Där skyddar inloggningen, hosts är null.
      const allowed = hosts();
      if (allowed && ![`127.0.0.1:${own}`, `localhost:${own}`, ...allowed].includes(req.headers.host)) return send(403, { error: 'Nekad' });
      const { pathname } = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && Object.hasOwn(FILES, pathname)) {
        const [file, type] = FILES[pathname];
        const body = await readFile(join(ROOT, 'public', file));
        res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' });
        return res.end(body);
      }
      const inside = auth.check(req.headers.cookie);
      if (screen && req.method === 'GET' && (pathname === '/window' || /^\/novnc\/(?:core|vendor)\/(?:[\w-]+\/)*[\w-]+\.js$/.test(pathname))) {
        if (!inside) { res.writeHead(302, { location: '/' }); return res.end(); }
        const page = SCREEN[pathname];
        const body = await readFile(page ? join(ROOT, 'public', page[0]) : join(NOVNC, pathname.slice(7)));
        res.writeHead(200, { 'content-type': page?.[1] ?? 'text/javascript', 'cache-control': 'no-cache', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
        return res.end(body);
      }
      if (req.method === 'GET' && pathname === '/stream.mp3') {
        if (!inside) return send(401, { error: 'Logga in' });
        return radio.add(res) || send(503, { error: 'För många lyssnar redan.' });
      }
      if (req.headers['x-xhu'] !== '1') return send(403, { error: 'Nekad' });
      if (req.method === 'GET' && pathname === '/api/state') return inside ? send(200, await state()) : send(401, { error: 'Logga in' });
      const action = pathname.match(/^\/api\/bot\/([a-z]+)$/)?.[1];
      const botAction = action && Object.hasOwn(bot.actions, action) ? bot.actions[action] : null;
      if (req.method !== 'POST' || !(botAction || ['/api/login', '/api/command', '/api/search', '/api/play'].includes(pathname))) return send(404, { error: 'Finns inte' });
      if (pathname !== '/api/login' && !inside) return send(401, { error: 'Logga in' });
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 2000) return send(413, { error: 'För stor' });
      }
      let body;
      try { body = JSON.parse(raw); } catch { /* hanteras nedan */ }
      if (!body || typeof body !== 'object') return send(400, { error: 'Ogiltig begäran' });
      if (pathname === '/api/login') {
        const result = auth.login(body.code ?? '', visitor(req), req.headers['x-forwarded-proto'] === 'https' || !config.server);
        return result.cookie ? send(200, { ok: true }, { 'set-cookie': result.cookie }) : send(result.status, { error: result.error });
      }
      if (pathname === '/api/search') {
        try { return send(200, { songs: await find(body.query) }); } catch (error) { return send(409, { error: error.message }); }
      }
      if (pathname === '/api/play') {
        try { await playNow(link, body.id); return send(200, { ok: true }); } catch (error) { return send(409, { error: error.message }); }
      }
      try { await (botAction ?? command)(body); } catch (error) { return send(409, { error: error.message }); }
      send(200, { ok: true });
    } catch { if (!res.headersSent) send(500, { error: 'Internt fel' }); else res.destroy(); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, address, () => resolve(server));
  });
}
