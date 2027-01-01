import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { ROOT } from './config.js';

const SCRIPT = join(ROOT, 'scripts', 'media-control.ps1');
const launch = () => spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });

/** Styr ytm-rs och läser aktuell låt genom Windows mediakontroller. */
export class MediaControl {
  #child = null;
  #pending = new Map();
  #id = 0;

  constructor({ start = launch, timeout = 10_000 } = {}) {
    this.start = start;
    this.timeout = timeout;
  }

  #ensure() {
    if (this.#child) return this.#child;
    const child = this.start();
    this.#child = child;
    let errors = '';
    child.stderr?.on('data', chunk => { errors = (errors + chunk).slice(-1000); });
    child.stdin.on('error', () => {});
    createInterface({ input: child.stdout }).on('line', line => {
      let reply;
      try { reply = JSON.parse(line); } catch { return; }
      const entry = this.#pending.get(reply.id);
      if (!entry) return;
      this.#pending.delete(reply.id);
      clearTimeout(entry.timer);
      entry.resolve(reply);
    });
    const gone = reason => {
      if (this.#child !== child) return;
      this.#child = null;
      for (const { resolve, timer } of this.#pending.values()) {
        clearTimeout(timer);
        resolve({ ok: false, error: errors.trim() || reason });
      }
      this.#pending.clear();
    };
    child.once('error', error => gone(error.message));
    child.once('close', code => gone(`avslutades med kod ${code}`));
    return child;
  }

  send(command) {
    const child = this.#ensure();
    const id = ++this.#id;
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        resolve({ ok: false, error: 'timeout' });
        child.kill(); // hängd hjälpare: nästa anrop startar en ny
      }, this.timeout);
      this.#pending.set(id, { resolve, timer });
      child.stdin.write(`${id} ${command}\n`);
    });
  }

  close() { this.#child?.kill(); }
}
