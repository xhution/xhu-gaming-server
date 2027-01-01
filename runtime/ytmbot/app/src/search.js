import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { config } from './config.js';
import { formatDuration } from './youtube.js';

const SONGS = 'EgWKAQIIAWoQEAMQBBAJEAoQBRAREBAQFQ%3D%3D'; // bara låtar
const ID = /^[\w-]{11}$/;
const TIME = /^(?:\d+:)?\d{1,2}:\d{2}$/;
const https = url => typeof url === 'string' && url.startsWith('https://') ? url : null;

function* rows(node) {
  if (!node || typeof node !== 'object') return;
  if (node.musicResponsiveListItemRenderer) yield node.musicResponsiveListItemRenderer;
  else for (const value of Object.values(node)) yield* rows(value);
}

/** Plockar ut låtarna ur svaret från YouTube Music. */
export function parseSongs(json) {
  const songs = new Map();
  for (const row of rows(json)) {
    const columns = (row.flexColumns ?? []).map(c => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? []);
    const title = (columns[0] ?? []).map(r => r.text).join('');
    const id = row.playlistItemData?.videoId ?? columns[0]?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;
    if (!title || !ID.test(id ?? '') || songs.has(id)) continue;
    // Andra kolumnen: artister • album • längd
    const parts = (columns[1] ?? []).map(r => r.text).join('').split(' • ').map(t => t.trim()).filter(Boolean);
    const duration = parts.findLast(p => TIME.test(p)) ?? '';
    const thumbs = row.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? [];
    songs.set(id, { id, title, artist: parts.filter(p => p !== duration)[0] ?? '', duration, cover: https(thumbs.at(-1)?.url) });
  }
  return [...songs.values()].slice(0, 25);
}

async function music(query) {
  const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'content-type': 'application/json', origin: 'https://music.youtube.com', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' },
    body: JSON.stringify({ context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20261214.03.00', hl: 'sv', gl: 'SE' } }, query, params: decodeURIComponent(SONGS) }),
  });
  if (!res.ok) throw new Error(`YouTube Music svarade ${res.status}`);
  return parseSongs(await res.json());
}

// Reserv om YouTube Music ändrar sitt svar: vanlig YouTube-sökning med yt-dlp.
function fallback(query) {
  return new Promise((resolve, reject) => {
    const child = spawn(config.ytdlpPath, ['--flat-playlist', '--dump-single-json', '--', `ytsearch15:${query}`], { windowsHide: true, timeout: 20_000 });
    let out = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; });
    child.once('error', reject);
    child.once('close', () => {
      try {
        resolve((JSON.parse(out).entries ?? []).filter(e => ID.test(e?.id ?? '') && e.title).map(e => ({
          id: e.id, title: e.title, artist: e.channel ?? e.uploader ?? '', duration: e.duration ? formatDuration(e.duration) : '', cover: https(e.thumbnails?.at(-1)?.url),
        })));
      } catch (error) { reject(error); }
    });
  });
}

export async function search(query, { primary = music, backup = existsSync(config.ytdlpPath) ? fallback : null } = {}) {
  const text = String(query ?? '').trim().slice(0, 200);
  if (!text) throw new Error('Skriv en låt eller artist.');
  let songs = [];
  try { songs = await primary(text); } catch { /* prova reserven */ }
  if (!songs.length && backup) songs = await backup(text).catch(() => []);
  if (!songs.length) throw new Error('Hittade inget. Prova ett annat sökord.');
  return songs;
}

/** Spelar en låt direkt: lägger den först i kön i ytm-rs och hoppar till den när den kommit dit. */
export async function playNow(link, id, { tries = 40, wait = 250 } = {}) {
  if (!ID.test(String(id))) throw new Error('Okänd låt.');
  if (!link.ready) throw new Error(config.server ? 'ytm-rs startar. Försök igen om en stund.' : 'Slå på Stream Deck i inställningarna i ytm-rs på datorn.');
  if (link.state.id === id && link.state.playing) return;
  link.send({ cmd: 'enqueue', value: id, next: true });
  for (let i = 0; i < tries; i++) {
    await new Promise(r => setTimeout(r, wait));
    const s = link.state;
    if (!s) break;
    if (s.id === id) { // tom kö: låten blev den aktuella direkt
      if (!s.playing) link.send({ cmd: 'toggle' });
      return;
    }
    const next = s.queue[0];
    if (next?.id === id) return void link.send({ cmd: 'jump', value: next.index, id });
  }
  throw new Error('ytm-rs hann inte hämta låten. Försök igen.');
}
