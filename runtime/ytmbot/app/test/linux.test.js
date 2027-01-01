import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer as createSocket } from 'node:net';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import WebSocket from 'ws';
import { Auth } from '../src/auth.js';
import { LinkControl, attachScreen } from '../src/linux.js';

test('egen kod används, och en ny kod loggar ut', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'xhu-')), 'web.json');
  const first = new Auth({ file, code: 'min egen kod 42' });
  const { cookie } = first.login('MIN-EGEN-KOD-42', 'a', false);
  assert.ok(!cookie.includes('Secure')); // http hemma
  assert.ok(new Auth({ file, code: 'min egen kod 42' }).check(cookie));
  const changed = new Auth({ file, code: 'en annan kod 43' });
  assert.ok(!changed.check(cookie));
  const removed = new Auth({ file });
  assert.match(removed.code, /^([a-z2-9]{4}-){3}/);
  assert.equal(new Auth({ file, code: 'kort' }).code, removed.code);
});

test('paus och play växlar bara när det behövs', async () => {
  const sent = [];
  const link = { ready: true, state: { playing: true, title: 'T', artist: 'A' }, send: c => { sent.push(c.cmd); return true; } };
  const media = new LinkControl(link);
  await media.send('play'); await media.send('pause'); await media.send('previous');
  assert.deepEqual(sent, ['toggle', 'prev']);
  link.ready = false;
  assert.equal((await media.send('status')).error, 'no-session');
});

test('fönstret kräver inloggning från samma sida', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'xhu-'));
  const socketPath = join(dir, 's.sock');
  const screen = createSocket(s => { s.on('error', () => {}); s.write('RFB'); }).listen(socketPath);
  const auth = new Auth({ file: join(dir, 'web.json') });
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  attachScreen(server, { auth, socketPath });
  const host = `127.0.0.1:${server.address().port}`;
  const cookie = auth.login(auth.code, 'a').cookie.split(';')[0];
  const attempt = async options => {
    const ws = new WebSocket(`ws://${host}/screen`, ['binary'], options);
    const result = await new Promise(r => { ws.on('message', d => r(d.toString())); ws.on('error', () => r('nekad')); });
    ws.terminate();
    return result;
  };
  assert.equal(await attempt({ origin: `http://${host}` }), 'nekad');
  assert.equal(await attempt({ origin: 'https://ond.se', headers: { cookie } }), 'nekad');
  assert.equal(await attempt({ origin: `http://${host}`, headers: { cookie } }), 'RFB');
  server.close(); server.closeAllConnections(); screen.close();
});
