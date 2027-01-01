import { spawn } from 'node:child_process';
import { config } from './config.js';
import { Follower } from './follower.js';

const BURST_BYTES = 48_000;      // cirka 2 s, så att uppspelningen startar direkt
const MAX_BACKLOG = 1_000_000;   // för långsam lyssnare kopplas bort
const IDLE_MS = 20_000;
export const MAX_LISTENERS = 3;

const startEncoder = () => spawn(config.ffmpegPath, [
  '-hide_banner', '-loglevel', 'error', '-fflags', '+nobuffer', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', 'pipe:0',
  '-c:a', 'libmp3lame', '-b:a', '192k', '-flush_packets', '1', '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', 'pipe:1',
], { windowsHide: true });

/** Ljudet från ytm-rs som mp3-ström. Går bara när någon lyssnar och behöver inte Discord. */
export class Radio {
  #listeners = new Set();
  #burst = [];
  #burstBytes = 0;
  #follower = null;
  #encoder = null;
  #idle = null;

  constructor({ log = console, createFollower = options => new Follower(options), encoder = startEncoder, idle = IDLE_MS } = {}) {
    Object.assign(this, { log, createFollower, encoder, idle });
  }

  get listeners() { return this.#listeners.size; }
  get running() { return this.#encoder !== null; }
  get pid() { return this.#follower?.pid ?? null; }

  #start() {
    if (this.#encoder) return;
    const follower = this.createFollower({ volume: 100, log: this.log });
    const encoder = this.encoder();
    this.#follower = follower;
    this.#encoder = encoder;
    let errors = '';
    encoder.stderr.on('data', chunk => { errors = (errors + chunk).slice(-1000); });
    encoder.stdin.on('error', () => {});
    encoder.stdout.on('data', chunk => this.#send(chunk));
    const gone = reason => {
      if (this.#encoder !== encoder) return;
      this.log.error(`Webbljudet stannade: ${errors.trim() || reason}`);
      this.stop();
    };
    encoder.once('error', error => gone(error.code === 'ENOENT' ? 'FFmpeg hittades inte.' : error.message));
    encoder.once('close', code => gone(`kod ${code}`));
    follower.pump.pipe(encoder.stdin);
    follower.start();
  }

  #send(chunk) {
    this.#burst.push(chunk);
    this.#burstBytes += chunk.length;
    while (this.#burstBytes - this.#burst[0].length >= BURST_BYTES) this.#burstBytes -= this.#burst.shift().length;
    for (const res of this.#listeners) {
      if (res.writableLength > MAX_BACKLOG) res.destroy();
      else res.write(chunk);
    }
  }

  add(res) {
    if (this.#listeners.size >= MAX_LISTENERS) return false;
    clearTimeout(this.#idle);
    this.#start();
    res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'no-store, no-transform', 'accept-ranges': 'none', 'x-content-type-options': 'nosniff' });
    if (this.#burst.length) res.write(Buffer.concat(this.#burst));
    else res.flushHeaders();
    this.#listeners.add(res);
    res.once('close', () => {
      this.#listeners.delete(res);
      if (!this.#listeners.size && this.#encoder) {
        clearTimeout(this.#idle);
        this.#idle = setTimeout(() => this.stop(), this.idle);
      }
    });
    return true;
  }

  stop() {
    clearTimeout(this.#idle);
    const encoder = this.#encoder;
    this.#encoder = null;
    this.#follower?.stop();
    this.#follower = null;
    encoder?.kill();
    this.#burst = [];
    this.#burstBytes = 0;
    for (const res of this.#listeners) res.end();
  }
}
