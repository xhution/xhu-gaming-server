"use strict";
const $ = (id) => document.getElementById(id);
const ICON = { dir: "📁", video: "🎬", audio: "🎵", image: "🖼️", other: "📄" };
let LIB = 0, PATH = "", LIVEON = false, hls = null, statusData = null;

function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
function human(n) { if (n == null) return ""; const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return (i ? n.toFixed(1) : n) + " " + u[i]; }
function uptime(s) { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; }

async function status() {
  try {
    const j = await (await fetch("/api/status", { cache: "no-store" })).json();
    statusData = j;
    $("name").textContent = j.name; $("tvname").textContent = j.name; document.title = j.name; $("ver").textContent = j.version;
    const files = j.libraries.reduce((a, l) => a + l.count, 0);
    const st = $("stats"); st.replaceChildren();
    [["Adress", `${j.ip}:${j.port}`], ["Igång", uptime(j.uptime)], ["Bibliotek", j.libraries.length], ["Mappar och filer", files]].forEach(([k, v]) => {
      const d = el("div", "stat" + (k === "Adress" ? " wide" : "")); d.append(el("span", "lbl", k), el("b", "", v)); st.append(d);
    });
    if (!$("tabs").children.length) tabs(j.libraries);
    setLive(j.live);
  } catch (e) { setLive(false); }
}

function setLive(on) {
  const p = $("pill");
  p.classList.toggle("on", on); p.querySelector("span").textContent = on ? "LIVE" : "OFFLINE";
  $("offmsg").style.display = on ? "none" : "";
  if (on && !LIVEON) startPlayer();
  if (!on && LIVEON) stopPlayer();
  LIVEON = on;
}

function startPlayer() {
  const v = $("lv"), src = "/hls/live.m3u8";
  if (window.Hls && Hls.isSupported()) {
    hls = new Hls({ lowLatencyMode: true, liveSyncDurationCount: 2, maxLiveSyncPlaybackRate: 1.5 });
    hls.loadSource(src); hls.attachMedia(v);
    hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) { stopPlayer(); LIVEON = false; } });
  } else if (v.canPlayType("application/vnd.apple.mpegurl")) { v.src = src; }
  v.play().catch(() => {});
}
function stopPlayer() { const v = $("lv"); if (hls) { hls.destroy(); hls = null; } v.removeAttribute("src"); v.load(); }

function tabs(libs) {
  const t = $("tabs"); t.replaceChildren();
  libs.forEach((l) => {
    const b = el("button", "tab" + (l.id === LIB ? " on" : ""), l.name);
    if (!l.ok) b.title = "Mappen saknas";
    b.onclick = () => { LIB = l.id; PATH = ""; $("q").value = ""; [...t.children].forEach((c) => c.classList.toggle("on", c === b)); browse(); };
    t.append(b);
  });
}

function crumbs(libName) {
  const c = $("crumbs"); c.replaceChildren();
  const root = el("a", "", libName); root.href = "#"; root.onclick = (e) => { e.preventDefault(); PATH = ""; browse(); }; c.append(root);
  let acc = "";
  PATH.split("/").filter(Boolean).forEach((part) => {
    acc = acc ? acc + "/" + part : part; const here = acc;
    c.append(" / "); const a = el("a", "", part); a.href = "#"; a.onclick = (e) => { e.preventDefault(); PATH = here; browse(); }; c.append(a);
  });
}

function tiles(items, searching) {
  const g = $("grid"); g.replaceChildren();
  if (!items.length) { g.append(el("div", "empty", searching ? "Inga träffar. Prova ett annat ord." : "Här är det tomt. Lägg filmer, serier och klipp i servern så syns de här.")); return; }
  items.forEach((it) => {
    const t = el("div", "tile " + it.type);
    t.append(el("div", "ic", ICON[it.type] || ICON.other), el("div", "nm", it.name),
      el("div", "sz", it.type === "dir" ? "Mapp" : (it.library ? it.library + " · " : "") + human(it.size)));
    t.onclick = () => { if (it.type === "dir") { PATH = it.path; browse(); } else openMedia(it); };
    g.append(t);
  });
}

async function browse() {
  try {
    const r = await fetch(`/api/browse?l=${LIB}&p=${encodeURIComponent(PATH)}`, { cache: "no-store" });
    const j = await r.json();
    if (!r.ok) { $("grid").replaceChildren(el("div", "empty", j.error || "Mappen finns inte på servern.")); crumbs(statusData?.libraries[LIB]?.name || ""); return; }
    crumbs(j.library); tiles(j.items);
  } catch (e) { $("grid").replaceChildren(el("div", "empty", "Får inget svar från servern.")); }
}

let sTimer = null;
$("q").addEventListener("input", () => {
  clearTimeout(sTimer);
  const q = $("q").value.trim();
  sTimer = setTimeout(async () => {
    if (q.length < 2) return browse();
    const j = await (await fetch("/api/search?q=" + encodeURIComponent(q))).json();
    $("crumbs").textContent = `${j.items.length} träffar för ”${q}”`; tiles(j.items, true);
  }, 250);
});

function openMedia(it) {
  const b = $("mbody"); b.replaceChildren();
  $("mtitle").textContent = it.name; $("mdl").href = it.url;
  let m;
  if (it.type === "video") { m = el("video"); m.controls = true; m.autoplay = true; m.playsInline = true; }
  else if (it.type === "audio") { m = el("audio"); m.controls = true; m.autoplay = true; }
  else m = el("img");
  m.src = it.url; b.append(m);
  if (it.type === "video") m.addEventListener("error", () => b.append(el("p", "muted", "Webbläsaren kan inte spela den här filtypen. Öppna den i TV:n via DLNA, i VLC, eller ladda ner den.")));
  $("modal").classList.add("on");
}
function closeMedia() { $("modal").classList.remove("on"); $("mbody").replaceChildren(); }
$("mclose").onclick = closeMedia;
$("modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeMedia(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMedia(); });

status().then(browse);
setInterval(status, 3000);
