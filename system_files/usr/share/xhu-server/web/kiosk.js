'use strict';
const $ = (id) => document.getElementById(id);
const human = (n) => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return (i < 3 ? n.toFixed(0) : n.toFixed(1)) + ' ' + u[i]; };
const rate = (n) => { n = (n || 0) * 8; const u = ['bit/s', 'kbit/s', 'Mbit/s', 'Gbit/s']; let i = 0; while (n >= 1000 && i < 3) { n /= 1000; i++; } return (n < 10 && i ? n.toFixed(1) : n.toFixed(0)) + ' ' + u[i]; };
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const ago = (t) => { const s = Math.max(0, Date.now() / 1000 - t); return s < 60 ? 'nyss' : s < 3600 ? Math.floor(s / 60) + ' min' : s < 86400 ? Math.floor(s / 3600) + ' h' : Math.floor(s / 86400) + ' d'; };
const NS = 'http://www.w3.org/2000/svg';

let lastActivity = Date.now(), lastEvent = 0, toastUntil = 0;
function wake() { lastActivity = Date.now(); document.body.classList.remove('sleep'); }
['keydown', 'mousemove', 'mousedown', 'touchstart'].forEach((e) => addEventListener(e, wake));

function clock() {
  const d = new Date();
  $('clock').textContent = d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  $('date').textContent = d.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
  // skärmen dämpas efter 10 minuter utan något nytt – ett besked eller en knapptryckning väcker den
  if (Date.now() - lastActivity > 10 * 60 * 1000) document.body.classList.add('sleep');
  if (toastUntil && Date.now() > toastUntil) { $('toast').hidden = true; toastUntil = 0; }
}

// liten kurva över de senaste minuterna; flera serier ritas ovanpå varandra
function spark(series, max) {
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 100 30'); svg.setAttribute('preserveAspectRatio', 'none');
  const all = series.flatMap((x) => x.v.filter((n) => n != null));
  const top = max || Math.max(1, ...all) * 1.15;
  for (const s of series) {
    const v = s.v.slice(-60); if (v.length < 2) continue;
    const pts = v.map((n, i) => [(i / (v.length - 1)) * 100, 29 - Math.min(1, (n || 0) / top) * 27]);
    const line = pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    if (s.fill) {
      const a = document.createElementNS(NS, 'polygon'); a.setAttribute('points', '0,30 ' + line + ' 100,30');
      a.setAttribute('fill', s.color); a.setAttribute('opacity', '.13'); svg.append(a);
    }
    const p = document.createElementNS(NS, 'polyline'); p.setAttribute('points', line);
    p.setAttribute('fill', 'none'); p.setAttribute('stroke', s.color); p.setAttribute('stroke-width', '1.6');
    p.setAttribute('vector-effect', 'non-scaling-stroke'); p.setAttribute('stroke-linejoin', 'round'); svg.append(p);
  }
  return svg;
}

function stat(lbl, value, sub, graph, hot) {
  const c = el('section', 'card stat');
  c.append(el('div', 'lbl', lbl));
  const v = el('div', 'v' + (hot ? ' hot' : '')); if (value instanceof Node) v.append(value); else v.textContent = value;
  c.append(v, el('div', 's', sub)); if (graph) c.append(graph);
  return c;
}

function upd(s) {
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
}

function renderStats(s) {
  const h = s.hist || {};
  const out = [];
  out.push(stat('PROCESSOR', s.cpu == null ? '–' : Math.round(s.cpu) + ' %', `${s.cores} trådar · belastning ${s.load.toFixed(2)}`,
    spark([{ v: h.cpu || [], color: '#BFFF00', fill: true }], 100), s.cpu >= 90));
  out.push(stat('TEMPERATUR', s.temp == null ? '–' : Math.round(s.temp) + ' °C', s.temp == null ? 'Ingen givare' : s.temp >= 85 ? 'Varm – rensa fläktarna' : 'Processorn',
    spark([{ v: h.temp || [], color: s.temp >= 85 ? '#ff6b6b' : '#ffd666', fill: true }], 100), s.temp >= 85));
  const rx = (h.rx || []).slice(-1)[0] || 0, tx = (h.tx || []).slice(-1)[0] || 0;
  const nv = el('div', 'netv'); const d = el('span'); d.append(el('i', null, '↓'), document.createTextNode(rate(rx)));
  const up = el('span', 'up'); up.append(el('i', null, '↑'), document.createTextNode(rate(tx))); nv.append(d, up);
  out.push(stat('NÄTVERK', nv, s.wifi && s.wifi.connected ? 'Wi-Fi: ' + s.wifi.connected : 'Kabel',
    spark([{ v: h.rx || [], color: '#BFFF00', fill: true }, { v: h.tx || [], color: '#7fd4ff' }])));
  if (s.mem && s.mem.total) {
    const p = 100 * s.mem.used / s.mem.total;
    out.push(stat('MINNE', Math.round(p) + ' %', `${human(s.mem.used)} av ${human(s.mem.total)}`, null, p >= 90));
  }
  if (s.gpu) out.push(stat('GRAFIKKORT', s.gpu.util + ' %', `${s.gpu.name} · ${s.gpu.temp} °C`));
  const t = s.uptime;
  const upt = t >= 86400 ? `${Math.floor(t / 86400)} d ${Math.floor(t % 86400 / 3600)} h` : t >= 3600 ? `${Math.floor(t / 3600)} h ${Math.floor(t % 3600 / 60)} m` : `${Math.max(1, Math.floor(t / 60))} min`;
  const b = s.battery;
  out.push(stat('IGÅNG', upt, b ? `Batteri ${b.percent} % · ${b.status === 'Charging' ? 'laddar' : b.status === 'Full' ? 'fullt' : b.status === 'Discharging' ? 'går på batteri' : 'nätström'}` : 'Inget batteri',
    b ? spark([{ v: h.bat || [], color: b.status === 'Discharging' ? '#ffd666' : '#BFFF00', fill: true }], 100) : null));
  $('stats').replaceChildren(...out);
}

function renderServices(s) {
  const sv = $('svcs');
  const list = (s.services || []).filter((x) => x.name !== 'Webbsida' && !/^USB:/.test(x.name));
  const on = list.filter((x) => x.state === 'på').length;
  $('svcn').textContent = list.length ? `${on} av ${list.length} på` : '';
  if (!list.length) { sv.replaceChildren(el('div', 'empty', 'Inga appar än – installera i xhu Server → Appar.')); return; }
  sv.replaceChildren(...list.map((x) => {
    const c = el('div', 'svc' + (x.state === 'av' ? ' off' : ''));
    const cls = x.state === 'på' ? ' on' : (x.state === 'startar' || x.state === 'pågår') ? ' mid' : x.state === 'fel' ? ' bad' : '';
    const t = el('div', 't'); t.append(el('i', 'dot' + cls), document.createTextNode(x.name.replace(/\s*\(.*\)$/, '')));
    c.append(t, el('div', 'a', x.addr || x.state)); return c;
  }));
}

function renderDevices(s) {
  const now = Date.now() / 1000;
  const act = (s.devices || []).filter((x) => now - x.seen < 120);
  $('devn').textContent = `${act.length} av ${(s.devices || []).length} aktiva`;
  const dv = $('devs');
  if (!act.length) { dv.replaceChildren(el('div', 'empty', s.devices && s.devices.length ? 'Inga enheter anslutna just nu.' : 'Inga parade enheter än.')); return; }
  dv.replaceChildren(...act.map((x) => {
    const c = el('div', 'chip' + (x.gaming ? ' play' : '')); c.append(el('i', 'dot on'), document.createTextNode(x.name));
    if (x.gaming && x.game) c.append(el('em', null, '🎮 ' + x.game));
    return c;
  }));
}

function renderCs2(s) {
  const box = $('cs2'), c = s.cs2;
  if (!c) { $('cs2n').textContent = ''; box.replaceChildren(el('div', 'empty', 'CS2-servern är inte igång.')); return; }
  const humans = Math.max(0, c.players - (c.bots || 0));
  $('cs2n').textContent = `${humans} spelare${c.bots ? ' · ' + c.bots + ' bottar' : ''}`;
  const out = [el('div', 'map', c.map), el('div', 'sub', `${c.name} · ${c.players}/${c.max}`)];
  const top = (c.top || []).filter((p) => p.name);
  if (!top.length) out.push(el('div', 'empty', 'Ingen på servern just nu.'));
  top.forEach((p, i) => { const r = el('div', 'pl'); const n = el('span', 'n'); n.append(el('span', 'r', (i + 1) + '.'), document.createTextNode(p.name)); r.append(n, el('b', null, p.score)); out.push(r); });
  box.replaceChildren(...out);
}

function renderDisks(s) {
  const list = s.dlist || [];
  const free = list.reduce((a, d) => a + Math.max(0, d.size - d.used), 0);
  $('dskn').textContent = list.length ? `${human(free)} ledigt totalt` : '';
  $('dsk').replaceChildren(...list.map((d) => {
    const p = d.size ? 100 * d.used / d.size : 0;
    const c = el('div', 'dk'); const t = el('div', 't'); t.append(el('b', null, d.name), el('span', null, `${human(Math.max(0, d.size - d.used))} ledigt`));
    const b = el('div', 'bar'); const i = el('i', p >= 95 ? 'hot' : p >= 85 ? 'mid' : ''); i.style.width = p + '%'; b.append(i);
    c.append(t, b); return c;
  }));
}

function renderStreams(s) {
  const list = s.streams || [];
  $('strn').textContent = list.length ? String(list.length) : '';
  if (!list.length) { $('str').replaceChildren(el('div', 'empty', 'Inget skickas just nu.')); return; }
  $('str').replaceChildren(...list.map((x) => {
    const r = el('div', 'st');
    r.append(el('span', 'k' + (x.kind === 'Windows' ? ' win' : x.kind === 'SFTP' ? ' sftp' : ''), x.kind.toUpperCase()), el('span', 'n', x.name), el('span', 'p', x.pct != null ? x.pct + ' %' : ''));
    return r;
  }));
}

function renderToast(s) {
  // senaste händelsen visas en kort stund nere i hörnet i stället för en egen lista
  const list = s.events || [];
  const e = list[list.length - 1];
  if (!e || e.id <= lastEvent) return;
  const first = !lastEvent; lastEvent = e.id;
  if (first && Date.now() / 1000 - e.time > 120) return;
  const t = $('toast'); t.className = e.kind === 'warn' ? 'warn' : ''; t.replaceChildren(el('b', null, e.title));
  if (e.body) t.append(el('span', null, e.body));
  t.hidden = false; toastUntil = Date.now() + 60000; wake();
}

async function tick() {
  let s;
  try { const r = await fetch('/api/kiosk', { cache: 'no-store' }); s = await r.json(); } catch { return; }
  $('name').textContent = s.name;
  upd(s);
  $('addr').textContent = s.ips && s.ips.length ? `http://${s.ips[0]}:8484` : 'Inte ansluten – koppla in nätverkskabeln';
  $('host').textContent = `eller http://${s.hostname}.local:8484`;
  $('code').textContent = s.code.slice(0, 3) + ' ' + s.code.slice(3);
  $('codebar').style.width = (100 * s.code_left / 600) + '%';
  for (const f of [renderStats, renderServices, renderDevices, renderCs2, renderDisks, renderStreams, renderToast]) {
    try { f(s); } catch (e) { console.error(e); }
  }
}
clock(); tick(); setInterval(clock, 1000); setInterval(tick, 3000);
