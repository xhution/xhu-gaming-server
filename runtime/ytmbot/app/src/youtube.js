import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.js';

const HOSTS = /^(?:(?:www|m|music)\.)?youtube\.com$|^youtu\.be$/i;

// Bara YouTube-adresser: annars kunde vem som helst i chatten få datorn att öppna valfri adress.
export function toQuery(input) {
  const text = input.trim();
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) return `ytsearch1:${text}`;
  const url = URL.canParse(text) ? new URL(text) : null;
  if (!url || !/^https?:$/.test(url.protocol) || !HOSTS.test(url.hostname)) {
    throw new Error('Bara länkar från YouTube och YouTube Music fungerar.');
  }
  return url.href;
}

function baseArgs() {
  const args = ['--js-runtimes', 'node', '--no-playlist'];
  const browser = config.cookiesBrowser;
  if (!browser) return args;
  const gx = join(process.env.APPDATA ?? '', 'Opera Software', 'Opera GX Stable');
  args.push('--cookies-from-browser', browser.toLowerCase() === 'opera' && existsSync(gx) ? `opera:${gx}` : browser);
  return args;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'live';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function resolveTrack(input) {
  const query = toQuery(input);
  return new Promise((resolve, reject) => {
    const child = spawn(config.ytdlpPath, [...baseArgs(), '--dump-single-json', '--skip-download', '--', query], { windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { err += chunk; });
    child.once('error', error => reject(error.code === 'ENOENT' ? new Error('yt-dlp.exe saknas i projektmappen.') : error));
    child.once('close', code => {
      if (code !== 0) return reject(new Error(err.trim().split('\n').pop() || `yt-dlp avslutades med kod ${code}`));
      try {
        const data = JSON.parse(out);
        const info = data.entries ? data.entries[0] : data;
        if (!info) return reject(new Error('Hittade ingen låt.'));
        resolve({ url: info.webpage_url ?? query, title: info.title ?? 'Okänd titel', author: info.uploader ?? info.channel ?? 'Okänd artist', duration: formatDuration(info.duration) });
      } catch { reject(new Error('Kunde inte läsa svaret från yt-dlp.')); }
    });
  });
}

export function openStream(url, log = console) {
  const ytdlp = spawn(config.ytdlpPath, [...baseArgs(), '-f', 'bestaudio/best', '-o', '-', '--', url], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const ffmpeg = spawn(config.ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1'], { windowsHide: true });
  ytdlp.stdout.on('error', () => {});
  ffmpeg.stdin.on('error', () => {});
  ytdlp.stdout.pipe(ffmpeg.stdin);
  let errors = '';
  let closing = false;
  const note = chunk => { errors = (errors + chunk).slice(-2000); };
  ytdlp.stderr.on('data', note);
  ffmpeg.stderr.on('data', note);
  ytdlp.once('error', error => { note(error.message); ffmpeg.stdin.end(); });
  ffmpeg.once('error', error => ffmpeg.stdout.destroy(new Error(error.code === 'ENOENT' ? 'FFmpeg hittades inte.' : error.message)));
  ffmpeg.once('close', code => { if (code && !closing) log.error(`FFmpeg: ${errors.trim() || `kod ${code}`}`); });
  return { stream: ffmpeg.stdout, kill() { closing = true; ytdlp.kill(); ffmpeg.kill(); } };
}
