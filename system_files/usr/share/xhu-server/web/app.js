'use strict';
const $ = (id) => document.getElementById(id);
const store = {
  get() { try { return localStorage.getItem('xhu-server-token'); } catch { return null; } },
  set(v) { try { v ? localStorage.setItem('xhu-server-token', v) : localStorage.removeItem('xhu-server-token'); } catch {} },
};
let token = store.get();
let myId = (() => { try { return localStorage.getItem('xhu-server-id'); } catch { return null; } })();

function human(n) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i < 3 ? n.toFixed(0) : n.toFixed(1)) + ' ' + u[i];
}
function since(s) {
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}
function setBar(el, pct) { el.style.width = Math.max(0, Math.min(100, pct)) + '%'; el.classList.toggle('hot', pct > 90); }
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(path, { ...opts, headers });
  let j = {}; try { j = await r.json(); } catch {}
  return { ok: r.ok, status: r.status, j };
}

function show(paired) { $('pair').hidden = paired; $('dash').hidden = !paired; }

async function refresh() {
  if (!token) { show(false); return; }
  let r;
  try { r = await api('/api/status'); } catch { $('dot').classList.remove('on'); return; }
  if (r.status === 401) { token = null; store.set(null); show(false); return; }
  if (!r.ok) return;
  const s = r.j; show(true); $('dot').classList.add('on');
  $('name').textContent = s.name; $('ver').textContent = s.version;
  $('up').textContent = 'Igång ' + since(s.uptime);
  $('addr').textContent = (s.ips || []).map((ip) => `http://${ip}:8484`).join('  ·  ');
  $('cpu').textContent = s.cpu == null ? '–' : s.cpu + ' %'; setBar($('cpub'), s.cpu || 0);
  $('cpus').textContent = `${s.cores} trådar · belastning ${s.load.toFixed(2)}`;
  if (s.mem && s.mem.total) {
    const p = 100 * s.mem.used / s.mem.total;
    $('mem').textContent = p.toFixed(0) + ' %'; setBar($('memb'), p);
    $('mems').textContent = `${human(s.mem.used)} av ${human(s.mem.total)}`;
  }
  $('temp').textContent = s.temp == null ? '–' : s.temp + ' °C';
  $('temps').textContent = s.temp == null ? 'ingen givare' : s.temp > 85 ? 'Varm! Rensa fläktarna' : 'processorn';
  if (s.battery) { $('bat').textContent = s.battery.percent + ' %'; $('bats').textContent = s.battery.status; }
  else { $('bat').textContent = '–'; $('bats').textContent = 'inget batteri'; }
  if (s.gpu) {
    $('gpucard').hidden = false; $('gpun').textContent = s.gpu.name; setBar($('gpub'), s.gpu.util);
    $('gpus').textContent = `${s.gpu.util} % · ${s.gpu.temp} °C · ${s.gpu.mem_used} av ${s.gpu.mem_total} MB`;
  }
  const dk = $('disks'); dk.replaceChildren();
  for (const d of s.disks) {
    const w = el('div', 'item'); const left = el('div'); left.append(el('b', null, d.mount));
    const b = el('div', 'bar'); const i = el('i'); b.append(i); left.append(b); setBar(i, 100 * d.used / d.total);
    w.append(left, el('span', 'muted', `${human(d.free)} ledigt av ${human(d.total)}`)); dk.append(w);
  }
  renderRemote(s.remote);
  const dv = $('devs'); dv.replaceChildren();
  for (const d of s.devices) {
    const on = Date.now() / 1000 - d.seen < 40;
    const w = el('div', 'item');
    const right = el('span', 'muted', on ? 'ansluten' : 'senast ' + new Date(d.seen * 1000).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }));
    w.append(el('span', null, (on ? '● ' : '○ ') + d.name + (d.id === myId ? ' (den här)' : '')));
    if (!on && d.can_wake) {
      const b = el('button', 'small lime', 'Väck');
      b.addEventListener('click', async () => {
        b.disabled = true; b.textContent = 'Väcker …';
        const r = await api('/api/wake', { method: 'POST', body: JSON.stringify({ id: d.id }) });
        b.textContent = r.ok ? 'Skickat' : 'Gick inte'; setTimeout(() => { b.disabled = false; b.textContent = 'Väck'; }, 8000);
      });
      w.append(b);
    } else w.append(right);
    dv.append(w);
  }
  if (document.activeElement !== $('newname') && !$('newname').value) $('newname').placeholder = s.name;
}

$('pairform').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('pairmsg'); msg.className = 'muted'; msg.textContent = 'Parar …';
  const name = $('dev').value.trim() || (/iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : 'Mobil');
  try {
    const r = await api('/api/pair', { method: 'POST', body: JSON.stringify({ code: $('code').value, device: name }) });
    if (!r.ok) { msg.className = 'err'; msg.textContent = r.j.error || 'Det gick inte'; return; }
    token = r.j.token; store.set(token); myId = r.j.id; try { localStorage.setItem('xhu-server-id', myId); } catch {}
    $('code').value = ''; msg.textContent = ''; refresh();
  } catch { msg.className = 'err'; msg.textContent = 'Når inte servern'; }
});

let openForm = null;
let places = [];
async function loadApps() {
  if (!token) return;
  const r = await api('/api/apps'); if (!r.ok) return;
  places = r.j.places || [];
  const box = $('apps');
  if (openForm && box.querySelector('.form')) return;   // skriv inte över ett formulär du fyller i
  box.replaceChildren();
  for (const a of r.j.apps) {
    const w = el('div', 'app');
    const h = el('h3', null, a.name); h.append(el('span', 'st ' + a.state, a.state)); w.append(h, el('p', null, a.desc));
    if (a.installed && a.data_app) w.append(el('div', 'place', '💾 ' + (a.place ? a.place_name + (a.place_gb ? ` · ${a.place_gb} GB-diskfil` : '') : 'Inbyggda disken')));
    if (a.job) w.append(el('div', 'job', a.job));
    else if (a.status) w.append(el('div', 'job', a.status));
    if (a.progress) {   // CS2 laddas ner
      const pb = el('div', 'bar big'); const i = el('i', 'work'); i.style.width = Math.max(2, a.progress.pct) + '%'; pb.append(i); w.append(pb);
    }
    const b = el('div', 'btns');
    const btn = (t, cls, fn) => { const x = el('button', cls, t); x.addEventListener('click', fn); b.append(x); return x; };
    if (!a.installed) btn('Installera', 'lime', () => showForm(w, a, 'install'));
    else {
      if (a.state === 'på' && a.open && a.open.startsWith('http')) { const l = el('a', 'lime', 'Öppna'); l.href = a.open; l.target = '_blank'; l.rel = 'noopener'; b.append(l); }
      if (a.state === 'på' && a.panel) { const l = el('a', 'lime', 'CS2-panel'); l.href = a.panel; l.target = '_blank'; l.rel = 'noopener'; b.append(l); }
      if (a.state === 'på' && a.open && a.open.startsWith('steam:')) b.append(el('span', 'muted', 'Anslut i CS2: connect ' + a.open.replace('steam://connect/', '')));
      for (const c of a.commands || []) btn(c.label, '', () => act(a.id, 'cmd', { cmd: c.id }));
      if (a.settings.length || a.data_app) btn('Inställningar', '', () => showForm(w, a, 'settings'));
      if (['på', 'fel', 'startar'].includes(a.state)) btn('Logg', '', () => showLog(w, a));
      if (a.state === 'pausad') btn('Slå på', 'lime', () => act(a.id, 'on'));
      else if (!a.job) btn('Stäng av', '', () => act(a.id, 'off'));
      btn('Ta bort', '', async () => {
        if (!confirm(`Ta bort ${a.name}? Inställningarna försvinner.`)) return;
        const del = confirm('Ta bort appens data också (t.ex. nedladdade filer och konton)? Avbryt = behåll datan.');
        act(a.id, 'remove', { delete_data: del });
      });
    }
    if (!a.job) w.append(b);
    box.append(w);
  }
}
function showForm(w, a, action) {
  openForm = a.id;
  const f = el('div', 'form');
  if (a.note && action === 'install') f.append(el('small', null, a.note));
  if (a.min_free_gb > 5 && action === 'install') f.append(el('small', null, `Behöver minst ${a.min_free_gb} GB ledigt.`));
  const inputs = {};
  for (const s of a.settings) {
    f.append(el('label', null, s.label));
    let inp;
    if (s.choices) { inp = el('select'); for (const [k, v] of Object.entries(s.choices)) { const o = el('option', null, v); o.value = k; if (k === s.value) o.selected = true; inp.append(o); } }
    else { inp = el('input'); inp.value = s.value || ''; if (s.secret) inp.type = 'password'; }
    inputs[s.key] = inp; f.append(inp);
    if (s.help) f.append(el('small', null, s.help));
  }
  let psel = null, pgb = null;
  if (a.data_app && places.length) {   // var appen ska ligga
    f.append(el('label', null, 'Var ska den installeras?'));
    psel = el('select');
    for (const p of places) {
      const o = el('option', null, p.name + (p.ok ? '' : ` – går inte (${p.why})`)); o.value = p.id; o.disabled = !p.ok;
      if (p.id === (a.place || '')) o.selected = true; psel.append(o);
    }
    f.append(psel);
    const gbl = el('label', null, 'Storlek på appens diskfil (GB)'); pgb = el('input'); pgb.type = 'number'; pgb.min = String(Math.max(20, (a.min_free_gb || 0) + 20));
    pgb.value = String(a.place_gb || Math.max(20, Math.round(((a.min_free_gb || 0) * 1.5) / 10) * 10 || 20));
    const hint = el('small');
    const upd = () => {
      const ext = psel.value !== '';
      gbl.hidden = pgb.hidden = !ext || (action === 'settings' && psel.value === (a.place || ''));
      const moving = action === 'settings' && psel.value !== (a.place || '');
      hint.textContent = moving ? 'Appen stängs av, all data flyttas och appen startar igen. Det kan ta en stund för stora appar.'
        : ext ? 'Appen får en egen diskfil (xhu-appar) på USB-disken. Inget annat på disken rörs. Appen startar när disken sitter i.' : '';
    };
    psel.addEventListener('change', upd); f.append(gbl, pgb, hint); upd();
  }
  const b = el('div', 'btns');
  const ok = el('button', 'lime', action === 'install' ? 'Installera' : 'Spara'); const no = el('button', null, 'Avbryt');
  ok.addEventListener('click', () => {
    const v = {}; for (const [k, i] of Object.entries(inputs)) v[k] = i.value; openForm = null;
    const extra = { settings: v }; if (psel) extra.place = { id: psel.value, gb: Number(pgb.value) || 0 };
    act(a.id, action, extra);
  });
  no.addEventListener('click', () => { openForm = null; loadApps(); });
  b.append(ok, no); f.append(b);
  w.querySelector('.btns') && w.querySelector('.btns').remove(); w.append(f);
}
async function showLog(w, a) {
  w.querySelector('.form')?.remove();
  const f = el('div', 'form log'); openForm = a.id;
  const pre = el('pre', 'logtxt', 'Hämtar loggen …'); f.append(el('label', null, 'Logg för ' + a.name), pre);
  const b = el('div', 'btns');
  const cp = el('button', null, 'Kopiera'); cp.addEventListener('click', () => navigator.clipboard?.writeText(pre.textContent).then(() => { cp.textContent = 'Kopierad'; }));
  const up = el('button', null, 'Uppdatera'); const close = el('button', 'lime', 'Stäng');
  const load = async () => { const r = await api('/api/apps', { method: 'POST', body: JSON.stringify({ id: a.id, action: 'logs' }) }); pre.textContent = r.ok ? r.j.log : (r.j.error || 'Kunde inte hämta loggen'); pre.scrollTop = pre.scrollHeight; };
  up.addEventListener('click', load); close.addEventListener('click', () => { openForm = null; f.remove(); loadApps(); });
  b.append(cp, up, close); f.append(b); w.append(f); load();
}
async function act(id, action, extra = {}) {
  const r = await api('/api/apps', { method: 'POST', body: JSON.stringify({ id, action, ...extra }) });
  if (!r.ok) alert(r.j.error || 'Det gick inte');
  setTimeout(loadApps, 400);
}

function ctrlMsg(t, err) { const m = $('ctrlmsg'); m.className = err ? 'err' : 'muted'; m.textContent = t; }
async function admin(action, extra = {}) {
  const r = await api('/api/admin', { method: 'POST', body: JSON.stringify({ action, ...extra }) });
  if (!r.ok) ctrlMsg(r.j.error || 'Det gick inte', true);
  return r;
}
$('rename').addEventListener('click', async () => {
  const n = $('newname').value.trim(); if (!n) return;
  const r = await admin('rename', { name: n }); if (r.ok) { $('newname').value = ''; ctrlMsg('Servern heter nu ' + r.j.name); refresh(); }
});
function fmtEta(sec) {
  if (sec == null) return '';
  if (sec < 60) return 'under en minut kvar';
  const m = Math.round(sec / 60); return m < 60 ? `cirka ${m} min kvar` : `cirka ${Math.floor(m / 60)} h ${m % 60} min kvar`;
}
const updWatch = { on: false, ver: '', down: 0 };
function showProg(p) {
  const box = $('updp');
  if (!p || (!p.active && !p.error && !updWatch.on)) { box.hidden = true; return; }
  box.hidden = false;
  $('updph').textContent = p.error ? 'Uppdateringen misslyckades' : p.phase || 'Förbereder';
  $('updpct').textContent = p.error ? '' : (p.pct || 0) + ' %';
  const b = $('updbar'); b.style.width = (p.error ? 100 : p.pct || 2) + '%';
  b.className = p.error ? 'hot' : p.active ? 'work' : '';
  $('updd').textContent = p.error || [p.detail, fmtEta(p.eta)].filter(Boolean).join(' · ');
}
async function checkUpdate(force) {
  let r;
  try { r = await api('/api/update' + (force ? '?refresh=1' : '')); } catch { r = { ok: false }; }
  if (!r.ok) {
    if (updWatch.on) {   // servern startar om
      updWatch.down++;
      showProg({ active: true, phase: 'Startar om', pct: 100, detail: updWatch.down > 60 ? 'Det dröjer – titta på serverns skärm.' : 'Servern kommer tillbaka om en stund …' });
      setTimeout(() => checkUpdate(false), 3000);
    }
    return;
  }
  const u = r.j; const b = $('updbtn'); const p = u.progress || {};
  if (updWatch.on && updWatch.down && !p.active) {   // tillbaka efter omstart
    updWatch.on = false; updWatch.down = 0;
    showProg({ active: false, phase: 'Klart!', pct: 100, detail: 'Servern kör nu version ' + (u.version || 'senaste') + '.' });
    ctrlMsg('Servern är uppdaterad.'); setTimeout(() => { $('updp').hidden = true; }, 15000);
  } else showProg(p);
  if (p.active) updWatch.on = true;
  $('updv').textContent = (u.version ? 'Version ' + u.version + (u.date ? ' · ' + u.date : '') + ' · ' : '') + (p.active ? 'Stäng inte av servern' : u.running ? 'Kontrollerar …' : u.text);
  b.disabled = !!p.active;
  if (p.active) { $('updt').textContent = 'Uppdaterar …'; b.textContent = 'Uppdaterar'; b.className = ''; b.dataset.mode = 'busy'; }
  else if (u.available) { $('updt').textContent = 'Uppdatering finns'; b.textContent = 'Uppdatera'; b.className = 'lime'; b.dataset.mode = 'apply'; }
  else { $('updt').textContent = 'Uppdateringar'; b.textContent = 'Sök'; b.className = ''; b.dataset.mode = 'check'; }
  if (p.active || updWatch.on) setTimeout(() => checkUpdate(false), 2000);
  else if (u.running) setTimeout(() => checkUpdate(false), 4000);
}
$('updbtn').addEventListener('click', async () => {
  if ($('updbtn').dataset.mode === 'apply') {
    if (!confirm('Uppdatera servern nu? Den startar om av sig själv när den är klar.')) return;
    const r = await admin('update'); if (r.ok) { updWatch.on = true; showProg({ active: true, phase: 'Förbereder', pct: 0 }); setTimeout(() => checkUpdate(false), 1000); }
  } else { $('updv').textContent = 'Kontrollerar …'; await checkUpdate(true); }
});
$('reboot').addEventListener('click', async () => { if (confirm('Starta om servern?')) { const r = await admin('reboot'); if (r.ok) ctrlMsg('Startar om … tillbaka om en minut.'); } });
$('poweroff').addEventListener('click', async () => { if (confirm('Stänga av servern? Du måste trycka på strömknappen för att starta den igen.')) { const r = await admin('poweroff'); if (r.ok) ctrlMsg('Stängs av.'); } });

$('logout').addEventListener('click', async () => {
  try { await api('/api/unpair', { method: 'POST', body: JSON.stringify({ id: myId }) }); } catch {}
  token = null; store.set(null); show(false);
});

api('/api/info').then((r) => { $('ver').textContent = r.j.version || ''; }).catch(() => {});
refresh(); setInterval(refresh, 5000); setTimeout(() => token && checkUpdate(false), 800);
setInterval(() => { if (token && !updWatch.on) checkUpdate(false); }, 6000);   // visar även uppdateringar som startats från en annan enhet
setTimeout(loadApps, 600); setInterval(loadApps, 4000);

// ---------- USB-diskar ----------
let usbForm = null;
function hs(n) { if (n == null) return ''; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; n = +n; while (n >= 1000 && i < 4) { n /= 1000; i++; } return (n >= 100 || !i ? n.toFixed(0) : n.toFixed(1)).replace('.', ',') + ' ' + u[i]; }
async function loadUsb() {
  if (!token) return;
  const r = await api('/api/usb'); if (!r.ok) return;
  const box = $('usb');
  if (usbForm && box.querySelector('.form')) return;
  box.replaceChildren();
  const vols = r.j.disks.flatMap((d) => d.vols.map((v) => ({ ...v, disk: d })));
  if (!vols.length) { box.append(el('p', 'muted', 'Inga USB-diskar. Sätt i en disk i servern så dyker den upp här och monteras själv.')); return; }
  for (const v of vols) {
    const w = el('div', 'app');
    const h = el('h3', null, v.name); h.append(el('span', 'st ' + (v.mounted ? 'på' : 'av'), v.mounted ? 'monterad' : 'inte monterad')); w.append(h);
    const info = [v.disk.model, hs(v.size), v.fstype + (v.ro ? ' · skrivskyddad' : '')];
    if (v.mounted && v.free != null) info.push(hs(v.free) + ' ledigt');
    w.append(el('p', null, info.filter(Boolean).join(' · ')));
    if (v.mounted) w.append(el('p', null, 'Finns i ' + v.path + ' – i Dolphin på speldatorn och i mediaservrarna.'));
    if (v.job) w.append(el('div', 'job', v.job)); else if (v.msg) w.append(el('div', 'job', v.msg));
    const b = el('div', 'btns');
    const btn = (t, cls, fn) => { const x = el('button', cls, t); x.addEventListener('click', fn); b.append(x); return x; };
    if (!v.supported) b.append(el('span', 'muted', v.fstype === 'crypto_LUKS' ? 'Krypterad disk – stöds inte än.' : 'Filsystemet stöds inte.'));
    else {
      if (v.mounted) { btn('Mata ut', 'lime', () => usbAct(v.id, 'eject')); btn('Avmontera', '', () => usbAct(v.id, 'unmount')); }
      else btn('Montera', 'lime', () => usbAct(v.id, 'mount'));
      btn('Inställningar', '', () => usbSettings(w, v));
    }
    if (!v.job) w.append(b);
    box.append(w);
  }
}
function usbSettings(w, v) {
  usbForm = v.id;
  const f = el('div', 'form');
  f.append(el('label', null, 'Namn (mappen i Filer/USB)')); const n = el('input'); n.value = v.name; n.maxLength = 40; f.append(n);
  const mk = (txt, on) => { const l = el('label', 'check'); const c = el('input'); c.type = 'checkbox'; c.checked = on; l.append(c, document.createTextNode(' ' + txt)); f.append(l); return c; };
  const auto = mk('Montera automatiskt när den sätts i', v.auto);
  const ro = mk('Skrivskyddad (bara läsa, inget kan ändras)', v.ro);
  const b = el('div', 'btns'); const ok = el('button', 'lime', 'Spara'); const no = el('button', null, 'Avbryt');
  ok.addEventListener('click', () => { usbForm = null; usbAct(v.id, 'settings', { name: n.value, auto: auto.checked, ro: ro.checked }); });
  no.addEventListener('click', () => { usbForm = null; loadUsb(); });
  b.append(ok, no); f.append(b);
  w.querySelector('.btns') && w.querySelector('.btns').remove(); w.append(f);
}
async function usbAct(id, action, extra = {}) {
  const r = await api('/api/usb', { method: 'POST', body: JSON.stringify({ id, action, ...extra }) });
  if (!r.ok) alert(r.j.error || 'Det gick inte');
  setTimeout(loadUsb, 600); setTimeout(loadUsb, 2500);
}
loadUsb(); setInterval(loadUsb, 4000);

// ---------- delat lager ----------
let poolEdit = false;
function poolCheck(txt, on) { const l = el('label', 'check'); const c = el('input'); c.type = 'checkbox'; c.checked = on; l.append(c, document.createTextNode(' ' + txt)); return [l, c]; }
async function loadPool() {
  if (!token || poolEdit) return;
  const r = await api('/api/usb'); if (!r.ok || !r.j.pool) return;
  renderPool(r.j.pool);
}
function renderPool(p) {
  const box = $('pool'); box.replaceChildren();
  const cand = p.candidates || [];
  if (!p.enabled) {
    box.append(el('p', 'muted', 'Slå ihop dina USB-diskar till en enda mapp, ' + p.path + '. Ingenting formateras eller flyttas – filerna ligger kvar på sina diskar och varje disk går att läsa som förut.'));
    if (cand.length < 2) { box.append(el('p', 'muted', 'Sätt i minst två USB-diskar för att kunna slå ihop dem.')); return; }
    const b = el('div', 'btns'); const go = el('button', 'lime', 'Välj diskar …'); go.addEventListener('click', () => poolForm(p)); b.append(go); box.append(b);
    return;
  }
  const w = el('div', 'app');
  const h = el('h3', null, p.name); h.append(el('span', 'st ' + (p.mounted ? 'på' : 'av'), p.mounted ? 'på' : 'väntar på diskarna')); w.append(h);
  w.append(el('p', null, `${p.path} · ${hs(p.free)} ledigt av ${hs(p.size)} · ${p.ro ? 'skrivskyddat – inget kan ändras' : 'skrivbart'}`));
  for (const m of p.members) w.append(el('p', null, `${m.mounted ? '●' : '○'} ${m.name} · ${m.fstype} · ${hs(m.used)} använt av ${hs(m.size)}${m.ro && !p.ro ? ' · skrivskyddad' : ''}`));
  if (p.missing.length) w.append(el('div', 'job', '⚠ Saknas: ' + p.missing.join(', ') + ' – sätt i den igen. Filerna på den syns inte så länge.'));
  const pr = p.parity;
  let ptxt = 'Skydd: av';
  if (pr.enabled) ptxt = `Skydd: ${pr.disk_name || 'skyddsdisk'} · ` + (pr.last ? (pr.last_ok ? 'senast uppdaterat ' + new Date(pr.last * 1000).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }) : 'misslyckades: ' + pr.last_msg) : 'räknas fram första gången');
  w.append(el('p', null, '🛡 ' + ptxt));
  if (p.job) w.append(el('div', 'job', p.job)); else if (p.msg) w.append(el('div', 'job', p.msg));
  const b = el('div', 'btns');
  const btn = (t, cls, fn) => { const x = el('button', cls, t); x.addEventListener('click', fn); b.append(x); };
  if (!p.job) {
    btn('Ändra', 'lime', () => poolForm(p));
    if (pr.enabled) {
      btn('Skydda nu', '', () => poolAct({ action: 'sync' }));
      btn('Återskapa raderade filer', '', () => { if (confirm('Filer som har raderats eller försvunnit sedan skyddet uppdaterades senast återskapas. Inget annat ändras. Fortsätta?')) poolAct({ action: 'fix' }); });
    }
    btn('Stäng av lagret', '', () => { if (confirm('Lagret stängs av. Diskarna och alla filer finns kvar, var för sig i Filer/USB.')) poolAct({ action: 'save', enabled: false }); });
  }
  w.append(b); box.append(w);
}
function poolForm(p) {
  poolEdit = true;
  const box = $('pool'); box.replaceChildren();
  const f = el('div', 'form');
  f.append(el('label', null, 'Namn på mappen')); const n = el('input'); n.value = p.name || 'Lager'; n.maxLength = 40; f.append(n);
  f.append(el('label', null, 'Diskar som slås ihop'));
  const picks = [];
  for (const c of p.candidates) {
    const [l, cb] = poolCheck(`${c.name} · ${c.fstype} · ${hs(c.used)} använt av ${hs(c.size)}${c.mounted ? '' : ' (inte monterad)'}`, c.member || (!p.enabled && c.mounted));
    f.append(l); picks.push([c, cb]);
  }
  const [rol, ro] = poolCheck('Skrivskyddat – inget i lagret kan ändras eller raderas (rekommenderas först)', p.enabled ? p.ro : true); f.append(rol);
  f.append(el('label', null, 'Skydd mot trasig disk (valfritt)'));
  const [pel, pe] = poolCheck('Räkna fram reservdata varje natt 03:30', p.parity.enabled); f.append(pel);
  const sel = el('select');
  sel.append(new Option('Välj skyddsdisk …', ''));
  for (const c of p.candidates) sel.append(new Option(`${c.name} – ${hs(c.free)} ledigt`, c.id, false, c.id === p.parity.disk));
  f.append(sel);
  f.append(el('small', null, 'Skyddsdisken behöver ledigt utrymme minst lika stort som det som ligger på den fullaste disken. Den ingår inte i lagret, men det som redan finns på den ligger kvar. Inget skrivs på de andra diskarna.'));
  const err = el('div', 'job'); f.append(err);
  const sync = () => { sel.disabled = !pe.checked; for (const [c, cb] of picks) cb.disabled = pe.checked && sel.value === c.id; };
  pe.addEventListener('change', sync); sel.addEventListener('change', sync); sync();
  const b = el('div', 'btns'); const ok = el('button', 'lime', p.enabled ? 'Spara' : 'Slå ihop'); const no = el('button', null, 'Avbryt');
  ok.addEventListener('click', async () => {
    const members = picks.filter(([c, cb]) => cb.checked && !(pe.checked && sel.value === c.id)).map(([c]) => c.id);
    const r = await api('/api/pool', { method: 'POST', body: JSON.stringify({ action: 'save', enabled: true, name: n.value, members, ro: ro.checked, parity: { enabled: pe.checked, disk: sel.value } }) });
    if (!r.ok) { err.textContent = r.j.error || 'Det gick inte'; return; }
    poolEdit = false; loadPool();
  });
  no.addEventListener('click', () => { poolEdit = false; loadPool(); });
  b.append(ok, no); f.append(b); box.append(f);
}
async function poolAct(body) {
  const r = await api('/api/pool', { method: 'POST', body: JSON.stringify(body) });
  if (!r.ok) alert(r.j.error || 'Det gick inte');
  setTimeout(loadPool, 700); setTimeout(loadPool, 3000);
}
loadPool(); setInterval(loadPool, 5000);

// ---------- fjärråtkomst (Tailscale) ----------
let remoteBusy = false;
function renderRemote(r) {
  const box = $('remote'); if (!box || remoteBusy) return;
  box.replaceChildren();
  if (!r || !r.installed) { box.append(el('p', 'muted', 'Uppdatera servern för att få fjärråtkomst.')); return; }
  const btns = el('div', 'ctrl'); const b = (t, cls, fn) => { const x = el('button', cls, t); x.addEventListener('click', fn); btns.append(x); };
  const go = async (action, msg) => { remoteBusy = true; $('remote').querySelector('.ctrl')?.remove(); box.append(el('p', 'muted', msg));
    const q = await api('/api/admin', { method: 'POST', body: JSON.stringify({ action }) }); remoteBusy = false;
    if (!q.ok) alert(q.j.error || 'Det gick inte'); setTimeout(refresh, 1500); };
  if (r.state === 'på') {
    const here = location.hostname === r.ip || location.hostname === r.dns;
    box.append(el('p', null, '🌍 På – servern nås även utanför hemmet.'));
    const url = `http://${r.ip}:8484`;
    const a = el('a', null, url); a.href = url; const p = el('p'); p.append('Adress via Tailscale: ', a); box.append(p);
    if (r.dns) box.append(el('p', 'muted', `Namn: http://${r.dns}:8484`));
    box.append(el('p', 'muted', here ? 'Du är ansluten via Tailscale just nu.' :
      'Så här i mobilen: installera appen Tailscale, logga in med samma konto och öppna adressen ovan. Para ihop med koden under Parade enheter och lägg sidan på hemskärmen – då fungerar den både hemma och borta. Speldatorn byter själv till den här adressen när den är borta.'));
    b('Stäng av', '', () => go('remote_off', 'Stänger av …'));
    b('Logga ut från Tailscale', 'danger', () => { if (confirm('Logga ut servern från Tailscale? Du får logga in igen för att slå på fjärråtkomst.')) go('remote_logout', 'Loggar ut …'); });
  } else if (r.state === 'logga in' && r.auth_url) {
    box.append(el('p', null, 'Ett steg kvar: logga in servern på ditt Tailscale-konto.'));
    const a = el('a', 'btn lime', 'Logga in på Tailscale'); a.href = r.auth_url; a.target = '_blank'; a.rel = 'noopener'; box.append(a);
    box.append(el('p', 'muted', 'Har du inget konto skapar du ett gratis, till exempel med ditt Apple- eller Google-konto. Sidan uppdateras av sig själv när det är klart.'));
  } else if (r.state === 'startar' || r.state === 'logga in') {
    box.append(el('p', 'muted', 'Startar Tailscale … länken för att logga in kommer om några sekunder.'));
  } else {
    box.append(el('p', 'muted', 'Av. Slå på för att nå servern från mobilen och speldatorn även utanför hemmet – krypterat via Tailscale, utan att öppna något i routern.'));
    if (r.error) box.append(el('p', 'err', r.error));
    b('Slå på fjärråtkomst', 'lime', () => go('remote_on', 'Startar Tailscale …'));
  }
  box.append(btns);
}
$('newdev')?.addEventListener('click', async () => {
  const r = await api('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'paircode' }) });
  if (!r.ok) { $('newcode').textContent = r.j.error || 'Det gick inte'; return; }
  const c = r.j.code; $('newcode').textContent = `Kod: ${c.slice(0, 3)} ${c.slice(3)} – gäller i ${Math.max(1, Math.round(r.j.left / 60))} min. Skriv den på den nya enheten.`;
});

// ---------- SSH och SFTP ----------
let sshBusy = false, sshKeyOpen = false;
async function loadSsh() {
  if (!token || sshBusy || sshKeyOpen) return;
  const r = await api('/api/ssh'); if (!r.ok) return; renderSsh(r.j);
}
function renderSsh(j) {
  const box = $('ssh'); if (!box) return; box.replaceChildren();
  const host = location.hostname;
  const sw = (label, on, key, hint) => {
    const row = el('div', 'item'); const left = el('div'); left.append(el('b', null, label), el('div', 'muted', hint));
    const t = el('button', on ? 'lime' : '', on ? 'På' : 'Av');
    t.addEventListener('click', async () => { sshBusy = true; t.disabled = true;
      const q = await api('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'ssh_set', [key]: !on }) }); sshBusy = false;
      if (!q.ok) alert(q.j.error || 'Det gick inte'); else renderSsh(q.j); });
    row.append(left, t); box.append(row);
  };
  sw('Filer (SFTP)', j.sftp, 'sftp', `sftp://${j.files_user}@${host}/Filer – parade datorer kommer åt filerna`);
  sw('Terminal (SSH)', j.shell, 'shell', j.shell ? `ssh ${j.user}@${host} – bara enheter som fått lov nedan` : 'Av – ingen kan logga in i terminalen');
  box.append(el('div', 'lbl sub', 'ANSLUTNA NU'));
  if (!j.sessions.length) box.append(el('p', 'muted', 'Ingen är ansluten med SSH just nu.'));
  for (const x of j.sessions) {
    const row = el('div', 'item'); const left = el('div');
    left.append(el('b', null, `${x.device} · ${x.kind}`), el('div', 'muted', x.ip + (x.since ? ' · sedan ' + new Date(x.since * 1000).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }) : '') + (x.last_cmd ? ' · $ ' + x.last_cmd : '')));
    const k = el('button', 'danger', 'Koppla från');
    k.addEventListener('click', async () => { if (!confirm(`Koppla från ${x.device}?`)) return;
      const q = await api('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'ssh_kick', id: x.id }) }); renderSsh(q.j || j); });
    row.append(left, k); box.append(row);
  }
  box.append(el('div', 'lbl sub', 'FÅR ANVÄNDA TERMINALEN'));
  for (const d of j.devices) {
    const row = el('div', 'item'); const left = el('div');
    left.append(el('b', null, d.name), el('div', 'muted', d.has_key ? 'har en SSH-nyckel' : 'ingen SSH-nyckel än'));
    const t = el('button', d.shell ? 'lime' : '', d.shell ? 'Ja' : 'Nej'); t.disabled = !d.has_key;
    t.addEventListener('click', async () => { const q = await api('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'ssh_device', device: d.id, shell: !d.shell }) });
      if (!q.ok) alert(q.j.error || 'Det gick inte'); else renderSsh(q.j); });
    row.append(left, t); box.append(row);
  }
  const add = el('button', null, 'Lägg till SSH-nyckel för den här enheten');
  add.addEventListener('click', () => {
    sshKeyOpen = true; add.remove();
    const f = el('div', 'form'); const ta = el('textarea'); ta.rows = 3; ta.placeholder = 'ssh-ed25519 AAAA… (den publika nyckeln från t.ex. Termius)';
    const ok = el('button', 'lime', 'Spara nyckeln'); const no = el('button', null, 'Avbryt'); const b = el('div', 'btns'); b.append(ok, no);
    f.append(el('label', null, 'Publik SSH-nyckel'), ta, el('small', null, 'Bara den publika nyckeln (börjar med ssh-ed25519, ecdsa-sha2 eller ssh-rsa). Den privata delen stannar i appen på telefonen.'), b);
    no.addEventListener('click', () => { sshKeyOpen = false; loadSsh(); });
    ok.addEventListener('click', async () => { const q = await api('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'ssh_key', key: ta.value }) });
      if (!q.ok) { alert(q.j.error || 'Det gick inte'); return; } sshKeyOpen = false; renderSsh(q.j); });
    box.append(f); ta.focus();
  });
  box.append(add);
  if ((j.recent || []).length) {
    box.append(el('div', 'lbl sub', 'SENASTE I TERMINALEN'));
    for (const e of j.recent) {
      const row = el('div', 'item'); const left = el('div');
      left.append(el('b', null, e.title), el('div', e.kind === 'ssh-cmd' ? 'mono' : 'muted', e.body || ''));
      row.append(left, el('span', 'muted', new Date(e.time * 1000).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }))); box.append(row);
    }
  }
  box.append(el('p', 'muted', 'I terminalen: skriv xhu för status, xhu appar, xhu usb och mer. Allt som skrivs där syns på serverns skärm och här.'));
}
setInterval(loadSsh, 8000); setTimeout(loadSsh, 1200);
