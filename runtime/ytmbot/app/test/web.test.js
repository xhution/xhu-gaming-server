import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocketServer } from 'ws';
import { Auth } from '../src/auth.js';
import { PcmPump } from '../src/pcm-pump.js';
import { Radio } from '../src/radio.js';
import { Tunnel, findUrl } from '../src/tunnel.js';
import { createWeb, toCommand } from '../src/web.js';
import { YtmLink } from '../src/ytm-link.js';

const quiet = { log() {}, error() {} };
const file = () => join(mkdtempSync(join(tmpdir(), 'xhu-')), 'data', 'web.json');
const fakeFollower = () => { const pump = new PcmPump(); return { pump, pid: 1, start: async () => 1, stop: () => pump.destroy() }; };
function fakeEncoder() {
  const child = new EventEmitter();
  const stdin = new PassThrough();
  return Object.assign(child, { stdin, stdout: stdin.pipe(new PassThrough()), stderr: new PassThrough(), kill() { child.emit('close', 0); } });
}
const ask = (port, path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = request({ port, host: '127.0.0.1', path, method, headers: { 'x-xhu': '1', ...headers } }, res => {
    if (path === '/stream.mp3' && res.statusCode === 200) return resolve({ status: 200, res, req });
    let text = ''; res.on('data', c => { text += c; }).on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
  });
  req.once('error', reject); req.end(body && JSON.stringify(body));
});

test('koden är stark, försök begränsas och ny kod loggar ut', () => {
  let now = 1e12;
  const path = file();
  const auth = new Auth({ file: path, now: () => now });
  assert.match(auth.code, /^([a-z2-9]{4}-){3}[a-z2-9]{4}$/);
  const cookie = auth.login(auth.code.toUpperCase().replaceAll('-', ' '), 'a').cookie;
  assert.match(cookie, /HttpOnly; Secure/);
  assert.ok(auth.check(cookie.split(';')[0]));
  assert.ok(new Auth({ file: path, now: () => now }).check(cookie)); // överlever omstart
  assert.ok(!auth.check(cookie.replace(/=\d/, '=9')));
  assert.ok(!auth.check(''));
  for (let i = 0; i < 8; i++) assert.equal(auth.login('fel', 'b').status, 401);
  assert.equal(auth.login(auth.code, 'b').status, 429);
  assert.ok(auth.login(auth.code, 'c').cookie);
  now += 91 * 86_400_000;
  assert.ok(!auth.check(cookie));
  now -= 91 * 86_400_000;
  auth.renew();
  assert.ok(!auth.check(cookie));
});

test('webbspelaren kräver inloggning och rätt värdnamn', async () => {
  const auth = new Auth({ file: file() });
  const radio = new Radio({ log: quiet, createFollower: fakeFollower, encoder: fakeEncoder, idle: 30 });
  const sent = [];
  const media = { send: async c => { sent.push(c); return { ok: true, title: 'T', artist: 'A', status: 'Playing' }; } };
  const server = await createWeb({ port: 0, auth, radio, media, bot: { state: () => ({ ready: true }), actions: { stop: async () => sent.push('bot-stop') } }, link: { ready: false, send: () => false }, hosts: () => ['min.trycloudflare.com'] });
  const { port } = server.address();
  for (const path of ['/api/state', '/stream.mp3']) assert.equal((await ask(port, path)).status, 401);
  assert.equal((await ask(port, '/api/command', { method: 'POST', body: { cmd: 'next' } })).status, 401);
  assert.equal((await ask(port, '/', { headers: { host: 'ond.se' } })).status, 403);
  assert.equal((await ask(port, '/', { headers: { host: 'min.trycloudflare.com' } })).status, 200);
  for (const path of ['/web.json', '/../data/web.json', '/api/shutdown', '/panel.html']) assert.notEqual((await ask(port, path)).status, 200);
  assert.equal((await ask(port, '/api/login', { method: 'POST', body: { code: 'fel' } })).status, 401);
  assert.equal((await ask(port, '/api/bot/stop', { method: 'POST', body: {} })).status, 401);
  const login = await ask(port, '/api/login', { method: 'POST', body: { code: auth.code } });
  const headers = { cookie: login.headers['set-cookie'][0].split(';')[0] };
  assert.equal(JSON.parse((await ask(port, '/api/state', { headers })).text).title, 'T');
  assert.equal((await ask(port, '/api/command', { method: 'POST', headers: { ...headers, 'x-xhu': '0' }, body: { cmd: 'next' } })).status, 403);
  await ask(port, '/api/command', { method: 'POST', headers, body: { cmd: 'toggle' } });
  await ask(port, '/api/command', { method: 'POST', headers, body: { cmd: 'next' } });
  assert.deepEqual(sent.slice(-2), ['pause', 'next']);

  assert.equal((await ask(port, '/api/bot/stop', { method: 'POST', headers, body: {} })).status, 200);
  assert.equal(sent.at(-1), 'bot-stop');
  for (const no of ['shutdown', 'newcode', 'constructor']) assert.equal((await ask(port, `/api/bot/${no}`, { method: 'POST', headers, body: {} })).status, 404);

  const streams = [];
  for (let i = 0; i < 3; i++) streams.push(await ask(port, '/stream.mp3', { headers }));
  assert.equal((await ask(port, '/stream.mp3', { headers })).status, 503);
  const [chunk] = await once(streams[0].res, 'data');
  assert.ok(chunk.length);
  assert.equal(radio.listeners, 3);
  for (const s of streams) { s.req.on('error', () => {}); s.res.on('error', () => {}); s.req.destroy(); }
  await sleep(150);
  assert.ok(!radio.running); // stängs när ingen lyssnar
  server.close(); server.closeAllConnections();
});

test('kopplingen till ytm-rs visar kö, städar data och kopplar upp igen', async () => {
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await once(wss, 'listening');
  const got = [];
  let origin = null;
  wss.on('connection', (ws, req) => {
    origin = req.headers.origin;
    ws.on('message', m => got.push(JSON.parse(m)));
    ws.send(JSON.stringify({ title: 'Låt', artist: 'A', playing: true, position: 3, duration: 200, cover_url: 'javascript:alert(1)', up_next: [{ index: 4, id: 'abc', title: 'Nästa', artist: 'B', cover_url: 'https://x/y.jpg', duration: 10 }] }));
  });
  const link = new YtmLink({ url: `ws://127.0.0.1:${wss.address().port}`, retry: 20 });
  link.connect(); await sleep(150);
  assert.equal(origin, undefined); // ytm-rs nekar anslutningar med Origin
  assert.equal(link.state.cover, null);
  assert.equal(link.state.queue[0].title, 'Nästa');
  assert.ok(link.send({ cmd: 'next' })); await sleep(50);
  assert.deepEqual(got, [{ cmd: 'next' }]);
  for (const c of wss.clients) c.terminate();
  await sleep(10); assert.ok(!link.ready);
  await sleep(200); assert.ok(link.ready);
  link.close(); wss.close();
});

test('bara kända kommandon går vidare', () => {
  assert.deepEqual(toCommand({ cmd: 'enqueue', value: 'https://music.youtube.com/watch?v=jNQXAC9IVRw&si=x' }), { cmd: 'enqueue', value: 'jNQXAC9IVRw', next: true });
  assert.equal(toCommand({ cmd: 'enqueue', value: 'https://youtu.be/jNQXAC9IVRw?si=x' }).value, 'jNQXAC9IVRw');
  for (const bad of [{ cmd: 'get_playlists' }, { cmd: 'enqueue', value: 'https://ond.se/?v=jNQXAC9IVRw' }, { cmd: 'seek', value: -1 }, { cmd: 'jump', value: 1 }, {}]) assert.throws(() => toCommand(bad));
});

test('tunneln hittar adressen och startar om', async () => {
  assert.equal(findUrl('fel: https://api.trycloudflare.com/tunnel'), null);
  const children = [];
  const t = new Tunnel({ port: 1, log: quiet, run: args => { const c = Object.assign(new EventEmitter(), { args, stderr: new PassThrough(), kill() {} }); children.push(c); return c; } });
  t.start();
  children[0].stderr.write('INF |  https://ett-tva-tre.trycloud'); children[0].stderr.write('flare.com  |');
  await sleep(10);
  assert.equal(t.url, 'https://ett-tva-tre.trycloudflare.com');
  children[0].emit('close', 1);
  assert.equal(t.url, null);
  t.stop();
});

test('fast adress används först när tunneln är uppe', async () => {
  let call;
  const child = Object.assign(new EventEmitter(), { stderr: new PassThrough(), kill() {} });
  const t = new Tunnel({ port: 1, token: 'hemlig', publicUrl: 'https://ytmbot.joachimkantola.se', log: quiet, run: (args, env) => { call = { args, env }; return child; } });
  t.start();
  assert.ok(!call.args.join(' ').includes('hemlig')); // syns inte i processlistan
  assert.equal(call.env.TUNNEL_TOKEN, 'hemlig');
  child.stderr.write('INF Starting tunnel'); await sleep(5);
  assert.equal(t.url, null);
  child.stderr.write(' INF Registered tunnel connection connIndex=0'); await sleep(5);
  assert.equal(t.url, 'https://ytmbot.joachimkantola.se');
  t.stop();
});
