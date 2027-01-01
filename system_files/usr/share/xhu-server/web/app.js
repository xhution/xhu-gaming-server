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

async function openVia(to) {
  const r = await api('/api/media/open', { method: 'POST', body: JSON.stringify({ to }) });
  if (!r.ok) { alert(r.j.error || 'Det gick inte att öppna'); return; }
  location.href = r.j.url;
}
$('q-media')?.addEventListener('click', () => openVia('m'));
$('q-cs2')?.addEventListener('click', () => openVia('cs2'));
let pendingOpen = (() => { const o = new URLSearchParams(location.search).get('open') || ''; return o === 'm' || o === 'cs2' ? o : o.startsWith('pc/') ? 'pc:' + o.slice(3) : null; })();

function show(paired) { $('pair').hidden = paired; $('dash').hidden = !paired; }

async function refresh() {
  if (!token) { show(false); return; }
  let r;
  try { r = await api('/api/status'); } catch { $('dot').classList.remove('on'); return; }
  if (r.status === 401) { token = null; store.set(null); show(false); return; }
  if (!r.ok) return;
  const s = r.j; show(true); $('dot').classList.add('on');
  wizAuto(s);
  const pcs = $('q-pcs');
  if (pcs) { pcs.replaceChildren(); for (const p of s.pcs || []) { const b = el('button', 'qbtn'); b.append('🖥', el('span', null, p.name + ' (xhu Mobil)')); b.onclick = () => openVia('pc:' + p.id); pcs.append(b); } }
  if (pendingOpen) { const o = pendingOpen; pendingOpen = null; history.replaceState(null, '', '/'); openVia(o); return; }
  $('name').textContent = s.name; $('ver').textContent = s.version;
  $('up').textContent = 'Igång ' + since(s.uptime);
  $('addr').textContent = (s.ips || []).map((ip) => `http://${ip}:8484`).join('  ·  ');
  const w = s.wifi || {}, wb = $('wifichip');
  if (wb) {
    wb.hidden = !w.ok;
    wb.textContent = w.connected ? `📶 ${w.connected}${w.signal != null ? ' · ' + w.signal + ' %' : ''}` : w.radio ? '📶 Inget wifi' : '📶 Wifi av';
    wb.classList.toggle('off', !w.connected);
  }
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
  renderTunnel(s.tunnel);
  if ($('scr-gui')) { $('scr-gui').className = s.screen === 'gui' ? 'lime' : ''; $('scr-text').className = s.screen === 'text' ? 'lime' : ''; }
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
  const on = (id) => r.j.apps.some((a) => a.id === id && a.installed && a.state === 'på');
  $('q-media').hidden = !on('xmedia');
  $('q-cs2').hidden = !r.j.apps.some((a) => a.panel && a.state === 'på');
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
      if (a.state === 'på' && a.id === 'xmedia') btn('Öppna', 'lime', () => openVia('m'));
      else if (a.state === 'på' && a.open && a.open.startsWith('http')) {
        // hemma: direkt till appen; utanför hemmet (egen adress): appens egen adress om en sådan är inställd
        const away = !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.|\[|[^.]+$|.*\.local$|.*\.ts\.net$)/.test(location.hostname);
        const url = away ? a.open_public : a.open;
        if (url) { const l = el('a', 'lime', 'Öppna'); l.href = url; l.target = '_blank'; l.rel = 'noopener'; b.append(l); }
        else b.append(el('span', 'muted', 'Öppna hemma – eller sätt en adress utanför hemmet under Inställningar.'));
      }
      if (a.state === 'på' && a.panel) btn('CS2-panel', 'lime', () => openVia('cs2'));
      if (a.panel_hint) w.append(el('div', 'job', '🔒 ' + a.panel_hint));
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
    const hh = v.disk.health;
    if (hh) w.append(el('p', hh.warn && hh.warn.length && hh.ok !== null && !hh.text.startsWith('Frisk') ? 'err' : 'muted', '🩺 ' + hh.text + (hh.temp ? ` · ${hh.temp} °C` : '') + (hh.hours ? ` · ${Math.round(hh.hours / 24)} dygn i drift` : '')));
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
    box.append(el('p', 'muted', 'Sitter du vid en dator: QR-koden syns också på serverns skärm – skanna den med iPhonen.'));
    const img = el('img', 'qr'); box.append(img);
    fetch('/api/remote/qr', { headers: { Authorization: 'Bearer ' + token } }).then((q) => q.ok ? q.blob() : null).then((bl) => { if (bl) img.src = URL.createObjectURL(bl); else img.remove(); });
  } else if (r.state === 'startar' || r.state === 'logga in') {
    box.append(el('p', 'muted', 'Startar Tailscale … länken för att logga in kommer om några sekunder.'));
    if (r.waited > 25) {
      box.append(el('p', null, 'Det dröjer. Gör så här i stället: tryck Ctrl+Alt+F3 vid servern, logga in som xhu och skriv:'));
      box.append(el('p', 'mono', 'sudo tailscale up --qr'));
      box.append(el('p', 'muted', 'En QR-kod visas på serverns skärm – skanna den med kameran i iPhonen och logga in.'));
      if (r.out) box.append(el('p', 'muted', 'Tailscale säger: ' + r.out.trim().split('\n').slice(-2).join(' ')));
      b('Försök igen', '', () => go('remote_on', 'Startar Tailscale …'));
    }
  } else {
    box.append(el('p', 'muted', 'Av. Slå på för att nå servern från mobilen och speldatorn även utanför hemmet – krypterat via Tailscale, utan att öppna något i routern.'));
    if (r.error) box.append(el('p', 'err', r.error));
    b('Slå på fjärråtkomst', 'lime', () => go('remote_on', 'Startar Tailscale …'));
  }
  box.append(btns);
}
// ---------- egen adress (Cloudflare Tunnel) ----------
let tunBusy = false;
function renderTunnel(t) {
  const box = $('tunnel'); if (!box || tunBusy || box.contains(document.activeElement)) return;
  box.replaceChildren();
  if (!t || !t.installed) { box.append(el('p', 'muted', 'Uppdatera servern för att få en egen adress.')); return; }
  const go = async (body, msg) => {
    if (tunBusy) return;                       // ett klick i taget
    tunBusy = true; document.activeElement?.blur();
    for (const b of box.querySelectorAll('button')) b.disabled = true;
    box.querySelector('.tunmsg')?.remove(); box.append(el('p', 'muted tunmsg', msg));
    const q = await api('/api/admin', { method: 'POST', body: JSON.stringify(body) }); tunBusy = false;
    if (!q.ok) { alert(q.j.error || 'Det gick inte'); renderTunnel(t); return; }
    renderTunnel(q.j); setTimeout(refresh, 2500); };
  if (t.on) {
    const url = t.host ? 'https://' + t.host : '';
    const p = el('p', null, t.active ? '🌐 På – ' : '⏳ Startar – ');
    if (url) { const a = el('a', null, url); a.href = url; p.append(a); } else p.append('adressen du valde i Cloudflare');
    box.append(p);
    box.append(el('p', 'muted', 'Fungerar i vilken webbläsare som helst, utan app. Utanför hemmet parar du en ny enhet genom att först trycka på Para ihop en ny enhet i en enhet som redan är parad.'));
    const btns = el('div', 'ctrl'); const x = el('button', '', 'Stäng av'); x.addEventListener('click', () => go({ action: 'tunnel_off' }, 'Stänger av …')); btns.append(x); box.append(btns);
    return;
  }
  box.append(el('p', 'muted', 'Nå servern på din egen adress, till exempel https://server.joachimkantola.se – utan app i mobilen. Gör en gång i Cloudflare: Zero Trust → Networks → Tunnels → Create a tunnel (Cloudflared). Under Public hostname väljer du din adress och skriver Service: HTTP och URL: localhost:' + t.port + '. Kopiera sedan raden med nyckeln (börjar med eyJ) och klistra in den här.'));
  const host = el('input'); host.placeholder = 'server.joachimkantola.se'; host.autocapitalize = 'off';
  const tok = el('input'); tok.type = 'password'; tok.placeholder = 'Tunnelnyckel från Cloudflare'; tok.autocomplete = 'off';
  const btns = el('div', 'ctrl'); const x = el('button', 'lime', 'Slå på');
  x.addEventListener('click', () => go({ action: 'tunnel_set', host: host.value, token: tok.value }, 'Startar tunneln …'));
  btns.append(x); box.append(host, tok, btns);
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
  const open = el('div', 'ctrl');
  const ot = el('a', 'btn lime', 'Öppna terminal'); ot.href = '/terminal';
  const of = el('a', 'btn', 'Öppna filer'); of.href = '/filer';
  open.append(ot, of);
  if (j.shell && j.admin) { const orr = el('a', 'btn', 'Öppna root-terminal'); orr.href = '/terminal?root=1'; open.append(orr); }
  box.append(open);
  sw('Filer (SFTP)', j.sftp, 'sftp', `sftp://${j.files_user}@${host}/Filer – parade datorer kommer åt filerna`);
  sw('Terminal (SSH)', j.shell, 'shell', j.shell ? `ssh ${j.user}@${host} – bara enheter som fått lov nedan` : 'Av – ingen kan logga in i terminalen');
  if (j.shell) sw('Full behörighet', j.admin, 'admin', j.admin
    ? 'På – sudo utan lösenord, och Öppna root-terminal ger rot direkt. Bara hemma och via Tailscale.'
    : 'Av – sudo frågar efter xhu-lösenordet');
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
    left.append(el('b', null, d.name), el('div', 'muted', d.has_key ? 'terminalen här och med SSH' : 'terminalen här i webben (ingen SSH-nyckel)'));
    const t = el('button', d.shell ? 'lime' : '', d.shell ? 'Ja' : 'Nej');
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

// ---------- Windows-delning (SMB) ----------
let smbBusy = false, smbEdit = false;
async function loadSmb() {
  if (!token || smbBusy || smbEdit) return;
  const r = await api('/api/smb'); if (r.ok) renderSmb(r.j);
}
async function smbSave(body) {
  smbBusy = true;
  const q = await api('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'smb_set', ...body }) });
  smbBusy = false; smbEdit = false;
  if (!q.ok) { alert(q.j.error || 'Det gick inte'); loadSmb(); return; }
  renderSmb(q.j); setTimeout(loadSmb, 3000);
}
function renderSmb(j) {
  const box = $('smb'); if (!box) return; box.replaceChildren();
  if (!j.installed) { box.append(el('p', 'muted', 'Uppdatera servern för att få Windows-delning.')); return; }
  const row = el('div', 'item'); const left = el('div');
  left.append(el('b', null, 'Dela med Windows'), el('div', 'muted', j.on ? (j.active ? 'På – syns under Nätverk i Utforskaren' : 'Startar …') : 'Av – bara SFTP'));
  const t = el('button', j.on ? 'lime' : '', j.on ? 'På' : 'Av'); t.disabled = j.busy;
  t.addEventListener('click', () => smbSave({ on: !j.on }));
  row.append(left, t); box.append(row);
  if (j.msg) box.append(el('p', j.busy ? 'muted' : 'err', j.msg));

  // lösenord
  const pw = el('div', 'item'); const pl = el('div');
  pl.append(el('b', null, 'Inloggning'), el('div', 'muted', j.has_pw ? `Användare ${j.user} · lösenord är valt` : `Användare ${j.user} · inget lösenord än`));
  const pb = el('button', j.has_pw ? '' : 'lime', j.has_pw ? 'Byt lösenord' : 'Välj lösenord');
  pb.addEventListener('click', () => {
    smbEdit = true; pb.remove();
    const f = el('div', 'form'); const i1 = el('input'); i1.type = 'password'; i1.autocomplete = 'new-password'; i1.placeholder = 'Nytt SMB-lösenord (minst 8 tecken)';
    const i2 = el('input'); i2.type = 'password'; i2.autocomplete = 'new-password'; i2.placeholder = 'Samma lösenord igen';
    const b = el('div', 'btns'); const ok = el('button', 'lime', 'Spara'); const no = el('button', null, 'Avbryt'); b.append(ok, no);
    ok.addEventListener('click', () => { if (i1.value !== i2.value) { alert('Lösenorden är inte samma.'); return; } smbSave({ password: i1.value }); });
    no.addEventListener('click', () => { smbEdit = false; loadSmb(); });
    f.append(el('small', null, 'Lösenordet används bara när Windows frågar. Det är inte samma som lösenordet för att logga in på servern.'), i1, i2, b);
    pw.after(f); i1.focus();
  });
  pw.append(pl, pb); box.append(pw);

  // vad som delas
  box.append(el('div', 'lbl sub', 'VAD SOM DELAS'));
  const all = el('label', 'pick'); const ra = el('input'); ra.type = 'radio'; ra.name = 'smbmode'; ra.checked = j.mode === 'all';
  all.append(ra, el('span', null, ' Allt – mappen Filer med alla mappar, Delat lager och USB-diskar'));
  const pick = el('label', 'pick'); const rp = el('input'); rp.type = 'radio'; rp.name = 'smbmode'; rp.checked = j.mode === 'pick';
  pick.append(rp, el('span', null, ' Bara de mappar jag väljer'));
  box.append(all, pick);
  const list = el('div', 'picks'); list.hidden = j.mode !== 'pick';
  const boxes = [];
  for (const o of j.options) {
    const l = el('label', 'pick sub'); const c = el('input'); c.type = 'checkbox'; c.value = o.key; c.checked = j.picked.includes(o.key);
    if (!o.present) { c.disabled = true; l.append(c, el('span', 'muted', ' ' + o.name + ' – slå på Delat lager under USB-diskar först')); list.append(l); boxes.push(c); continue; }
    if (o.kind === 'usb') c.disabled = j.picked.includes('usb:*');
    l.append(c, el('span', null, ' ' + o.name)); list.append(l); boxes.push(c);
  }
  const usbAll = boxes.find((c) => c.value === 'usb:*');
  usbAll?.addEventListener('change', () => { for (const c of boxes) if (c.value.startsWith('usb:') && c !== usbAll) c.disabled = usbAll.checked; });
  box.append(list);
  const sb = el('div', 'ctrl'); const save = el('button', 'lime', 'Spara val'); sb.append(save); box.append(sb);
  for (const r_ of [ra, rp]) r_.addEventListener('change', () => { smbEdit = true; list.hidden = !rp.checked; });
  for (const c of boxes) c.addEventListener('change', () => { smbEdit = true; });
  save.addEventListener('click', () => smbSave({ mode: rp.checked ? 'pick' : 'all', picked: boxes.filter((c) => c.checked && (!c.disabled || c.value === 'pool')).map((c) => c.value) }));

  if (j.on && j.shares.length) {
    box.append(el('div', 'lbl sub', 'SÅ HÄR I WINDOWS'));
    const p = el('p'); p.append('Skriv ', el('span', 'mono', j.addr[1]), ' i adressfältet i Utforskaren (eller ', el('span', 'mono', j.addr[0]), '). Logga in som ', el('b', null, j.user), ' med SMB-lösenordet.');
    box.append(p, el('p', 'muted', 'Delas nu: ' + j.shares.join(', ') + '. Högerklicka på en mapp → Anslut nätverksenhet för att få den som t.ex. Z:. Via Tailscale: använd serverns 100.-adress.'));
  } else if (j.on) box.append(el('p', 'muted', 'Inga mappar är valda – välj några ovan.'));
}
setInterval(loadSmb, 8000); setTimeout(loadSmb, 1400);

// ---------- skötsel: notiser, diskarnas hälsa, säkerhetskopia, ström ----------
let careBusy = false;
async function loadCare(force) {
  if (!token || (careBusy && !force)) return;
  const r = await api('/api/care'); if (!r.ok) return; renderCare(r.j);
}
async function careAct(action, extra = {}) {
  const r = await api('/api/admin', { method: 'POST', body: JSON.stringify({ action, ...extra }) });
  if (!r.ok) { alert(r.j.error || 'Det gick inte'); return null; }
  if (r.j.message) alert(r.j.message);
  careBusy = false; loadCare(true); return r.j;
}
function renderCare(j) {
  // notiser
  const nb = $('push'); nb.replaceChildren();
  const p = j.push;
  if (p.ntfy) {
    const topic = p.ntfy.split('/').pop();
    nb.append(el('p', null, '📱 Notiser skickas till appen ntfy.'));
    const a = el('a', 'btn lime', 'Prenumerera i ntfy'); a.href = 'ntfy://' + p.ntfy.replace('https://', ''); nb.append(a);
    nb.append(el('p', 'muted', 'Installera appen ntfy från App Store, tryck på knappen ovan (eller lägg till ämnet ' + topic + ' i appen). Håll ämnet hemligt – den som kan det kan läsa notiserna.'));
  } else {
    nb.append(el('p', 'muted', 'Få besked i iPhonen när CS2 kraschar, en disk mår dåligt, strömmen går, någon loggar in i terminalen eller en uppdatering är klar. Gratis via appen ntfy – inget konto behövs.'));
  }
  const row = el('div', 'ctrl');
  const bt = (t, cls, fn) => { const x = el('button', cls, t); x.addEventListener('click', fn); row.append(x); };
  if (!p.ntfy) bt('Slå på notiser', 'lime', () => careAct('push_set', { new_topic: true }));
  else { bt('Skicka testnotis', '', () => careAct('push_test')); bt('Stäng av', '', () => { if (confirm('Stäng av notiserna till ntfy?')) careAct('push_set', { ntfy: '' }); }); }
  bt(p.discord ? 'Discord: på' : 'Lägg till Discord', '', () => {
    const u = prompt(p.discord ? 'Discord-webhook (tom = ta bort):' : 'Klistra in en Discord-webhook (Serverinställningar → Integrationer → Webhooks):', '');
    if (u !== null) careAct('push_set', { discord: u });
  });
  nb.append(row);
  if (p.ntfy || p.discord) {
    const g = el('div', 'checks');
    for (const [k, label] of Object.entries(p.labels)) {
      const l = el('label', 'check'); const c = el('input'); c.type = 'checkbox'; c.checked = p.groups.includes(k);
      c.addEventListener('change', () => { const gs = [...g.querySelectorAll('input')].filter((x) => x.checked).map((x) => x.dataset.k); careAct('push_set', { groups: gs }); });
      c.dataset.k = k; l.append(c, ' ' + label); g.append(l);
    }
    nb.append(g);
  }
  // diskarnas hälsa
  const hb = $('health'); hb.replaceChildren();
  if (!j.smart.length) hb.append(el('p', 'muted', 'Kollas varje natt kl 04 och när en ny disk sätts i.'));
  for (const d of j.smart) {
    const w = el('div', 'item'); const left = el('div');
    const bad = d.warn && d.warn.length && !d.text.startsWith('Frisk');
    left.append(el('b', null, d.name || d.path), el('div', bad ? 'err' : 'muted', d.text + (d.temp ? ` · ${d.temp} °C` : '') + (d.hours ? ` · ${Math.round(d.hours / 24)} dygn i drift` : '') + (d.wear != null ? ` · slitage ${d.wear} %` : '')));
    w.append(left, el('span', 'muted', d.checked ? new Date(d.checked * 1000).toLocaleDateString('sv-SE') : '')); hb.append(w);
  }
  const hr = el('div', 'ctrl'); const hbtn = el('button', null, 'Kolla nu'); hbtn.addEventListener('click', async () => { hbtn.textContent = 'Kollar …'; await careAct('smart_now'); setTimeout(() => loadCare(true), 15000); });
  hr.append(hbtn); hb.append(hr);
  // säkerhetskopia av servern
  const sb = $('srvb'); sb.replaceChildren();
  const b = j.srvbackup;
  sb.append(el('p', b.enabled ? null : 'muted', b.enabled ? `💾 Varje natt kl 03 till ${b.vol_name}. ` + (b.last ? (b.last_ok ? '✓ ' : '✗ ') + b.last_msg + ' · ' + new Date(b.last * 1000).toLocaleString('sv-SE') : 'Ingen kopia än.')
    : 'Sparar serverns inställningar – parade enheter, apparnas inställningar, CS2-profiler, nycklar och fingeravtryck – krypterat på en USB-disk. Efter en ominstallation är allt tillbaka på fem minuter. Själva speldatan (t.ex. CS2) ingår inte.'));
  const sr = el('div', 'ctrl');
  const sbt = (t, cls, fn) => { const x = el('button', cls, t); x.addEventListener('click', fn); sr.append(x); };
  sbt(b.enabled ? 'Ändra' : 'Slå på', b.enabled ? '' : 'lime', () => {
    careBusy = true;
    const f = el('div', 'form');
    const sel = el('select'); for (const o of j.places) { const op = el('option', null, o.name); op.value = o.id; op.disabled = !o.ok; if (o.id === b.vol) op.selected = true; sel.append(op); }
    const pw = el('input'); pw.type = 'password'; pw.placeholder = b.enabled ? 'Lämna tomt för att behålla lösenordet' : 'Minst 8 tecken';
    f.append(el('label', null, 'Spara på disken'), sel, el('label', null, 'Lösenord för säkerhetskopian'), pw,
      el('small', null, 'Lösenordet behövs för att återställa. Skriv ner det någonstans – utan det går kopian inte att öppna.'));
    const bb = el('div', 'btns'); const ok = el('button', 'lime', 'Spara'); const no = el('button', null, 'Avbryt'); bb.append(ok, no); f.append(bb);
    ok.addEventListener('click', () => careAct('srvb_set', { vol: sel.value, pass: pw.value }));
    no.addEventListener('click', () => { careBusy = false; loadCare(true); });
    sb.append(f);
  });
  if (b.enabled) sbt('Säkerhetskopiera nu', '', () => careAct('srvb_now'));
  if (b.found.length) sbt('Återställ …', '', () => {
    careBusy = true;
    const f = el('div', 'form'); const sel = el('select');
    for (const x of b.found) { const op = el('option', null, `${x.file.replace('xhu-server-', '').replace('.tar.gz.enc', '')} · ${x.vol_name}`); op.value = x.vol + '|' + x.file; sel.append(op); }
    const pw = el('input'); pw.type = 'password'; pw.placeholder = 'Lösenordet för säkerhetskopian';
    f.append(el('label', null, 'Vilken kopia?'), sel, pw, el('small', null, 'Allt i kopian ersätter serverns nuvarande inställningar, och servern startar om. Den här enheten kan behöva paras ihop igen.'));
    const bb = el('div', 'btns'); const ok = el('button', 'danger', 'Återställ'); const no = el('button', null, 'Avbryt'); bb.append(ok, no); f.append(bb);
    ok.addEventListener('click', () => { if (!confirm('Återställa servern från kopian? Den startar om.')) return; const [vol, file] = sel.value.split('|'); careAct('srvb_restore', { vol, file, pass: pw.value }); });
    no.addEventListener('click', () => { careBusy = false; loadCare(true); });
    sb.append(f);
  });
  sb.append(sr);
  // ström och värme
  const pb = $('power'); pb.replaceChildren();
  const pi = j.power;
  if (pi.bat) {
    pb.append(el('p', null, `${pi.ac ? '🔌 Laddare i' : '🔋 På batteri'} · ${pi.pct} % · ${({ Charging: 'laddar', Discharging: 'laddar ur', Full: 'fullt', 'Not charging': 'laddar inte' })[pi.status] || pi.status}`));
    pb.append(el('p', 'muted', 'Går strömmen säger servern till, och vid 8 % stänger den av ordentligt så att inga filer går sönder.'));
    if (pi.limit_supported) {
      const r2 = el('div', 'ctrl'); const n = el('input'); n.type = 'number'; n.min = 50; n.max = 100; n.value = pi.limit || 80;
      const go = el('button', null, 'Sätt laddgräns'); go.addEventListener('click', () => careAct('power_limit', { pct: Number(n.value) }));
      r2.append(n, go); pb.append(el('label', null, 'Ladda bara till (%) – skonar batteriet när servern alltid sitter i laddaren'), r2);
    } else pb.append(el('p', 'muted', 'Laddgräns: den här datorn låter inte Linux styra laddningen. Batteriet är serverns reservström vid strömavbrott – låt det sitta kvar, men håll koll så att det inte sväller.'));
  } else pb.append(el('p', 'muted', 'Inget batteri hittat.'));
  pb.append(el('p', 'muted', 'Värme: du får en notis om processorn håller över 95 °C i mer än en minut.'));
}
setInterval(() => loadCare(false), 20000); setTimeout(() => loadCare(false), 1500);

for (const [id, mode] of [['scr-gui', 'gui'], ['scr-text', 'text']]) {
  $(id)?.addEventListener('click', async () => {
    const r = await api('/api/admin', { method: 'POST', body: JSON.stringify({ action: 'screen_set', mode }) });
    if (!r.ok) { alert(r.j.error || 'Det gick inte'); return; }
    ctrlMsg(mode === 'text' ? 'Servern visar nu textskärmen, även när den startar.' : 'Servern visar nu den grafiska skärmen, även när den startar.');
    refresh();
  });
}

// ---------- trådlöst nätverk ----------
let wifiBusy = false, wifiForm = false;
async function loadWifi(scan) {
  if (wifiBusy || (wifiForm && !scan)) return;
  const r = await api('/api/wifi' + (scan ? '?scan=1' : '')); if (r.ok) renderWifi(r.j, scan);
}
async function wifiAct(body, msg) {
  wifiBusy = true; const box = $('wifi'); if (msg) box.prepend(el('p', 'muted', msg));
  const q = await api('/api/admin', { method: 'POST', body: JSON.stringify(body) });
  wifiBusy = false; wifiForm = false;
  if (!q.ok) { alert(q.j.error || 'Det gick inte'); loadWifi(); return; }
  renderWifi(q.j.wifi);
}
const bars = (s) => s == null ? '' : s > 70 ? '▂▄▆█' : s > 45 ? '▂▄▆' : s > 20 ? '▂▄' : '▂';
function renderWifi(j, scanned) {
  const box = $('wifi'); if (!box) return; box.replaceChildren();
  if (!j.ok) { box.append(el('p', 'muted', j.error || 'Wifi fungerar inte än.')); return; }
  const row = el('div', 'item'); const left = el('div');
  left.append(el('b', null, j.connected ? `Ansluten till ${j.connected}` : j.wired && j.saved && j.saved.length ? 'Vilar som reserv – kabeln används' : 'Inte ansluten'),
    el('div', 'muted', j.connected ? `${bars(j.signal)} ${j.signal != null ? j.signal + ' %' : ''}${j.ip ? ' · ' + j.ip : ''}` : (j.radio ? 'Tryck Sök för att välja nätverk' : 'Wifi är avstängt')));
  const t = el('button', j.radio ? 'lime' : '', j.radio ? 'På' : 'Av');
  t.addEventListener('click', () => wifiAct({ action: 'wifi_radio', on: !j.radio }));
  row.append(left, t); box.append(row);
  if (j.wired) box.append(el('p', 'muted', 'Kabeln används först när den sitter i – wifi tar över när du drar ur den.'));
  if (j.radio) {
    const sb = el('button', scanned ? '' : 'lime', scanned ? 'Sök igen' : 'Sök nätverk');
    sb.addEventListener('click', () => { sb.disabled = true; sb.textContent = 'Söker …'; wifiForm = true; loadWifi(true); });
    box.append(sb);
  }
  for (const n of j.networks || []) {
    const it = el('div', 'item'); const l = el('div');
    l.append(el('b', null, n.ssid), el('div', 'muted', `${bars(n.signal)} ${n.signal} %${n.secure ? ' · 🔒' : ' · öppet'}${n.inuse ? ' · ansluten' : ''}`));
    it.append(l);
    if (!n.inuse) {
      const c = el('button', null, 'Anslut');
      c.addEventListener('click', () => {
        wifiForm = true;
        const known = (j.saved || []).some((s) => s.name === n.ssid);
        if (!n.secure || known) { wifiAct({ action: 'wifi_connect', ssid: n.ssid }, `Ansluter till ${n.ssid} …`); return; }
        const f = el('div', 'form'); const i = el('input'); i.type = 'password'; i.autocomplete = 'off'; i.placeholder = `Lösenord till ${n.ssid}`;
        const b = el('div', 'btns'); const ok = el('button', 'lime', 'Anslut'); const no = el('button', null, 'Avbryt'); b.append(ok, no);
        ok.addEventListener('click', () => wifiAct({ action: 'wifi_connect', ssid: n.ssid, password: i.value }, `Ansluter till ${n.ssid} …`));
        no.addEventListener('click', () => { wifiForm = false; f.remove(); });
        f.append(i, b); it.after(f); i.focus();
      });
      it.append(c);
    }
    box.append(it);
  }
  // fast adress: samma adress på kabel och wifi, så att servern alltid nås på samma ställe hemma
  box.append(el('div', 'lbl', 'SERVERNS ADRESS'));
  const ad = el('div', 'item'); const al = el('div');
  al.append(el('b', null, j.static ? `Fast adress: ${j.static.ip}` : `Automatisk: ${j.addr || '–'}`),
    el('div', 'muted', j.static ? 'Samma adress på kabel och wifi.' : 'Routern väljer adressen och den kan ändras, till exempel när kabeln sätts i.'));
  ad.append(al); box.append(ad);
  const f2 = el('div', 'form'); const ipIn = el('input'); ipIn.inputMode = 'decimal'; ipIn.autocomplete = 'off';
  ipIn.value = (j.static && j.static.ip) || '192.168.0.53'; ipIn.placeholder = '192.168.0.53';
  const b2 = el('div', 'btns'); const use = el('button', 'lime', j.static ? 'Byt fast adress' : 'Använd fast adress'); b2.append(use);
  use.addEventListener('click', () => {
    const ip = ipIn.value.trim();
    if (!confirm(`Servern byter till ${ip}. Anslutningen bryts några sekunder, sedan når du servern på http://${ip}:8484. Fungerar det inte ångras bytet av sig själv inom en minut.`)) return;
    wifiAct({ action: 'ip_static', ip }, `Byter till ${ip} …`).then(() => { setTimeout(() => { if (location.hostname !== ip && /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname)) location.href = `${location.protocol}//${ip}:${location.port}${location.pathname}`; }, 9000); });
  });
  if (j.static) {
    const au = el('button', null, 'Automatisk adress');
    au.addEventListener('click', () => { if (confirm('Låta routern välja adressen igen? Den kan då ändras.')) wifiAct({ action: 'ip_auto' }, 'Byter till automatisk adress …'); });
    b2.append(au);
  }
  ipIn.addEventListener('focus', () => { wifiForm = true; }); ipIn.addEventListener('blur', () => { setTimeout(() => { wifiForm = false; }, 500); });
  f2.append(ipIn, b2); box.append(f2);
  box.append(el('p', 'muted', 'Tips: reservera samma adress i routern också, så att ingen annan enhet kan få den.'));
  const saved = (j.saved || []).filter((s) => !s.active);
  if (saved.length) {
    box.append(el('div', 'lbl', 'SPARADE NÄTVERK'));
    for (const s of saved) {
      const it = el('div', 'item'); it.append(el('b', null, s.name));
      const g = el('button', null, 'Glöm'); g.addEventListener('click', () => { if (confirm(`Glömma ${s.name}?`)) wifiAct({ action: 'wifi_forget', name: s.name }); });
      it.append(g); box.append(it);
    }
  }
}
setInterval(() => loadWifi(false), 20000); setTimeout(() => loadWifi(false), 1200);

// ---------- guidad inställning ----------
// Visar ett kort i taget med förklaring och Nästa/Hoppa över. Korten är samma som vanligt,
// så det man ställer in här är exakt det som syns i appen efteråt.
const WIZ = [
  { intro: true, title: 'Välkommen till din xhu gaming server', html: `<p>Vi går igenom det viktigaste på några minuter. Allt kan hoppas över och ändras senare.</p>
    <ul><li>Namn och internet (kabel eller wifi)</li><li>Nå servern utanför hemmet</li><li>Dela filer med Windows och diskar</li><li>Terminal, notiser och säkerhetskopia</li><li>Appar: Media Server och CS2-server</li></ul>` },
  { name: true, title: 'Vad ska servern heta?', html: '<p>Namnet syns på speldatorn, i Windows och i mobilen.</p>' },
  { card: 'wificard', title: 'Internet hemma', html: '<p><b>Kabel</b> är snabbast och stabilast. Vill du kunna ställa laptopen var som helst kan du ansluta till wifi här – sitter kabeln i används den först ändå.</p>' },
  { ask: 'away', title: 'Vill du nå servern när du inte är hemma?', options: [
      ['ts', 'Ja, med Tailscale (rekommenderas)', 'Säkrast och fungerar för allt: serverappen, Filer, Windows-delning, terminalen och CS2. Gratis app i mobilen och på datorn.'],
      ['cf', 'Ja, med min egen adress (Cloudflare)', 'Serverappen, Media Server och CS2-panelen på t.ex. xhuserver.joachimkantola.se – utan app. Windows-delning och terminal fungerar inte den vägen.'],
      ['both', 'Båda', 'Egen adress för det vanliga, Tailscale när du behöver allt.'],
      ['home', 'Nej, bara hemma', 'Du kan slå på det senare.']] },
  { card: 'remotecard', when: (w) => ['ts', 'both'].includes(w.away), title: 'Tailscale', html: '<p>Tryck <b>Slå på</b> och logga in med ett Apple- eller Google-konto. Installera sedan appen Tailscale i mobilen och logga in med samma konto.</p>' },
  { card: 'tunnelcard', when: (w) => ['cf', 'both'].includes(w.away), title: 'Egen adress', html: '<p>Följ stegen i rutan nedanför. Det görs en gång i Cloudflare, sedan sköter servern resten.</p>' },
  { card: 'smbcard', title: 'Se filerna i Windows', html: '<p>Slå på <b>Dela med Windows</b>, välj ett lösenord och välj om allt eller bara vissa mappar ska delas. Servern syns sedan under <b>Nätverk</b> i Utforskaren.</p>' },
  { card: 'usbcard', title: 'USB-diskar', html: '<p>Sitter det diskar i servern visas de här. Välj vad de ska användas till – inget formateras utan att du säger det.</p>' },
  { card: 'poolcard', title: 'Delat lager', html: '<p>Har du flera diskar kan de synas som en enda stor mapp. Hoppa över om du bara har en disk.</p>' },
  { card: 'sshcard', title: 'Filer och terminal', html: '<p><b>Filer (SFTP)</b> låter speldatorn och mobilen nå filerna. <b>Terminalen</b> behövs bara om du vill skriva kommandon – den kan vara av.</p>' },
  { card: 'pushcard', title: 'Notiser i mobilen', html: '<p>Få en notis när en disk börjar gå sönder, när servern blir varm eller när strömmen går. Enklast är appen <b>ntfy</b>.</p>' },
  { card: 'srvbcard', title: 'Säkerhetskopia av servern', html: '<p>Inställningar, parade enheter och appar sparas varje natt på en USB-disk, så servern kan återställas om något händer.</p>' },
  { card: 'appar', title: 'Appar', html: '<p><b>XHU Media Server</b>: filmer och bilder till TV:n och mobilen. <b>CS2-server</b>: din egen Counter-Strike-server med panel. Tryck <b>Installera</b> på det du vill ha.</p>' },
  { done: true, title: 'Klart!', html: '<p>Servern är inställd. Allt finns kvar som vanliga rutor i appen, och du kan köra den här guiden igen under <b>Styr servern</b>.</p>' },
];
let wiz = null;
function wizSteps() { return WIZ.filter((s) => !s.when || s.when(wiz.ans)); }
function wizShow() {
  const steps = wizSteps(), s = steps[wiz.i];
  document.querySelectorAll('.wizshow').forEach((e) => e.classList.remove('wizshow'));
  const intro = $('wizintro'); intro.replaceChildren(); intro.hidden = false; intro.classList.add('wizshow');
  intro.append(el('div', 'lbl', `STEG ${wiz.i + 1} AV ${steps.length}`), el('h2', null, s.title));
  const body = el('div'); body.innerHTML = s.html || ''; intro.append(body);
  if (s.name) {
    const i = el('input'); i.maxLength = 40; i.placeholder = 'Serverns namn'; i.value = $('name').textContent || ''; i.id = 'wizname'; intro.append(i);
  }
  if (s.ask) {
    for (const [v, t, d] of s.options) {
      const l = el('label', 'wizopt'); const r = el('input'); r.type = 'radio'; r.name = 'wiz-' + s.ask; r.value = v; r.checked = wiz.ans[s.ask] === v;
      r.addEventListener('change', () => { wiz.ans[s.ask] = v; });
      const tx = el('div'); tx.append(el('b', null, t), el('span', 'muted', d)); l.append(r, tx); intro.append(l);
    }
  }
  if (s.card) { const c = $(s.card); if (c) { c.classList.add('wizshow'); c.before(intro); } }
  $('wizstep').textContent = '';
  $('wizprog').style.width = `${Math.round(100 * wiz.i / (steps.length - 1))}%`;
  $('wizback').style.visibility = wiz.i ? 'visible' : 'hidden';
  $('wizskip').hidden = !!(s.done || s.intro);
  $('wiznext').textContent = s.done ? 'Klar' : s.intro ? 'Kör igång' : 'Nästa';
  window.scrollTo({ top: 0 });
}
function wizStart() {
  wiz = { i: 0, ans: { away: 'ts' } };
  document.body.classList.add('wiz'); $('wizbar').hidden = false; wizShow();
}
async function wizEnd() {
  document.body.classList.remove('wiz'); $('wizbar').hidden = true; $('wizintro').hidden = true;
  document.querySelectorAll('.wizshow').forEach((e) => e.classList.remove('wizshow'));
  wiz = null; await admin('setup_done'); refresh();
}
$('wizbtn')?.addEventListener('click', wizStart);
$('wizback')?.addEventListener('click', () => { if (wiz && wiz.i > 0) { wiz.i--; wizShow(); } });
$('wizskip')?.addEventListener('click', () => { if (wiz) { wiz.i++; wizShow(); } });
$('wiznext')?.addEventListener('click', async () => {
  if (!wiz) return;
  const s = wizSteps()[wiz.i];
  if (s.done) return wizEnd();
  if (s.name) {
    const n = ($('wizname').value || '').trim();
    if (n && n !== $('name').textContent) { const r = await admin('rename', { name: n }); if (!r.ok) { alert(r.j.error || 'Ogiltigt namn'); return; } refresh(); }
  }
  wiz.i++; wizShow();
});
let wizAsked = false;
function wizAuto(s) {   // första gången efter parningen: starta guiden av sig själv
  if (wizAsked || wiz || s.setup_done !== false) return;
  wizAsked = true; wizStart();
}
