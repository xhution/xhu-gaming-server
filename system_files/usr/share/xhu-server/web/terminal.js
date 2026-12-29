// Terminal på servern i mobilen: ett inloggningsskal som xhu, via xhu-serverd (samma rättigheter som SSH).
'use strict';
const token = localStorage.getItem('xhu-server-token') || '';
const $ = (id) => document.getElementById(id);
async function api(path, body) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await r.json(); } catch {}
  return { ok: r.ok, status: r.status, j };
}
function msg(t) { const m = $('msg'); m.textContent = t; m.hidden = !t; }

const term = new Terminal({
  cursorBlink: true, fontSize: window.innerWidth < 500 ? 12 : 14, fontFamily: 'ui-monospace, Menlo, monospace',
  theme: { background: '#0a0a0a', foreground: '#e8e8e8', cursor: '#BFFF00', selectionBackground: '#3a4a10', green: '#BFFF00', brightGreen: '#d4ff5a' },
  scrollback: 5000, allowProposedApi: false,
});
const fit = new FitAddon.FitAddon();
term.loadAddon(fit);
term.open($('term'));
fit.fit();

let id = null, seq = 0, alive = false, ctrl = false, sendQ = '', sending = false;
async function flush() {
  if (sending || !sendQ || !id) return;
  sending = true; const d = sendQ; sendQ = '';
  const r = await api('/api/term/in', { id, data: d }); sending = false;
  if (!r.ok) { alive = false; $('st').textContent = 'stängd'; }
  if (sendQ) flush();
}
function send(d) { if (!alive) return; sendQ += d; flush(); }
term.onData((d) => {
  if (ctrl && d.length === 1) { const c = d.toUpperCase().charCodeAt(0); if (c >= 64 && c <= 95) d = String.fromCharCode(c - 64); ctrl = false; $('ctrl').classList.remove('on'); }
  send(d);
});
function dec(b64) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
async function poll() {
  while (alive) {
    let r;
    try { r = await api(`/api/term/out?id=${id}&since=${seq}`); } catch { await new Promise((ok) => setTimeout(ok, 2000)); continue; }
    if (!r.ok) { alive = false; break; }
    if (r.j.data) term.write(dec(r.j.data));
    seq = r.j.seq;
    if (!r.j.alive) { alive = false; break; }
  }
  $('st').textContent = 'stängd';
  term.write('\r\n\x1b[38;2;140;140;140m[Terminalen är stängd – tryck här för att öppna en ny]\x1b[0m\r\n');
}
async function start() {
  if (!token) { msg('Den här enheten är inte parad. Gå tillbaka och para ihop först.'); return; }
  const r = await api('/api/term/open', { cols: term.cols, rows: term.rows, root: new URLSearchParams(location.search).has('root') });
  if (!r.ok) { msg(r.j.error || 'Kunde inte öppna terminalen.'); $('st').textContent = 'av'; return; }
  msg(''); id = r.j.id; seq = 0; alive = true; $('st').textContent = 'ansluten'; $('st').classList.add('on');
  term.focus(); poll();
}
let rt = null;
function resized() { fit.fit(); if (!id) return; clearTimeout(rt); rt = setTimeout(() => api('/api/term/resize', { id, cols: term.cols, rows: term.rows }), 200); }
window.addEventListener('resize', resized);
if (window.visualViewport) visualViewport.addEventListener('resize', () => { document.body.style.height = visualViewport.height + 'px'; resized(); });
$('term').addEventListener('click', () => { if (!alive && id !== null) start(); term.focus(); });
const K = { esc: '\x1b', tab: '\t', up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', ctrlc: '\x03', xhu: 'xhu ' };
$('keys').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return; e.preventDefault();
  const k = b.dataset.k;
  if (k === 'ctrl') { ctrl = !ctrl; b.classList.toggle('on', ctrl); term.focus(); return; }
  if (k === 'paste') { try { send(await navigator.clipboard.readText()); } catch { msg('Mobilen tillåter inte att klistra in härifrån – håll fingret i terminalen och välj Klistra in.'); } term.focus(); return; }
  send(K[k] ?? k); term.focus();
});
window.addEventListener('pagehide', () => { if (id && alive) navigator.sendBeacon && fetch('/api/term/close', { method: 'POST', keepalive: true, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }); });
start();
