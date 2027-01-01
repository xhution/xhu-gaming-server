import { execFile, spawn } from 'node:child_process';
import { connect } from 'node:net';
import { WebSocketServer, createWebSocketStream } from 'ws';
import { Follower } from './follower.js';

const SINK = process.env.XHU_SINK || 'xhu';
const PROCESS = process.env.XHU_PLAYER_PROCESS || 'ytm-rs';

// På servern spelar ytm-rs till en egen ljudutgång som inte hörs någonstans. Här läses den av.
const findPid = () => new Promise(resolve => execFile('pgrep', ['-o', '-x', PROCESS], (_, out) => resolve(Number.parseInt(out, 10) || null)));
const capture = () => spawn('parec', [`--device=${SINK}.monitor`, '--raw', '--format=s16le', '--rate=48000', '--channels=2', '--latency-msec=40'], { stdio: ['ignore', 'pipe', 'pipe'] });

export const createFollower = options => new Follower({ findPid, startBridge: capture, ...options });

/** Samma gränssnitt som MediaControl, men genom ytm-rs egen styrkanal. */
export class LinkControl {
  constructor(link) { this.link = link; }

  async send(command) {
    const { state } = this.link;
    if (!this.link.ready) return { ok: false, error: 'no-session' };
    if (command === 'status') return { ok: true, title: state.title, artist: state.artist, status: state.playing ? 'Playing' : 'Paused', duration: state.duration };
    if (command === 'next') return { ok: this.link.send({ cmd: 'next' }) };
    if (command === 'previous') return { ok: this.link.send({ cmd: 'prev' }) };
    // ytm-rs har bara växla, så skicka bara när det behövs.
    if (command === 'play' || command === 'pause') return { ok: state.playing === (command === 'play') || this.link.send({ cmd: 'toggle' }) };
    return { ok: false, error: 'unknown' };
  }

  close() {}
}

/** Visar fönstret för ytm-rs i webbläsaren. Kräver samma inloggning som spelaren. */
export function attachScreen(server, { auth, socketPath }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1_000_000, handleProtocols: protocols => protocols.has('binary') ? 'binary' : false });
  server.on('upgrade', (req, socket, head) => {
    const origin = URL.canParse(req.headers.origin ?? '') ? new URL(req.headers.origin).host : null;
    if (req.url !== '/screen' || origin !== req.headers.host || !auth.check(req.headers.cookie)) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    wss.handleUpgrade(req, socket, head, ws => {
      const screen = connect(socketPath);
      const stream = createWebSocketStream(ws);
      const close = () => { screen.destroy(); ws.terminate(); };
      for (const s of [screen, stream]) s.on('error', close).on('close', close);
      stream.pipe(screen).pipe(stream);
    });
  });
  return wss;
}
