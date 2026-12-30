// Filer på servern i mobilen (som SFTP): bläddra, ladda ner, ladda upp, ny mapp, byt namn, radera.
'use strict';
const token = localStorage.getItem('xhu-server-token') || '';
const $ = (id) => document.getElementById(id);
const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
async function api(path, body) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await r.json(); } catch {}
  return { ok: r.ok, j };
}
function msg(t) { $('msg').textContent = t || ''; $('msg').hidden = !t; }
function human(n) { n = +n || 0; for (const u of ['B', 'kB', 'MB', 'GB', 'TB']) { if (n < 1000 || u === 'TB') return (n >= 100 || u === 'B' ? n.toFixed(0) : n.toFixed(1)).replace('.', ',') + ' ' + u; n /= 1000; } }
const ICON = (e) => e.dir ? '📁' : /\.(mp4|mkv|avi|mov|webm|ts)$/i.test(e.name) ? '🎬' : /\.(jpe?g|png|gif|webp|heic)$/i.test(e.name) ? '🖼️'
  : /\.(mp3|flac|wav|m4a|ogg)$/i.test(e.name) ? '🎵' : /\.(zip|7z|rar|tar|gz|zst)$/i.test(e.name) ? '📦' : '📄';
let cur = decodeURIComponent(location.hash.slice(1) || '/'), ro = false;

async function load(p) {
  if (!token) { msg('Den här enheten är inte parad. Gå tillbaka och para ihop först.'); return; }
  const r = await api('/api/files/list?path=' + encodeURIComponent(p));
  if (!r.ok) { msg(r.j.error || 'Kunde inte läsa mappen.'); return; }
  msg(''); cur = r.j.path; ro = r.j.ro; history.replaceState(null, '', '#' + encodeURIComponent(cur));
  $('space').textContent = r.j.free != null ? human(r.j.free) + ' ledigt' + (ro ? ' · skrivskyddad' : '') : '';
  $('upb').disabled = $('mk').disabled = ro;
  const cr = $('crumbs'); cr.replaceChildren();
  const parts = cur.split('/').filter(Boolean); let acc = '';
  const a0 = el('a', null, 'Filer'); a0.href = '#/'; a0.onclick = (e) => { e.preventDefault(); load('/'); }; cr.append(a0);
  for (const p2 of parts) { acc += '/' + p2; cr.append(el('span', null, '›')); const a = el('a', null, p2); const to = acc; a.href = '#' + to; a.onclick = (e) => { e.preventDefault(); load(to); }; cr.append(a); }
  const list = $('list'); list.replaceChildren();
  if (cur !== '/') { const up = el('div', 'frow'); up.append(el('span', 'ic', '↩'), el('span', 'nm', '..')); up.onclick = () => load(cur.replace(/\/[^/]+$/, '') || '/'); list.append(up); }
  if (!r.j.entries.length) list.append(el('p', 'muted', 'Mappen är tom.'));
  for (const e of r.j.entries) {
    const row = el('div', 'frow'); const path = (cur === '/' ? '' : cur) + '/' + e.name;
    row.append(el('span', 'ic', ICON(e)), el('span', 'nm', e.name),
      el('span', 'meta', e.dir ? '' : human(e.size) + ' · ' + new Date(e.mtime * 1000).toLocaleDateString('sv-SE')));
    row.onclick = () => e.dir ? load(path) : sheet(e, path);
    if (e.dir) row.oncontextmenu = (ev) => { ev.preventDefault(); sheet(e, path); };
    if (e.dir) { const more = el('span', 'meta', '⋯'); more.onclick = (ev) => { ev.stopPropagation(); sheet(e, path); }; row.append(more); }
    list.append(row);
  }
}
function closeSheet() { document.querySelector('.sheet')?.remove(); }
function sheet(e, path, folder) {
  closeSheet();
  const s = el('div', 'sheet'); s.append(el('h3', null, e.name), el('div', 'muted', e.dir ? 'Mapp' : human(e.size)));
  const c = el('div', 'ctrl'); const b = (t, cls, fn) => { const x = el('button', cls, t); x.onclick = fn; c.append(x); };
  if (!e.dir) b('Ladda ner', 'lime', async () => {
    const r = await api('/api/files/ticket', { path }); if (!r.ok) { msg(r.j.error); return; }
    const a = el('a'); a.href = r.j.url; a.download = e.name; document.body.append(a); a.click(); a.remove(); closeSheet();
  });
  if (!ro) {
    b('Byt namn', '', async () => { const n = prompt('Nytt namn:', e.name); if (!n || n === e.name) return;
      const r = await api('/api/files/op', { op: 'rename', path, name: n }); if (!r.ok) msg(r.j.error); closeSheet(); load(cur); });
    b('Radera', 'danger', async () => {
      if (!confirm(e.dir ? `Radera mappen ${e.name} och allt i den? Det går inte att ångra.` : `Radera ${e.name}? Det går inte att ångra.`)) return;
      const r = await api('/api/files/op', { op: 'delete', path }); if (!r.ok) msg(r.j.error); closeSheet(); load(cur); });
  }
  if (folder) b('Öppna mappen', '', () => { closeSheet(); $('fq').value = ''; load(folder); });
  b('Stäng', '', closeSheet);
  s.append(c); document.body.append(s);
}
$('re').onclick = () => load(cur);
$('mk').onclick = async () => { const n = prompt('Namn på den nya mappen:'); if (!n) return;
  const r = await api('/api/files/op', { op: 'mkdir', path: cur, name: n }); if (!r.ok) msg(r.j.error); load(cur); };
$('upb').onclick = () => $('upf').click();
$('upf').onchange = () => { for (const f of $('upf').files) upload(f); $('upf').value = ''; };
function upload(f) {
  const box = el('div', 'up'); const t = el('div', null, `${f.name} · ${human(f.size)}`); const bar = el('div', 'bar'); const i = el('i'); bar.append(i); box.append(t, bar); $('ups').append(box);
  const x = new XMLHttpRequest(); const folder = cur;
  x.open('POST', `/api/files/up?path=${encodeURIComponent(folder)}&name=${encodeURIComponent(f.name)}`);
  x.setRequestHeader('Authorization', 'Bearer ' + token);
  x.upload.onprogress = (ev) => { if (ev.lengthComputable) { i.style.width = (ev.loaded / ev.total * 100).toFixed(1) + '%'; t.textContent = `${f.name} · ${Math.round(ev.loaded / ev.total * 100)} %`; } };
  x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {}
    if (x.status === 200) { t.textContent = '✓ ' + f.name; setTimeout(() => box.remove(), 4000); if (cur === folder) load(cur); }
    else { t.textContent = '✗ ' + f.name + ': ' + (j.error || x.status); } };
  x.onerror = () => { t.textContent = '✗ ' + f.name + ': anslutningen bröts'; };
  x.send(f);
}
// ---------- sök bland alla delade filer (mapparna, Delat lager och USB-diskarna) ----------
const KICON = { dir: '📁', video: '🎬', image: '🖼️', audio: '🎵', program: '💿', archive: '📦', doc: '📄', other: '📎' };
let sTimer = null, sSeq = 0;
function searching() { return $('fq').value.trim().length >= 2; }
async function search() {
  const q = $('fq').value.trim(), seq = ++sSeq;
  if (q.length < 2) { load(cur); return; }
  const r = await api(`/api/files/search?q=${encodeURIComponent(q)}&type=${$('ft').value}`);
  if (seq !== sSeq) return;            // ett nyare sökord har redan skrivits
  if (!r.ok) { msg(r.j.error || 'Sökningen gick inte.'); return; }
  msg('');
  const cr = $('crumbs'); cr.replaceChildren();
  const n = r.j.items.length;
  cr.append(el('span', null, r.j.busy && !r.j.count ? 'Läser in filerna första gången …' :
    `${n}${r.j.more ? '+' : ''} träffar för ”${q}” bland ${r.j.count.toLocaleString('sv-SE')} filer och mappar`));
  const list = $('list'); list.replaceChildren();
  if (!n) list.append(el('p', 'muted', r.j.busy ? 'Servern läser in filerna – prova igen om en stund.' : 'Inga träffar. Prova ett annat ord eller en annan typ.'));
  for (const e of r.j.items) {
    const row = el('div', 'frow'); const left = el('span', 'nm');
    left.append(el('b', null, e.name), el('div', 'where', e.folder));
    row.append(el('span', 'ic', KICON[e.kind] || '📄'), left, el('span', 'meta', e.dir ? '' : human(e.size)));
    row.onclick = () => { if (e.dir) { $('fq').value = ''; load(e.path); } else sheet({ name: e.name, dir: false, size: e.size }, e.path, e.folder); };
    list.append(row);
  }
}
$('fq').addEventListener('input', () => { clearTimeout(sTimer); sTimer = setTimeout(search, 250); });
$('fq').addEventListener('search', () => { if (!$('fq').value) load(cur); });
$('ft').addEventListener('change', () => { if (searching()) search(); });

window.addEventListener('hashchange', () => { const p = decodeURIComponent(location.hash.slice(1) || '/'); if (p !== cur) load(p); });
load(cur);
