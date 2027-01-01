import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { config } from './config.js';
import { PcmPump } from './pcm-pump.js';

export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// Väljer huvudprocessen: den vars förälder inte själv är ytm-rs.
export function pickRootPid(processes) {
  const ids = new Set(processes.map(p => p.pid));
  return (processes.find(p => !ids.has(p.parent)) ?? processes[0])?.pid ?? null;
}

export function findPlayerPid(name = config.ytmProcess) {
  if (!/^[\w .-]+$/.test(name)) return Promise.reject(new Error('YTM_PROCESS i .env innehåller otillåtna tecken.'));
  const script = `Get-CimInstance Win32_Process -Filter "Name='${name}'" | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }`;
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.once('error', reject);
    child.once('close', () => {
      const list = out.trim().split(/\r?\n/).map(line => line.trim().split(' ').map(Number))
        .filter(([pid]) => pid > 0).map(([pid, parent]) => ({ pid, parent }));
      resolve(pickRootPid(list));
    });
  });
}

/** Håller ljudbryggan kopplad till ytm-rs, även när ytm-rs startas om. */
export class Follower {
  constructor({ volume, findPid = findPlayerPid, alive = isAlive, interval = 2000, log = console,
    startBridge = pid => spawn(config.bridgePath, [String(pid)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }) } = {}) {
    this.pump = new PcmPump({ volume });
    this.pid = null;
    Object.assign(this, { findPid, alive, interval, log, startBridge });
    this.bridge = null;
    this.stopped = false;
    this.failures = 0;
    this.timer = null;
  }

  static assertReady() {
    if (config.server) return;
    if (!existsSync(config.bridgePath)) {
      throw new Error('Ljudbryggan saknas i bin-mappen. Kör Installera.cmd igen.');
    }
  }

  async start() {
    await this.#check();
    this.#schedule();
    return this.pid;
  }

  #schedule() {
    if (this.stopped) return;
    // Kraschar bryggan gång på gång väntar vi längre mellan försöken.
    const delay = Math.min(30_000, this.interval * 2 ** Math.min(this.failures, 4));
    this.timer = setTimeout(async () => {
      await this.#check();
      this.#schedule();
    }, delay);
  }

  async #check() {
    if (this.bridge && this.alive(this.pid)) return;
    this.#dropBridge();
    try {
      const pid = await this.findPid();
      if (this.stopped || !pid) return;
      this.#attach(pid);
    } catch (error) {
      this.failures++;
      this.log.error(`Kunde inte leta efter ytm-rs: ${error.message}`);
    }
  }

  #attach(pid) {
    const bridge = this.startBridge(pid);
    this.bridge = bridge;
    this.pid = pid;
    this.pump.reset();
    const startedAt = Date.now();
    let errors = '';
    bridge.stdout.on('data', chunk => { if (this.bridge === bridge) this.pump.feed(chunk); });
    bridge.stderr.on('data', chunk => { errors = (errors + chunk).slice(-2000); });
    const gone = reason => {
      if (this.bridge !== bridge) return;
      this.failures = Date.now() - startedAt > 30_000 ? 0 : this.failures + 1;
      this.bridge = null;
      this.pid = null;
      this.log.error(`Ljudbryggan stannade: ${errors.trim() || reason}. Försöker igen.`);
    };
    bridge.once('error', error => gone(error.message));
    bridge.once('close', code => gone(`kod ${code}`));
    this.log.log(`Ljudbryggan följer ytm-rs (PID ${pid}).`);
  }

  #dropBridge() {
    const bridge = this.bridge;
    this.bridge = null;
    this.pid = null;
    bridge?.kill();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.#dropBridge();
    this.pump.destroy();
  }
}
