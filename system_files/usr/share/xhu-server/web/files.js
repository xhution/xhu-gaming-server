// xhu gaming server Filer – en utforskare för allt som delas på servern (samma filer som SFTP/Dolphin):
// platser, flikar bakåt/framåt, lista eller rutnät med bilder, sortering, markera flera, kopiera/klipp ut/klistra in,
// dra och släpp (flytta, Ctrl = kopiera, filer från datorn = ladda upp), byt namn, radera, zip, egenskaper,
// sökning bland alla filer, visning av bilder/filmer/musik/PDF och snabbtangenter.
'use strict';
// Öppnad från xhu gaming OS: nyckeln kommer i adressen (#t=…), sparas och tas bort ur adressen direkt.
(() => {
  const m = /(?:^#|&)t=([^&]+)/.exec(location.hash);
  if (m) {
    try { localStorage.setItem('xhu-server-token', decodeURIComponent(m[1])); } catch { /* privat läge */ }
    const rest = location.hash.replace(/(^#|&)t=[^&]+/, '').replace(/^#?&?/, '');
    history.replaceState(null, '', location.pathname + (rest ? '#' + rest : ''));
  }
})();
const token = (() => { try { return localStorage.getItem('xhu-server-token') || ''; } catch { return ''; } })();
const $ = (id) => document.getElementById(id);
const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('xhu-fx-' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('xhu-fx-' + k, JSON.stringify(v)); } catch { /* ok */ } } };
async function api(path, body) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await r.json(); } catch { /* inget svar */ }
  return { ok: r.ok, status: r.status, j };
}
function msg(t) { $('msg').textContent = t || ''; $('msg').hidden = !t; }
function human(n) { n = +n || 0; for (const u of ['B', 'kB', 'MB', 'GB', 'TB']) { if (n < 1000 || u === 'TB') return (n >= 100 || u === 'B' ? n.toFixed(0) : n.toFixed(1)).replace('.', ',') + ' ' + u; n /= 1000; } }
const date = (s) => s ? new Date(s * 1000).toLocaleString('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const join = (dir, n) => (dir === '/' ? '' : dir) + '/' + n;
const parent = (p) => p.replace(/\/[^/]+$/, '') || '/';
const base = (p) => p.split('/').filter(Boolean).pop() || 'Filer';

const IMG = /\.(jpe?g|png|gif|webp|bmp|avif|heic)$/i, VID = /\.(mp4|m4v|mov|webm|mkv)$/i, AUD = /\.(mp3|m4a|aac|flac|wav|ogg|opus)$/i, DOC = /\.(pdf|txt|md|log|nfo|srt|json|csv)$/i;
const KINDS = [['video', /\.(mp4|mkv|avi|mov|wmv|m4v|ts|m2ts|webm|mpe?g)$/i, '🎬', 'Film'], ['image', IMG, '🖼️', 'Bild'], ['audio', /\.(mp3|flac|wav|m4a|aac|ogg|opus|wma)$/i, '🎵', 'Musik'],
  ['program', /\.(exe|msi|appimage|deb|rpm|flatpak|apk|dmg|pkg|bat|sh|jar)$/i, '💿', 'Program'], ['archive', /\.(zip|rar|7z|tar|gz|tgz|xz|bz2|zst|iso|img|cab)$/i, '📦', 'Packad'],
  ['doc', /\.(pdf|txt|md|docx?|odt|rtf|xlsx?|csv|pptx?|epub|nfo|srt|json|log)$/i, '📄', 'Dokument']];
const kindOf = (e) => e.dir ? ['dir', null, '📁', 'Mapp'] : KINDS.find((k) => k[1].test(e.name)) || ['other', null, '📎', (e.name.split('.').pop() || '').toUpperCase() || 'Fil'];
const viewable = (n) => IMG.test(n) || VID.test(n) || AUD.test(n) || DOC.test(n);

// ---------- läge ----------
let cur = '/', ro = false, entries = [], shown = [], back = [], fwd = [], focusIdx = -1, anchor = -1;
let sortBy = store.get('sort', 'name'), sortDir = store.get('dir', 1), view = store.get('view', matchMedia('(max-width: 700px)').matches ? 'list' : 'list');
const selected = new Set();
let selMode = false, clip = null;          // { op: 'copy'|'move', paths: [] }
const touch = matchMedia('(hover: none)').matches;

// ---------- platser i sidopanelen ----------
const PLACES = [['/', 'Alla filer', '🗂️'], ['/Lager', 'Delat lager', '🧲'], ['/Media', 'Media', '🎞️'], ['/Klipp', 'Klipp', '✂️'],
  ['/Inspelningar', 'Inspelningar', '⏺️'], ['/Inkommande', 'Inkommande', '📥'], ['/Backup', 'Backup', '🛟']];
let usb = [];
async function loadSide() {
  const top = await api('/api/files/list?path=%2F');
  const have = new Set((top.j.entries || []).filter((e) => e.dir).map((e) => '/' + e.name));
  const u = have.has('/USB') ? await api('/api/files/list?path=%2FUSB') : { j: {} };
  usb = (u.j.entries || []).filter((e) => e.dir).map((e) => ['/USB/' + e.name, e.name, '💽']);
  const side = $('side'); side.replaceChildren(el('div', 'sh', 'PLATSER'));
  for (const [p, n, ic] of PLACES) if (p === '/' || have.has(p)) side.append(place(p, n, ic));
  if (usb.length) { side.append(el('div', 'sh', 'USB-DISKAR')); for (const [p, n, ic] of usb) side.append(place(p, n, ic)); }
  const extra = [...have].filter((p) => !PLACES.some((x) => x[0] === p) && p !== '/USB');
  if (extra.length) { side.append(el('div', 'sh', 'ÖVRIGT')); for (const p of extra) side.append(place(p, p.slice(1), '📁')); }
  markSide();
}
function place(p, n, ic) {
  const a = el('a', 'pl'); a.href = '#' + encodeURIComponent(p); a.dataset.p = p;
  a.append(el('span', 'ic', ic), el('span', 'nm', n));
  a.onclick = (ev) => { ev.preventDefault(); clearSearch(); go(p); if (innerWidth < 900) document.body.classList.remove('sideopen'); };
  dropTarget(a, () => p);
  return a;
}
function markSide() { for (const a of document.querySelectorAll('.pl')) a.classList.toggle('on', a.dataset.p === cur || (a.dataset.p !== '/' && cur.startsWith(a.dataset.p + '/'))); }

// ---------- bläddra ----------
async function go(p, how) {
  if (!token) { notPaired(); return; }
  const r = await api('/api/files/list?path=' + encodeURIComponent(p));
  if (!r.ok) { msg(r.j.error || 'Kunde inte läsa mappen.'); return; }
  if (how !== 'hist' && r.j.path !== cur) { back.push(cur); fwd = []; }
  msg(''); cur = r.j.path; ro = r.j.ro; entries = r.j.entries.map((e) => ({ ...e, path: join(cur, e.name) }));
  history.replaceState(null, '', '#' + encodeURIComponent(cur));
  $('space').textContent = r.j.free != null ? human(r.j.free) + ' ledigt' + (ro ? ' · skrivskyddad' : '') : '';
  for (const b of ['upb', 'upfolder', 'mk']) $(b).disabled = ro;
  selected.clear(); focusIdx = -1; anchor = -1;
  crumbs(); render(); markSide(); updTools();
  document.title = base(cur) + ' – xhu gaming server Filer';
}
function crumbs(text) {
  const cr = $('crumbs'); cr.replaceChildren();
  if (text) { cr.append(el('span', 'info', text)); return; }
  const a0 = el('a', null, 'Filer'); a0.onclick = (e) => { e.stopPropagation(); go('/'); }; dropTarget(a0, () => '/'); cr.append(a0);
  let acc = '';
  for (const part of cur.split('/').filter(Boolean)) {
    acc += '/' + part; const to = acc; cr.append(el('span', 'sep', '›'));
    const a = el('a', null, part); a.onclick = (e) => { e.stopPropagation(); go(to); }; dropTarget(a, () => to); cr.append(a);
  }
}
$('crumbs').onclick = () => { const i = $('pathin'); i.value = cur; i.hidden = false; $('crumbs').hidden = true; i.focus(); i.select(); };
$('pathin').onkeydown = (e) => { if (e.key === 'Enter') { $('pathin').blur(); go($('pathin').value.trim() || '/'); } if (e.key === 'Escape') $('pathin').blur(); };
$('pathin').onblur = () => { $('pathin').hidden = true; $('crumbs').hidden = false; };
$('bk').onclick = () => { if (!back.length) return; fwd.push(cur); go(back.pop(), 'hist'); };
$('fw').onclick = () => { if (!fwd.length) return; back.push(cur); go(fwd.pop(), 'hist'); };
$('upd').onclick = () => { if (cur !== '/') go(parent(cur)); };
$('re').onclick = () => { if (searching()) search(); else go(cur, 'hist'); loadSide(); };

// ---------- visning ----------
function sorted(list) {
  const k = sortBy, d = sortDir;
  return [...list].sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) :
    k === 'size' ? d * (a.size - b.size) : k === 'mtime' ? d * (a.mtime - b.mtime) :
    k === 'type' ? d * (kindOf(a)[3].localeCompare(kindOf(b)[3], 'sv') || a.name.localeCompare(b.name, 'sv', { numeric: true })) :
    d * a.name.localeCompare(b.name, 'sv', { numeric: true, sensitivity: 'base' })));
}
let thumbs = {};
function render(list) {
  shown = list || sorted(entries);
  const box = $('list'); box.replaceChildren(); box.className = 'list ' + view;
  $('cols').hidden = view !== 'list' || touch && innerWidth < 700;
  for (const s of document.querySelectorAll('#cols span')) s.classList.toggle('on', s.dataset.s === sortBy), s.dataset.dir = sortDir > 0 ? '↑' : '↓';
  if (!shown.length) box.append(el('p', 'empty', list ? 'Inga träffar.' : 'Mappen är tom. Dra hit filer eller tryck Ladda upp.'));
  shown.forEach((e, i) => box.append(row(e, i)));
  if (view === 'grid') loadThumbs();
  status();
}
function row(e, i) {
  const k = kindOf(e);
  const r = el('div', 'it'); r.dataset.i = i; r.tabIndex = -1; r.draggable = !touch;
  r.classList.toggle('sel', selected.has(e.path)); r.classList.toggle('cut', !!(clip && clip.op === 'move' && clip.paths.includes(e.path)));
  const cb = el('input', 'cb'); cb.type = 'checkbox'; cb.checked = selected.has(e.path); cb.tabIndex = -1;
  cb.onclick = (ev) => { ev.stopPropagation(); toggle(i, cb.checked); };
  const ic = el('span', 'ic', k[2]);
  if (view === 'grid' && IMG.test(e.name)) { const im = el('img'); im.loading = 'lazy'; im.alt = ''; im.dataset.p = e.path; if (thumbs[e.path]) im.src = thumbs[e.path]; ic.replaceChildren(im); }
  else if (view === 'grid' && VID.test(e.name)) { ic.dataset.v = e.path; ic.classList.add('vid'); if (vthumbs[e.path]) setVThumb(ic, vthumbs[e.path]); }
  const nm = el('span', 'nm'); nm.append(el('b', null, e.name));
  if (e.folder) nm.append(el('small', 'where', e.folder));
  r.append(cb, ic, nm, el('span', 'c-date', date(e.mtime)), el('span', 'c-type', k[3]), el('span', 'c-size', e.dir ? '' : human(e.size)));
  r.onclick = (ev) => click(ev, i);
  r.ondblclick = () => { if (!touch) open(e); };
  r.oncontextmenu = (ev) => { ev.preventDefault(); if (!selected.has(e.path)) only(i); menu(ev.clientX, ev.clientY, e); };
  // långt tryck i mobilen = markera
  let lp = null;
  r.addEventListener('touchstart', () => { lp = setTimeout(() => { lp = 'done'; if (!selMode) setSelMode(true); toggle(i, true); navigator.vibrate?.(15); }, 480); }, { passive: true });
  r.addEventListener('touchend', (ev) => { if (lp === 'done') ev.preventDefault(); clearTimeout(lp); lp = null; });
  r.addEventListener('touchmove', () => { clearTimeout(lp); lp = null; }, { passive: true });
  // dra
  r.ondragstart = (ev) => { if (!selected.has(e.path)) only(i); ev.dataTransfer.setData('application/x-xhu-paths', JSON.stringify([...selected])); ev.dataTransfer.effectAllowed = 'copyMove'; };
  if (e.dir) dropTarget(r, () => e.path);
  return r;
}
// miniatyrer: bilder visas direkt, filmer får en bild ur filmen (görs en gång i webbläsaren och sparas på servern)
let vthumbs = {}, vfail = new Set(), vgen = 0;
function setVThumb(ic, url) {
  const im = new Image(); im.alt = ''; im.src = url;
  im.onload = () => ic.replaceChildren(im, el('i', 'play', '▶'));
}
async function loadThumbs() {
  const need = shown.filter((e) => (IMG.test(e.name) && !thumbs[e.path]) || (VID.test(e.name) && !vthumbs[e.path] && !vfail.has(e.path))).map((e) => e.path).slice(0, 300);
  if (!need.length) return;
  const r = await api('/api/files/tickets', { paths: need }); if (!r.ok) return;
  Object.assign(thumbs, r.j.urls || {}); Object.assign(vthumbs, r.j.vthumbs || {});
  for (const im of document.querySelectorAll('#list img[data-p]')) if (!im.src && thumbs[im.dataset.p]) im.src = thumbs[im.dataset.p];
  for (const ic of document.querySelectorAll('#list .ic[data-v]')) if (vthumbs[ic.dataset.v] && !ic.querySelector('img')) setVThumb(ic, vthumbs[ic.dataset.v]);
  const make = Object.entries(r.j.make || {}); if (!make.length) return;
  const gen = ++vgen;
  // två filmer åt gången, de som syns först
  const queue = make.slice(); const work = async () => {
    while (queue.length && gen === vgen) {
      const [p, url] = queue.shift();
      const jpg = await frameOf(url);
      if (!jpg) { vfail.add(p); continue; }
      vthumbs[p] = jpg;
      for (const ic of document.querySelectorAll('#list .ic[data-v]')) if (ic.dataset.v === p) setVThumb(ic, jpg);
      api('/api/files/thumb', { path: p, jpeg: jpg.split(',')[1] });
    }
  };
  work(); work();
}
function frameOf(url) {
  return new Promise((res) => {
    const v = document.createElement('video'); let done = false;
    const end = (x) => { if (done) return; done = true; clearTimeout(t); v.removeAttribute('src'); v.load(); res(x); };
    const t = setTimeout(() => end(null), 20000);
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    v.onerror = () => end(null);
    v.onloadedmetadata = () => { const d = isFinite(v.duration) ? v.duration : 0; v.currentTime = d > 20 ? Math.min(d * 0.15, 120) : d / 3; };
    v.onseeked = () => {
      try {
        const w = 320, h = Math.round(w * (v.videoHeight || 9) / (v.videoWidth || 16)); if (!v.videoWidth) return end(null);
        const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(v, 0, 0, w, h);
        end(c.toDataURL('image/jpeg', 0.72));
      } catch { end(null); }
    };
    v.src = url;
  });
}
function status() {
  const nd = shown.filter((e) => e.dir).length, nf = shown.length - nd;
  const bytes = shown.reduce((s, e) => s + (e.dir ? 0 : e.size), 0);
  $('status').textContent = `${nd} mappar · ${nf} filer${nf ? ' · ' + human(bytes) : ''}`;
  const sel = shown.filter((e) => selected.has(e.path));
  const sb = sel.reduce((s, e) => s + (e.dir ? 0 : e.size), 0);
  $('selstatus').textContent = sel.length ? `${sel.length} markerade${sb ? ' · ' + human(sb) : ''}` : '';
  $('selbar').hidden = !(selMode || (touch && selected.size));
  $('selcount').textContent = `${selected.size} markerade`;
  for (const b of ['selzip', 'selcopy']) $(b).disabled = !selected.size;
  for (const b of ['seldel', 'selcut']) $(b).disabled = !selected.size || ro;
  document.body.classList.toggle('selmode', !$('selbar').hidden);
  $('selb').classList.toggle('on', selMode);
}
for (const s of document.querySelectorAll('#cols span')) s.onclick = () => { if (sortBy === s.dataset.s) sortDir = -sortDir; else { sortBy = s.dataset.s; sortDir = 1; } savedSort(); };
function savedSort() { store.set('sort', sortBy); store.set('dir', sortDir); $('sort').value = sortBy; $('dir').textContent = sortDir > 0 ? '↓' : '↑'; searching() ? render(sorted(shown)) : render(); }
$('sort').value = sortBy; $('dir').textContent = sortDir > 0 ? '↓' : '↑';
$('sort').onchange = () => { sortBy = $('sort').value; savedSort(); };
$('dir').onclick = () => { sortDir = -sortDir; savedSort(); };
$('view').onclick = () => { view = view === 'list' ? 'grid' : 'list'; store.set('view', view); $('view').textContent = view === 'list' ? '▦' : '☰'; render(searching() ? shown : null); };
$('view').textContent = view === 'list' ? '▦' : '☰';

// ---------- markera ----------
function click(ev, i) {
  const e = shown[i];
  if (ev.shiftKey && anchor >= 0) { const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)]; if (!ev.ctrlKey && !ev.metaKey) selected.clear(); for (let k = a; k <= b; k++) selected.add(shown[k].path); refreshSel(); focus(i); return; }
  if (ev.ctrlKey || ev.metaKey) { toggle(i, !selected.has(e.path)); anchor = i; return; }
  if (selMode || (touch && selected.size)) { toggle(i, !selected.has(e.path)); return; }
  if (touch) { open(e); return; }
  only(i);
}
function only(i) { selected.clear(); selected.add(shown[i].path); anchor = i; refreshSel(); focus(i); }
function toggle(i, on) { const p = shown[i].path; if (on) selected.add(p); else selected.delete(p); anchor = i; refreshSel(); focus(i); }
function refreshSel() {
  for (const r of document.querySelectorAll('#list .it')) { const on = selected.has(shown[+r.dataset.i].path); r.classList.toggle('sel', on); r.querySelector('.cb').checked = on; }
  status();
}
function focus(i) { focusIdx = i; const r = document.querySelector(`#list .it[data-i="${i}"]`); for (const x of document.querySelectorAll('#list .it.fo')) x.classList.remove('fo'); if (r) { r.classList.add('fo'); r.scrollIntoView({ block: 'nearest' }); } }
function setSelMode(on) { selMode = on; if (!on) selected.clear(); document.body.classList.toggle('picking', on); refreshSel(); }
$('selb').onclick = () => setSelMode(!selMode);
$('selx').onclick = () => setSelMode(false);
$('selmore').onclick = (ev) => { ev.stopPropagation(); const sel = shown.filter((e) => selected.has(e.path)); const r = $('selbar').getBoundingClientRect(); menu(innerWidth / 2 - 115, r.top - 10, sel.length === 1 ? sel[0] : null); };
$('selall').onclick = () => { for (const e of shown) selected.add(e.path); refreshSel(); };
const selPaths = () => shown.filter((e) => selected.has(e.path)).map((e) => e.path);

// ---------- öppna ----------
function open(e) {
  if (e.dir) { clearSearch(); go(e.path); return; }
  if (viewable(e.name)) { openViewer(e, shown); return; }
  download(e.path, e.name);
}
async function download(path, name) {
  const r = await api('/api/files/ticket', { path }); if (!r.ok) { msg(r.j.error); return; }
  const a = el('a'); a.href = r.j.url; a.download = name; document.body.append(a); a.click(); a.remove();
}
async function zip(paths) {
  const r = await api('/api/files/zipticket', { paths }); if (!r.ok) { msg(r.j.error); return; }
  const a = el('a'); a.href = r.j.url; document.body.append(a); a.click(); a.remove();
}

// ---------- högerklick / ⋯ ----------
function menu(x, y, e) {
  const m = $('menu'); m.replaceChildren(); const n = selected.size;
  const add = (t, key, fn, dis, cls) => { const b = el('button', cls || '', t); if (key) b.append(el('kbd', null, key)); b.disabled = !!dis; b.onclick = () => { hideMenu(); fn(); }; m.append(b); };
  const line = () => m.append(el('hr'));
  if (e && n <= 1) {
    add(e.dir ? 'Öppna' : viewable(e.name) ? 'Visa' : 'Ladda ner', 'Enter', () => open(e));
    if (!e.dir && viewable(e.name)) add('Ladda ner', '', () => download(e.path, e.name));
    if (e.folder) add('Öppna mappen den ligger i', '', () => { clearSearch(); go(e.folder); });
  }
  if (n) {
    line();
    add('Kopiera', 'Ctrl+C', () => setClip('copy'));
    add('Klipp ut', 'Ctrl+X', () => setClip('move'), ro);
    add(n > 1 ? `Ladda ner ${n} som zip` : 'Ladda ner som zip', '', () => zip(selPaths()));
  }
  if (clip) add(`Klistra in ${clip.paths.length} här`, 'Ctrl+V', () => paste(e && e.dir && n <= 1 ? e.path : cur), ro && !(e && e.dir));
  line();
  if (n === 1) add('Byt namn', 'F2', () => rename(e || shown.find((x) => selected.has(x.path))), ro);
  if (n) add(n > 1 ? `Radera ${n}` : 'Radera', 'Del', () => del(selPaths()), ro, 'danger');
  if (!e || e.dir) add('Ny mapp', 'Ctrl+Shift+N', newFolder, ro);
  add('Egenskaper', 'Alt+Enter', () => props(n === 1 ? (e || shown.find((x) => selected.has(x.path))) : null));
  m.hidden = false;
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(6, Math.min(x, innerWidth - w - 6)) + 'px'; m.style.top = Math.max(6, Math.min(y, innerHeight - h - 6)) + 'px';
}
function hideMenu() { $('menu').hidden = true; }
addEventListener('click', (ev) => { if (!$('menu').contains(ev.target)) hideMenu(); });
$('pane').oncontextmenu = (ev) => { if (ev.target.closest('.it')) return; ev.preventDefault(); selected.clear(); refreshSel(); menu(ev.clientX, ev.clientY, null); };
$('list').onclick = (ev) => { if (ev.target === $('list') && !touch) { selected.clear(); refreshSel(); } };

// ---------- dialoger ----------
function dialog(title, body, buttons) {
  return new Promise((done) => {
    $('dt').textContent = title; const db = $('db'); db.replaceChildren(); if (body) db.append(body);
    const bt = $('dbtns'); bt.replaceChildren();
    for (const [t, cls, val] of buttons) { const b = el('button', cls, t); b.onclick = () => { $('dlg').hidden = true; done(typeof val === 'function' ? val() : val); }; bt.append(b); }
    $('dlg').hidden = false; (db.querySelector('input') || bt.lastChild).focus();
  });
}
async function ask(title, value, okText) {
  const i = el('input'); i.value = value || ''; i.spellcheck = false;
  i.onkeydown = (e) => { if (e.key === 'Enter') $('dbtns').lastChild.click(); if (e.key === 'Escape') $('dbtns').firstChild.click(); };
  setTimeout(() => { const dot = i.value.lastIndexOf('.'); i.setSelectionRange(0, dot > 0 ? dot : i.value.length); }, 0);
  return dialog(title, i, [['Avbryt', '', null], [okText || 'OK', 'lime', () => i.value.trim()]]);
}
async function confirmBox(title, text, okText, danger) { return dialog(title, el('p', null, text), [['Avbryt', '', false], [okText, danger ? 'danger' : 'lime', true]]); }

// ---------- åtgärder ----------
async function newFolder() {
  const n = await ask('Ny mapp', 'Ny mapp', 'Skapa'); if (!n) return;
  const r = await api('/api/files/op', { op: 'mkdir', path: cur, name: n }); if (!r.ok) { msg(r.j.error); return; }
  await go(cur, 'hist'); const i = shown.findIndex((e) => e.name === n); if (i >= 0) only(i);
}
async function rename(e) {
  if (!e) return; const n = await ask('Byt namn', e.name, 'Byt namn'); if (!n || n === e.name) return;
  const r = await api('/api/files/op', { op: 'rename', path: e.path, name: n }); if (!r.ok) { msg(r.j.error); return; }
  await go(cur, 'hist'); const i = shown.findIndex((x) => x.name === n); if (i >= 0) only(i);
}
async function del(paths) {
  if (!paths.length) return;
  const one = paths.length === 1 ? base(paths[0]) : null;
  if (!await confirmBox('Radera', one ? `Radera ”${one}”? Mappar raderas med allt i dem. Det går inte att ångra.` : `Radera ${paths.length} markerade? Mappar raderas med allt i dem. Det går inte att ångra.`, 'Radera', true)) return;
  for (const p of paths) { const r = await api('/api/files/op', { op: 'delete', path: p }); if (!r.ok) { msg(r.j.error); break; } }
  setSelMode(false); go(cur, 'hist');
}
async function props(e) {
  const box = el('div', 'props');
  const rowp = (k, v) => { const d = el('div'); d.append(el('span', null, k), el('b', null, v)); box.append(d); return d.querySelector('b'); };
  if (e) {
    rowp('Namn', e.name); rowp('Typ', kindOf(e)[3]); rowp('Plats', e.folder || parent(e.path)); rowp('Ändrad', date(e.mtime));
    const sz = rowp('Storlek', e.dir ? 'räknar …' : human(e.size) + ` (${(+e.size).toLocaleString('sv-SE')} byte)`);
    if (e.dir) api('/api/files/op', { op: 'info', path: e.path }).then((r) => { sz.textContent = r.ok ? `${human(r.j.size)} · ${r.j.count.toLocaleString('sv-SE')} filer` : (r.j.error || '–'); });
  } else {
    const sel = selPaths();
    if (sel.length) { rowp('Markerade', String(sel.length)); const sz = rowp('Storlek', 'räknar …');
      Promise.all(sel.map((p) => api('/api/files/op', { op: 'info', path: p }))).then((rs) => { const t = rs.reduce((s, r) => s + (r.ok ? r.j.size : 0), 0), c = rs.reduce((s, r) => s + (r.ok ? r.j.count : 0), 0); sz.textContent = `${human(t)} · ${c.toLocaleString('sv-SE')} filer`; }); }
    else { rowp('Mapp', cur); rowp('Innehåll', $('status').textContent); rowp('Ledigt', $('space').textContent || '–'); }
  }
  await dialog('Egenskaper', box, [['Stäng', 'lime', null]]);
}

// ---------- kopiera / klipp ut / klistra in ----------
function setClip(op, paths) {
  paths = paths || selPaths(); if (!paths.length) return;
  clip = { op, paths }; updTools(); render(searching() ? shown : null);
  toast(`${paths.length} ${op === 'copy' ? 'kopierade' : 'urklippta'} – gå till en mapp och tryck Klistra in`);
}
function updTools() { $('paste').hidden = !clip; $('paste').disabled = ro; if (clip) $('paste').textContent = `📋 Klistra in ${clip.paths.length}`; }
$('paste').onclick = () => paste(cur);
async function paste(dest, op, paths) {
  const c = paths ? { op, paths } : clip; if (!c) return;
  if (c.op === 'move' && c.paths.every((p) => parent(p) === dest)) { toast('Redan i den här mappen.'); return; }
  const r = await api('/api/files/transfer', { op: c.op, paths: c.paths, dest });
  if (!r.ok) { msg(r.j.error || 'Det gick inte.'); return; }
  if (!paths && c.op === 'move') clip = null;
  updTools(); setSelMode(false); watchJob(r.j);
}
$('selcopy').onclick = () => { setClip('copy'); setSelMode(false); };
$('selcut').onclick = () => { setClip('move'); setSelMode(false); };
$('selzip').onclick = () => { zip(selPaths()); setSelMode(false); };
$('seldel').onclick = () => del(selPaths());

const jobs = {};
function watchJob(j) {
  let box = jobs[j.id];
  if (!box) { box = jobs[j.id] = el('div', 'job'); $('jobs').append(box); }
  const pct = j.total ? Math.min(100, Math.round(100 * j.done / j.total)) : (j.state === 'klar' ? 100 : 0);
  box.replaceChildren();
  const top = el('div', 'jt'); top.append(el('b', null, `${j.op === 'copy' ? 'Kopierar' : 'Flyttar'} ${j.count} till ${base(j.dest)}`));
  if (j.state === 'pågår') { const x = el('button', 'x', 'Avbryt'); x.onclick = () => api('/api/files/jobcancel', { id: j.id }); top.append(x); }
  const bar = el('div', 'bar'); const i = el('i'); i.style.width = pct + '%'; bar.append(i);
  box.append(top, bar, el('small', null, j.state === 'pågår' ? `${pct} % · ${human(j.done)} av ${human(j.total)}${j.current ? ' · ' + j.current : ''}` : j.state === 'klar' ? '✓ Klart' : '✗ ' + (j.error || j.state)));
  if (j.state === 'pågår') setTimeout(async () => { const r = await api('/api/files/jobs'); const nj = (r.j.jobs || []).find((x) => x.id === j.id); if (nj) watchJob(nj); }, 700);
  else { if (parent(j.dest + '/x') === j.dest && (cur === j.dest || cur.startsWith(j.dest)) || true) go(cur, 'hist'); setTimeout(() => { box.remove(); delete jobs[j.id]; }, j.state === 'klar' ? 3500 : 12000); }
}
async function resumeJobs() { const r = await api('/api/files/jobs'); for (const j of r.j.jobs || []) if (j.state === 'pågår') watchJob(j); }
let toastT = null;
function toast(t) { let b = document.querySelector('.toast'); if (!b) { b = el('div', 'toast'); document.body.append(b); } b.textContent = t; b.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => b.classList.remove('show'), 2600); }

// ---------- dra och släpp ----------
function dropTarget(node, dest) {
  node.addEventListener('dragover', (ev) => {
    const t = ev.dataTransfer.types;
    if (!t.includes('application/x-xhu-paths') && !t.includes('Files')) return;
    ev.preventDefault(); ev.stopPropagation(); node.classList.add('dropon');
    ev.dataTransfer.dropEffect = t.includes('Files') || ev.ctrlKey ? 'copy' : 'move';
  });
  node.addEventListener('dragleave', () => node.classList.remove('dropon'));
  node.addEventListener('drop', (ev) => {
    ev.preventDefault(); ev.stopPropagation(); node.classList.remove('dropon'); $('drop').hidden = true;
    const to = dest(); const raw = ev.dataTransfer.getData('application/x-xhu-paths');
    if (raw) { const paths = JSON.parse(raw).filter((p) => p !== to); if (paths.length) paste(to, ev.ctrlKey ? 'copy' : 'move', paths); return; }
    dropUpload(ev.dataTransfer, to);
  });
}
const pane = $('pane');
pane.addEventListener('dragover', (ev) => { if (!ev.dataTransfer.types.includes('Files') || ro) return; ev.preventDefault(); $('dropto').textContent = base(cur); $('drop').hidden = false; });
pane.addEventListener('dragleave', (ev) => { if (!pane.contains(ev.relatedTarget)) $('drop').hidden = true; });
pane.addEventListener('drop', (ev) => { ev.preventDefault(); $('drop').hidden = true; if (!ev.dataTransfer.types.includes('Files') || ro) return; dropUpload(ev.dataTransfer, cur); });
async function dropUpload(dt, to) {
  const items = [...(dt.items || [])].map((x) => x.webkitGetAsEntry && x.webkitGetAsEntry()).filter(Boolean);
  if (!items.length) { for (const f of dt.files) upload(f, to); return; }
  const walk = async (entry, sub) => {
    if (entry.isFile) { const f = await new Promise((ok, bad) => entry.file(ok, bad)); return upload(f, to, sub); }
    const rd = entry.createReader(); const dir = sub ? sub + '/' + entry.name : entry.name;
    await api('/api/files/op', { op: 'mkdirp', path: to, sub: dir });
    let batch; do { batch = await new Promise((ok) => rd.readEntries(ok, () => ok([]))); for (const e of batch) await walk(e, dir); } while (batch.length);
  };
  for (const it of items) await walk(it, '');
}

// ---------- ladda upp ----------
$('upb').onclick = () => $('upf').click();
$('upfolder').onclick = () => $('updir').click();
$('upf').onchange = () => { for (const f of $('upf').files) upload(f, cur); $('upf').value = ''; };
$('updir').onchange = async () => {
  const files = [...$('updir').files]; const dirs = new Set();
  for (const f of files) { const d = (f.webkitRelativePath || f.name).split('/').slice(0, -1).join('/'); if (d) dirs.add(d); }
  for (const d of [...dirs].sort()) await api('/api/files/op', { op: 'mkdirp', path: cur, sub: d });
  for (const f of files) upload(f, cur, (f.webkitRelativePath || '').split('/').slice(0, -1).join('/'));
  $('updir').value = '';
};
const upq = []; let upActive = 0;
function upload(f, folder, sub) {
  return new Promise((done) => { upq.push({ f, folder: sub ? join(folder, sub) : folder, done }); pump(); });
}
function pump() {
  while (upActive < 3 && upq.length) {
    const { f, folder, done } = upq.shift(); upActive++;
    const box = el('div', 'job'); const t = el('small', null, `${f.name} · ${human(f.size)}`); const bar = el('div', 'bar'); const i = el('i'); bar.append(i);
    box.append(el('b', null, '⬆ ' + f.name), bar, t); $('jobs').append(box);
    const x = new XMLHttpRequest();
    x.open('POST', `/api/files/up?path=${encodeURIComponent(folder)}&name=${encodeURIComponent(f.name)}`);
    x.setRequestHeader('Authorization', 'Bearer ' + token);
    x.upload.onprogress = (ev) => { if (ev.lengthComputable) { i.style.width = (ev.loaded / ev.total * 100).toFixed(1) + '%'; t.textContent = `${Math.round(ev.loaded / ev.total * 100)} % · ${human(ev.loaded)} av ${human(ev.total)}`; } };
    const fin = (ok, why) => { upActive--; t.textContent = ok ? '✓ Uppladdad' : '✗ ' + why; i.style.width = '100%'; setTimeout(() => box.remove(), ok ? 2500 : 10000);
      if (ok && (cur === folder || parent(folder) === cur)) refreshSoon(); done(); pump(); };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { /* */ } fin(x.status === 200, j.error || x.status); };
    x.onerror = () => fin(false, 'anslutningen bröts');
    x.send(f);
  }
}
let rT = null; function refreshSoon() { clearTimeout(rT); rT = setTimeout(() => { if (!searching()) go(cur, 'hist'); }, 600); }
$('mk').onclick = newFolder;

// ---------- sök bland alla delade filer ----------
let sTimer = null, sSeq = 0;
function searching() { return $('fq').value.trim().length >= 2; }
function clearSearch() { if ($('fq').value) { $('fq').value = ''; } }
async function search() {
  const q = $('fq').value.trim(), seq = ++sSeq;
  if (q.length < 2) { go(cur, 'hist'); return; }
  const r = await api(`/api/files/search?q=${encodeURIComponent(q)}&type=${$('ft').value}`);
  if (seq !== sSeq) return;
  if (!r.ok) { msg(r.j.error || 'Sökningen gick inte.'); return; }
  msg(''); selected.clear();
  const n = r.j.items.length;
  crumbs(r.j.busy && !r.j.count ? 'Läser in filerna första gången …' : `${n}${r.j.more ? '+' : ''} träffar för ”${q}” bland ${r.j.count.toLocaleString('sv-SE')} filer och mappar`);
  render(sorted(r.j.items.map((e) => ({ ...e }))));
}
$('fq').addEventListener('input', () => { clearTimeout(sTimer); sTimer = setTimeout(search, 250); });
$('fq').addEventListener('search', () => { if (!$('fq').value) go(cur, 'hist'); });
$('ft').addEventListener('change', () => { if (searching()) search(); });

// ---------- snabbtangenter ----------
addEventListener('keydown', (ev) => {
  if (!$('viewer').hidden) { if (ev.key === 'Escape') closeV(); if (ev.key === 'ArrowLeft') $('vprev').click(); if (ev.key === 'ArrowRight') $('vnext').click(); return; }
  if (!$('dlg').hidden) return;
  const inField = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '');
  const ctrl = ev.ctrlKey || ev.metaKey, k = ev.key;
  if (ctrl && k.toLowerCase() === 'f') { ev.preventDefault(); $('fq').focus(); $('fq').select(); return; }
  if (k === 'F5') { ev.preventDefault(); $('re').click(); return; }
  if (ev.altKey && k === 'ArrowLeft') { ev.preventDefault(); $('bk').click(); return; }
  if (ev.altKey && k === 'ArrowRight') { ev.preventDefault(); $('fw').click(); return; }
  if (ctrl && k.toLowerCase() === 'l') { ev.preventDefault(); $('crumbs').click(); return; }
  if (inField) { if (k === 'Escape') document.activeElement.blur(); return; }
  const sel = shown.filter((e) => selected.has(e.path));
  if (k === 'Escape' && !$('menu').hidden) { hideMenu(); return; }
  if (k === 'Escape') { if (selMode) setSelMode(false); else { selected.clear(); refreshSel(); } }
  else if (ctrl && k.toLowerCase() === 'a') { ev.preventDefault(); for (const e of shown) selected.add(e.path); refreshSel(); }
  else if (ctrl && k.toLowerCase() === 'c') setClip('copy');
  else if (ctrl && k.toLowerCase() === 'x' && !ro) setClip('move');
  else if (ctrl && k.toLowerCase() === 'v' && clip) paste(cur);
  else if (ctrl && ev.shiftKey && k.toLowerCase() === 'n') { ev.preventDefault(); if (!ro) newFolder(); }
  else if (k === 'Delete' && sel.length && !ro) del(sel.map((e) => e.path));
  else if (k === 'F2' && sel.length === 1 && !ro) { ev.preventDefault(); rename(sel[0]); }
  else if (k === 'Enter' && ev.altKey) props(sel.length === 1 ? sel[0] : null);
  else if (k === 'Enter' && sel.length === 1) open(sel[0]);
  else if (k === 'Backspace') { ev.preventDefault(); $('upd').click(); }
  else if (/^Arrow(Up|Down|Left|Right)$/.test(k) || k === 'Home' || k === 'End') {
    ev.preventDefault(); if (!shown.length) return;
    const cols = view === 'grid' ? Math.max(1, Math.round($('list').clientWidth / (document.querySelector('#list .it')?.offsetWidth || 1))) : 1;
    let i = focusIdx < 0 ? 0 : focusIdx;
    i = k === 'Home' ? 0 : k === 'End' ? shown.length - 1 : k === 'ArrowDown' ? i + cols : k === 'ArrowUp' ? i - cols : k === 'ArrowRight' ? i + (view === 'grid' ? 1 : 0) : i - (view === 'grid' ? 1 : 0);
    i = Math.max(0, Math.min(shown.length - 1, i));
    if (ev.shiftKey) { if (anchor < 0) anchor = focusIdx < 0 ? i : focusIdx; selected.clear(); for (let q = Math.min(anchor, i); q <= Math.max(anchor, i); q++) selected.add(shown[q].path); refreshSel(); focus(i); }
    else only(i);
  } else if (k.length === 1 && !ctrl && !ev.altKey) {   // hoppa till namnet som börjar med bokstaven
    const s = k.toLowerCase(); const start = focusIdx + 1;
    const i = [...shown.slice(start), ...shown.slice(0, start)].findIndex((e) => e.name.toLowerCase().startsWith(s));
    if (i >= 0) only((i + start) % shown.length);
  }
});

// ---------- visa bilder, filmer, musik och dokument ----------
let vlist = [], vi = 0, vcur = null;
async function openViewer(e, list) {
  vlist = list.filter((x) => !x.dir && viewable(x.name)); vi = Math.max(0, vlist.findIndex((x) => x.path === e.path));
  $('viewer').hidden = false; document.body.style.overflow = 'hidden'; await showV();
}
async function showV() {
  const e = vlist[vi]; if (!e) return; vcur = e;
  $('vname').textContent = e.name; $('vcount').textContent = vlist.length > 1 ? `${vi + 1} / ${vlist.length}` : '';
  $('vprev').hidden = $('vnext').hidden = vlist.length < 2;
  const b = $('vbody'); b.replaceChildren(el('div', 'muted', 'Laddar …'));
  const r = thumbs[e.path] ? { ok: true, j: { url: thumbs[e.path] } } : await api('/api/files/ticket', { path: e.path, view: true });
  if (vcur !== e) return;
  if (!r.ok) { b.replaceChildren(el('div', 'muted', r.j.error || 'Kunde inte öppna filen.')); return; }
  e.url = r.j.url; let m;
  if (IMG.test(e.name)) { m = el('img'); m.alt = e.name; }
  else if (VID.test(e.name)) { m = el('video'); m.controls = true; m.playsInline = true; m.autoplay = true; }
  else if (AUD.test(e.name)) { m = el('audio'); m.controls = true; m.autoplay = true; }
  else { m = el('iframe'); m.title = e.name; }
  m.src = r.j.url; m.onerror = () => { if (VID.test(e.name)) b.append(el('p', 'muted', 'Webbläsaren kan inte spela den här filmen. Ladda ner den eller öppna den i XHU Media Server.')); };
  b.replaceChildren(m);
  const nx = vlist[vi + 1]; if (nx && IMG.test(nx.name) && !nx.url && !thumbs[nx.path]) api('/api/files/ticket', { path: nx.path, view: true }).then((q) => { if (q.ok) { nx.url = q.j.url; thumbs[nx.path] = q.j.url; new Image().src = q.j.url; } });
}
function closeV() { $('viewer').hidden = true; $('vbody').replaceChildren(); document.body.style.overflow = ''; vcur = null; }
$('vx').onclick = closeV;
$('vprev').onclick = () => { vi = (vi - 1 + vlist.length) % vlist.length; showV(); };
$('vnext').onclick = () => { vi = (vi + 1) % vlist.length; showV(); };
let tx = null;
$('vbody').addEventListener('touchstart', (ev) => { tx = ev.touches[0].clientX; }, { passive: true });
$('vbody').addEventListener('touchend', (ev) => { if (tx == null || vlist.length < 2) return; const dx = ev.changedTouches[0].clientX - tx; tx = null;
  if (Math.abs(dx) > 60 && IMG.test(vcur?.name || '')) (dx < 0 ? $('vnext') : $('vprev')).click(); }, { passive: true });
$('vdl').onclick = () => { if (vcur) download(vcur.path, vcur.name); };
$('vshare').onclick = async () => { const e = vcur; if (!e || !e.url) return;
  try {
    if ((e.size || 0) > 150e6) { alert('Filen är för stor för att dela direkt – ladda ner den först.'); return; }
    const blob = await (await fetch(e.url)).blob(); const f = new File([blob], e.name, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: e.name });
    else alert('Den här webbläsaren kan inte dela filer direkt – använd Ladda ner.');
  } catch (err) { if (err && err.name !== 'AbortError') alert('Det gick inte att dela filen.'); }
};

// ---------- start ----------
function notPaired() {
  msg(''); const box = $('list'); box.replaceChildren();
  const p = el('div', 'empty'); p.append(el('b', null, 'Den här enheten är inte parad med servern än.'), el('br'),
    el('span', null, 'Öppna serverappen, para ihop med koden på serverns skärm och kom sedan tillbaka hit.'));
  const a = el('a', 'btn lime', 'Para ihop'); a.href = '/'; p.append(el('br'), a); box.append(p);
}
// mobilen: sidopanelen som en meny
const sideBtn = el('button', 'sidebtn', '☰'); sideBtn.title = 'Platser'; sideBtn.onclick = () => document.body.classList.toggle('sideopen');
document.querySelector('.fxbar .nav').prepend(sideBtn);
$('pane').addEventListener('click', () => document.body.classList.remove('sideopen'));
window.addEventListener('hashchange', () => { const p = decodeURIComponent(location.hash.slice(1) || '/'); if (p !== cur && !p.startsWith('t=')) go(p); });
if (!token) notPaired();
else { go(decodeURIComponent(location.hash.slice(1) || '/'), 'hist'); loadSide(); resumeJobs(); }
