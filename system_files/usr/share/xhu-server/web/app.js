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
async function checkUpdate(force) {
  const r = await api('/api/update' + (force ? '?refresh=1' : ''));
  if (!r.ok) return;
  const u = r.j; const b = $('updbtn');
  $('updv').textContent = (u.version ? 'Version ' + u.version + (u.date ? ' · ' + u.date : '') + ' · ' : '') + (u.running ? 'Kontrollerar …' : u.text);
  if (u.available) { $('updt').textContent = 'Uppdatering finns'; b.textContent = 'Uppdatera'; b.className = 'lime'; b.dataset.mode = 'apply'; }
  else { $('updt').textContent = 'Uppdateringar'; b.textContent = 'Sök'; b.className = ''; b.dataset.mode = 'check'; }
  if (u.running) setTimeout(() => checkUpdate(false), 4000);
}
$('updbtn').addEventListener('click', async () => {
  if ($('updbtn').dataset.mode === 'apply') {
    if (!confirm('Uppdatera servern nu? Den startar om av sig själv när den är klar.')) return;
    const r = await admin('update'); if (r.ok) ctrlMsg('Uppdaterar … servern startar om när den är klar.');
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
