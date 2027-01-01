import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

function executable() {
  const known = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean).map(dir => join(dir, 'cloudflared', 'cloudflared.exe'));
  return known.find(existsSync) ?? 'cloudflared';
}

export const findUrl = text => text.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/)?.[0] ?? null;

/** Gör webbspelaren nåbar utan att öppna portar. Med token används din egen fasta adress. */
export class Tunnel {
  #child = null;
  #timer = null;
  #closed = false;
  #failures = 0;

  constructor({ port, token, publicUrl, log = console, run = (args, env) => spawn(executable(), args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...env } }) }) {
    Object.assign(this, { port, token, publicUrl, log, run });
    this.url = null;
    this.error = null;
  }

  start() {
    const fixed = Boolean(this.token && this.publicUrl);
    const child = fixed
      ? this.run(['tunnel', '--no-autoupdate', 'run'], { TUNNEL_TOKEN: this.token })
      : this.run(['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${this.port}`], {});
    this.#child = child;
    const startedAt = Date.now();
    let tail = '';
    child.stderr.on('data', chunk => {
      tail = (tail + chunk).slice(-4000);
      if (this.url) return;
      const url = fixed ? (/Registered tunnel connection/i.test(tail) ? this.publicUrl : null) : findUrl(tail);
      if (!url) return;
      this.url = url;
      this.error = null;
      this.log.log(`Webbspelaren: ${url}`);
    });
    const gone = reason => {
      if (this.#child !== child) return;
      this.#child = null;
      this.url = null;
      if (this.#closed) return;
      this.error = reason;
      this.log.error(`Tunneln stannade: ${reason}`);
      this.#failures = Date.now() - startedAt > 60_000 ? 0 : this.#failures + 1;
      this.#timer = setTimeout(() => this.start(), Math.min(300_000, 5000 * 2 ** this.#failures));
    };
    child.once('error', error => gone(error.code === 'ENOENT' ? 'cloudflared saknas. Kör Webbspelare.cmd.' : error.message));
    child.once('close', code => gone(`cloudflared avslutades med kod ${code}`));
  }

  stop() {
    this.#closed = true;
    clearTimeout(this.#timer);
    this.#child?.kill();
  }
}
