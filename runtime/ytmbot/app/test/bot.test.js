import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { request } from 'node:http';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { AudioPlayerStatus, NoSubscriberBehavior, StreamType, createAudioPlayer, createAudioResource } from '@discordjs/voice';
import { Follower, pickRootPid } from '../src/follower.js';
import { MediaControl } from '../src/media-control.js';
import { createPanel } from '../src/panel.js';
import { FRAME_BYTES, PcmPump } from '../src/pcm-pump.js';
import { Session } from '../src/session.js';
import { nowPlaying } from '../src/ui.js';
import { formatDuration, toQuery } from '../src/youtube.js';

const quiet = { log() {}, error() {} };
const tone = (value, frames = 1) => { const b = Buffer.alloc(FRAME_BYTES * frames); for (let i = 0; i < b.length; i += 2) b.writeInt16LE(value, i); return b; };
function fakeBridge() {
  const child = new EventEmitter();
  return Object.assign(child, { stdout: new PassThrough(), stderr: new PassThrough(), killed: false, kill() { child.killed = true; child.emit('close', 1); } });
}

test('spelaren överlever en paus när pumpen används', async () => {
  const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
  const pump = new PcmPump();
  player.play(createAudioResource(pump, { inputType: StreamType.Raw }));
  await sleep(1200); // ingen musik alls, som när ytm-rs är pausat
  assert.equal(player.state.status, AudioPlayerStatus.Playing);
  player.stop(true); pump.destroy();
});

test('gamla upplägget dog efter en kort paus', async () => {
  const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
  const raw = new PassThrough();
  player.play(createAudioResource(raw, { inputType: StreamType.Raw }));
  raw.write(tone(1000, 10));
  await sleep(1200);
  assert.equal(player.state.status, AudioPlayerStatus.Idle);
});

test('pumpen ger tystnad, musik, volym och begränsar fördröjningen', () => {
  const pump = new PcmPump();
  assert.equal(pump.nextFrame().readInt16LE(0), 0);
  pump.feed(tone(1000, 3));
  assert.equal(pump.nextFrame().readInt16LE(0), 1000);
  pump.volume = 50;
  assert.equal(pump.nextFrame().readInt16LE(0), 500);
  pump.volume = 150;
  pump.feed(tone(30000, 40));
  assert.ok(pump.bufferedFrames <= 15);
  pump.reset(); pump.feed(tone(30000, 3));
  assert.equal(pump.nextFrame().readInt16LE(0), 32767);
  pump.destroy();
});

test('pumpen håller realtid', async () => {
  const pump = new PcmPump();
  let bytes = 0;
  pump.on('data', chunk => { bytes += chunk.length; });
  await sleep(1000);
  pump.destroy();
  const frames = bytes / FRAME_BYTES;
  assert.ok(frames > 42 && frames < 56, `${frames} rutor`);
});

test('bryggan kopplas om när ytm-rs får nytt PID', async () => {
  let pid = null;
  const live = new Set();
  const bridges = [];
  const f = new Follower({ interval: 20, log: quiet, findPid: async () => pid, alive: p => live.has(p), startBridge: p => { const b = fakeBridge(); b.pid = p; bridges.push(b); return b; } });
  assert.equal(await f.start(), null); // ytm-rs är inte igång än
  pid = 100; live.add(100); await sleep(60);
  assert.equal(f.pid, 100);
  live.delete(100); pid = 200; live.add(200); await sleep(60);
  assert.equal(f.pid, 200);
  assert.ok(bridges[0].killed);
  f.stop(); await sleep(50);
  assert.equal(bridges.length, 2);
  assert.ok(bridges[1].killed);
});

test('väljer huvudprocessen', () => {
  assert.equal(pickRootPid([{ pid: 5, parent: 3 }, { pid: 3, parent: 1 }]), 3);
  assert.equal(pickRootPid([]), null);
});

test('mediakontrollen parar ihop svar och överlever krasch', async () => {
  let starts = 0;
  const start = () => {
    starts++;
    const child = fakeBridge();
    child.stdin = new PassThrough();
    child.stdin.on('data', data => {
      const [id, command] = data.toString().trim().split(' ');
      if (command === 'krasch') return child.emit('close', 1);
      child.stdout.write(`${JSON.stringify({ id: Number(id), ok: true, title: 'Räksmörgås' })}\n`);
    });
    return child;
  };
  const media = new MediaControl({ start });
  assert.equal((await media.send('status')).title, 'Räksmörgås');
  assert.equal((await media.send('krasch')).ok, false);
  assert.equal((await media.send('next')).ok, true);
  assert.equal(starts, 2);
});

test('knappar styr ytm-rs i följläge', async () => {
  const sent = [];
  const media = { send: async c => { sent.push(c); return { ok: true, title: 'Låt', artist: 'Artist', status: 'Playing' }; } };
  const s = new Session('1', { media, log: quiet });
  s.mode = 'follow';
  await s.refresh(); await s.toggle(); await s.skip(); await s.previous();
  assert.deepEqual(sent, ['status', 'pause', 'next', 'previous']);
  assert.equal(s.snapshot().title, 'Låt');
  s.stop();
});

test('YouTube-kön avbryter inte låten och går vidare själv', async () => {
  const opened = [];
  const open = url => { const stream = new PassThrough(); opened.push({ url, stream }); return { stream, kill() {} }; };
  const s = new Session('1', { media: {}, log: quiet, open, resolve: async q => ({ url: q, title: q, author: 'a', duration: '1:00' }) });
  s.player.behaviors.noSubscriber = NoSubscriberBehavior.Play;
  assert.equal((await s.enqueue('a')).position, 0);
  assert.equal((await s.enqueue('b')).position, 1);
  assert.equal((await s.enqueue('c')).position, 2);
  assert.equal(s.current.title, 'a');
  opened[0].stream.end(tone(500, 10));
  await sleep(900);
  assert.equal(s.current.title, 'b'); // tog slut av sig själv
  await s.skip();
  await sleep(50);
  assert.equal(s.current.title, 'c');
  s.stop();
  assert.equal(s.snapshot().mode, 'idle');
});

test('bara YouTube-adresser släpps igenom', () => {
  assert.equal(toQuery('avicii levels'), 'ytsearch1:avicii levels');
  assert.match(toQuery('https://music.youtube.com/watch?v=x'), /^https:/);
  for (const bad of ['http://127.0.0.1:7788/', 'https://youtube.com.evil.se/', 'file:///c:/x']) assert.throws(() => toQuery(bad));
  assert.equal(formatDuration(3725), '1:02:05');
});

test('spelarkortet går att bygga i alla lägen', () => {
  const base = { mode: 'idle', pid: null, paused: false, volume: 100, title: null, artist: null, queue: [] };
  for (const extra of [{}, { mode: 'follow' }, { mode: 'follow', pid: 1, title: 'x'.repeat(500) }, { mode: 'queue', title: 'a', artist: 'b', queue: Array.from({ length: 9 }, () => ({ title: 'y'.repeat(300), duration: '1:00' })) }]) {
    const out = nowPlaying({ ...base, ...extra });
    out.embeds[0].toJSON(); out.components[0].toJSON();
  }
});

test('panelen nekar andra webbsidor', async () => {
  const calls = [];
  const server = await createPanel({ port: 0, getState: () => ({ ready: true }), actions: { skip: async () => calls.push('skip') } });
  const { port } = server.address();
  const ask = (path, method, headers) => new Promise(done => request({ port, host: '127.0.0.1', path, method, headers }, r => { r.resume(); done(r.statusCode); }).end());
  assert.equal(await ask('/api/skip', 'POST', {}), 403);
  assert.equal(await ask('/api/state', 'GET', { 'x-xhu': '1', host: 'ond.se' }), 403);
  assert.equal(await ask('/api/skip', 'POST', { 'x-xhu': '1' }), 200);
  assert.equal(await ask('/../.env', 'GET', { 'x-xhu': '1' }), 404);
  assert.equal(await ask('/', 'GET', {}), 200);
  assert.deepEqual(calls, ['skip']);
  server.close(); server.closeAllConnections();
});
