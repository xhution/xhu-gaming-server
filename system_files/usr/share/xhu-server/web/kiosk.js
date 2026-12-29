'use strict';
const $ = (id) => document.getElementById(id);
const human = (n) => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return (i < 3 ? n.toFixed(0) : n.toFixed(1)) + ' ' + u[i]; };
const bar = (el, p, hot = 90) => { el.style.width = Math.max(0, Math.min(100, p)) + '%'; el.classList.toggle('hot', p >= hot); };
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const ago = (t) => { const s = Math.max(0, Date.now() / 1000 - t); return s < 60 ? 'nyss' : s < 3600 ? Math.floor(s / 60) + ' min' : s < 86400 ? Math.floor(s / 3600) + ' h' : Math.floor(s / 86400) + ' d'; };

let lastActivity = Date.now(), lastEvent = 0;
function wake() { lastActivity = Date.now(); document.body.classList.remove('sleep'); }
['keydown', 'mousemove', 'mousedown', 'touchstart'].forEach((e) => addEventListener(e, wake));

function clock() {
  const d = new Date();
  $('clock').textContent = d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  $('date').textContent = d.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
  // skärmen dämpas efter 10 minuter utan något nytt – ett besked eller en knapptryckning väcker den
  if (Date.now() - lastActivity > 10 * 60 * 1000) document.body.classList.add('sleep');
}

async function tick() {
  let s;
  try { const r = await fetch('/api/kiosk', { cache: 'no-store' }); s = await r.json(); } catch { return; }
  $('name').textContent = s.name;
  const r_ = s.remote || {};
  const showQ = r_.state === 'logga in' && !!r_.auth_url;
  $('tsq').hidden = !showQ;
  if (showQ) { wake(); if ($('tsimg').dataset.u !== r_.auth_url) { $('tsimg').dataset.u = r_.auth_url; $('tsimg').src = '/api/remote/qr?t=' + Date.now(); } }
  const u = s.update || {};
  const showU = u.active || (u.error && Date.now() / 1000 - (u.started || 0) < 1800);
  $('upd').hidden = !showU;
  if (showU) {
    wake();
    $('upct').textContent = u.error ? '!' : (u.pct || 0) + ' %';
    $('ubar').style.width = (u.error ? 100 : u.pct || 2) + '%'; $('ubar').className = u.error ? 'hot' : '';
    $('uph').textContent = u.error ? 'Uppdateringen misslyckades' : u.phase || 'Förbereder';
    let eta = '';
    if (u.eta != null) eta = u.eta < 60 ? 'under en minut kvar' : `cirka ${Math.round(u.eta / 60)} min kvar`;
    $('udet').textContent = u.error || [u.detail, eta].filter(Boolean).join(' · ');
  }
  $('addr').textContent = s.ips && s.ips.length ? `http://${s.ips[0]}:8484` : 'Inte ansluten – koppla in nätverkskabeln';
  $('host').textContent = `eller http://${s.hostname}.local:8484`;
  $('code').textContent = s.code.slice(0, 3) + ' ' + s.code.slice(3);
  $('codebar').style.width = (100 * s.code_left / 600) + '%';
  $('cpu').textContent = s.cpu == null ? '–' : Math.round(s.cpu) + ' %'; bar($('cpub'), s.cpu || 0);
  $('cpus').textContent = `${s.cores} trådar · belastning ${s.load.toFixed(2)}`;
  if (s.temp != null) { $('temp').textContent = Math.round(s.temp) + ' °C'; bar($('tempb'), s.temp, 85); $('temps').textContent = s.temp >= 85 ? 'Varm – rensa fläktarna' : 'Processorn'; }
  else { $('temp').textContent = '–'; $('temps').textContent = 'Ingen givare'; }
  if (s.mem && s.mem.total) { const p = 100 * s.mem.used / s.mem.total; $('mem').textContent = Math.round(p) + ' %'; bar($('memb'), p); $('mems').textContent = `${human(s.mem.used)} av ${human(s.mem.total)}`; }
  const d = (s.disks || [])[0];
  if (d) { const p = 100 * d.used / d.total; $('disk').textContent = human(d.free); bar($('diskb'), p); $('disks').textContent = `ledigt av ${human(d.total)}`; }
  if (s.gpu) { $('gpucard').hidden = false; $('gpu').textContent = s.gpu.util + ' %'; bar($('gpub'), s.gpu.util); $('gpus').textContent = `${s.gpu.name} · ${s.gpu.temp} °C`; }
  const up = s.uptime; $('up').textContent = up >= 86400 ? `${Math.floor(up / 86400)} d ${Math.floor(up % 86400 / 3600)} h` : up >= 3600 ? `${Math.floor(up / 3600)} h ${Math.floor(up % 3600 / 60)} m` : `${Math.max(1, Math.floor(up / 60))} min`;
  $('bat').textContent = s.battery ? `Batteri ${s.battery.percent} % · ${s.battery.status === 'Charging' ? 'laddar' : s.battery.status === 'Full' ? 'fullt' : s.battery.status === 'Discharging' ? 'går på batteri' : s.battery.status}` : 'Inget batteri';
  const dv = $('devs'); dv.replaceChildren();
  if (!s.devices.length) dv.append(el('div', 'muted', 'Inga parade enheter än.'));
  for (const x of s.devices.slice(0, 6)) {
    const on = Date.now() / 1000 - x.seen < 40;
    const row = el('div', 'item'); const left = el('span'); left.append(el('i', 'dot' + (on ? ' on' : '')), document.createTextNode(x.name));
    row.append(left, el('span', 'when', on ? (x.gaming ? 'spelar' : 'ansluten') : 'senast ' + ago(x.seen))); dv.append(row);
    const sub = [];
    if (x.gaming && x.game) sub.push('🎮 ' + x.game);
    if (x.backup && x.backup.time) sub.push((x.backup.ok ? 'Backup ' : 'Backup misslyckades ') + (ago(x.backup.time) === 'nyss' ? 'nyss' : 'för ' + ago(x.backup.time) + ' sedan') + (x.backup.ok && x.backup.size ? ' · ' + human(x.backup.size) : ''));
    if (sub.length) dv.append(el('div', 'hint devsub', sub.join(' · ')));
  }
  const sv = $('svcs'); sv.replaceChildren();
  const svcs = (s.services || []).filter((x) => x.name !== 'Webbsida');
  if (!svcs.length) sv.append(el('div', 'muted', 'Inga appar än – installera i xhu Server → Appar.'));
  for (const x of svcs) {
    const row = el('div', 'svc'); const top = el('div', 'top'); const left = el('span');
    const cls = x.state === 'på' ? ' on' : (x.state === 'startar' || x.state === 'pågår') ? ' mid' : x.state === 'fel' ? ' bad' : '';
    left.append(el('i', 'dot' + cls), document.createTextNode(x.name));
    top.append(left, el('span', 'when', x.state)); row.append(top);
    if (x.addr) row.append(el('div', 'addr2' + (x.state === 'på' ? '' : ' dim'), x.addr));
    if (x.hint) row.append(el('div', 'hint', x.hint));
    sv.append(row);
  }
  const ev = $('events'); ev.replaceChildren();
  const list = (s.events || []).slice().reverse();
  if (!list.length) ev.append(el('div', 'muted', 'Inget nytt.'));
  for (const e of list) {
    const row = el('div', 'item ev' + (e.kind === 'warn' ? ' warn' : '')); const t = el('div'); t.append(el('b', null, e.title));
    if (e.body) t.append(el('span', null, e.body));
    row.append(t, el('span', 'when', ago(e.time))); ev.append(row);
  }
  const newest = list.length ? list[0].id : 0;
  if (newest > lastEvent) { if (lastEvent) wake(); lastEvent = newest; }
}
clock(); tick(); setInterval(clock, 1000); setInterval(tick, 3000);
