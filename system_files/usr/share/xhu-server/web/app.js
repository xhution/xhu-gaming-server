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
    const w = el('div', 'item');
    w.append(el('span', null, d.name + (d.id === myId ? ' (den här)' : '')),
      el('span', 'muted', 'senast ' + new Date(d.seen * 1000).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' })));
    dv.append(w);
  }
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

$('logout').addEventListener('click', async () => {
  try { await api('/api/unpair', { method: 'POST', body: JSON.stringify({ id: myId }) }); } catch {}
  token = null; store.set(null); show(false);
});

api('/api/info').then((r) => { $('ver').textContent = r.j.version || ''; }).catch(() => {});
refresh(); setInterval(refresh, 5000);
