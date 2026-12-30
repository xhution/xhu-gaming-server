"use strict";
const $ = (id) => document.getElementById(id);
const ICON = { dir: "📁", video: "🎬", audio: "🎵", image: "🖼️", program: "💿", archive: "📦", doc: "📄", other: "📎" };
const TYPES = [["all", "Allt"], ["dir", "Mappar"], ["video", "Filmer"], ["image", "Bilder"], ["audio", "Musik"],
  ["program", "Program"], ["archive", "Packade"], ["doc", "Dokument"], ["other", "Övrigt"]];
const TYPENAME = { dir: "Mapp", video: "Film", image: "Bild", audio: "Musik", program: "Program", archive: "Packad fil", doc: "Dokument", other: "Fil" };
// visningsval sparas i webbläsaren (fungerar det inte där, gäller de bara tills sidan laddas om)
const PREF = (() => { try { return JSON.parse(localStorage.getItem("xms-view") || "{}"); } catch { return {}; } })();
const VIEW = { mode: PREF.mode === "list" ? "list" : "grid", size: Number(PREF.size) || 170, type: "all", sort: PREF.sort || "name" };
let CURRENT = [], SEARCHING = false;
function savePref() { try { localStorage.setItem("xms-view", JSON.stringify({ mode: VIEW.mode, size: VIEW.size, sort: VIEW.sort })); } catch {} }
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
    const th = $("thumbnote");
    if (th) th.hidden = j.thumbs !== false;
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

function tiles(items, searching) { CURRENT = items; SEARCHING = !!searching; typeChips(); render(); }

function typeChips() {
  const c = $("types"); c.replaceChildren();
  const have = new Set(CURRENT.map((i) => i.type));
  if (VIEW.type !== "all" && !have.has(VIEW.type)) VIEW.type = "all";
  for (const [k, n] of TYPES) {
    if (k !== "all" && !have.has(k)) continue;
    const count = k === "all" ? CURRENT.length : CURRENT.filter((i) => i.type === k).length;
    const b = el("button", "chip" + (VIEW.type === k ? " on" : ""), `${n} ${count}`);
    b.onclick = () => { VIEW.type = k; typeChips(); render(); };
    c.append(b);
  }
}

function sorted(items) {
  const a = [...items], dirFirst = (x, y) => (x.type === "dir" ? 0 : 1) - (y.type === "dir" ? 0 : 1);
  const by = { name: (x, y) => x.name.localeCompare(y.name, "sv", { numeric: true }),
    new: (x, y) => (y.mtime || 0) - (x.mtime || 0), big: (x, y) => (y.size || 0) - (x.size || 0),
    type: (x, y) => (TYPENAME[x.type] || "").localeCompare(TYPENAME[y.type] || "", "sv") || x.name.localeCompare(y.name, "sv", { numeric: true }) }[VIEW.sort];
  return a.sort((x, y) => dirFirst(x, y) || by(x, y));
}

function preview(it, big) {
  // riktig miniatyr från servern; finns ingen, visas bilden själv eller en ikon
  const box = el("div", "pv " + it.type);
  const icon = () => { box.replaceChildren(el("span", "ic", ICON[it.type] || ICON.other)); };
  if (it.thumb) {
    const img = el("img"); img.loading = "lazy"; img.decoding = "async"; img.alt = "";
    const src = `${it.thumb}?s=${big ? Math.min(520, VIEW.size * 2) : 160}`;
    let tries = 0;
    img.src = src;
    // servern gör miniatyrerna en i taget på den gamla laptopen – är den upptagen försöker vi igen en stund senare
    img.onerror = () => {
      if (statusData && statusData.thumbs === false) { if (it.type === "image") { img.onerror = icon; img.src = it.url; } else icon(); return; }
      if (++tries <= 4) { setTimeout(() => { if (img.isConnected) img.src = src + "&r=" + tries; }, [2500, 6000, 15000, 40000][tries - 1]); return; }
      if (it.type === "image") { img.onerror = icon; img.src = it.url; } else icon();
    };
    box.append(img);
    if (it.type === "video") box.append(el("span", "play", "▶"));
  } else icon();
  return box;
}

function render() {
  const g = $("grid"); g.replaceChildren();
  g.className = VIEW.mode === "list" ? "list" : "grid";
  g.style.setProperty("--tile", VIEW.size + "px");
  $("sizewrap").hidden = VIEW.mode === "list";
  const items = sorted(VIEW.type === "all" ? CURRENT : CURRENT.filter((i) => i.type === VIEW.type));
  if (!items.length) { g.append(el("div", "empty", SEARCHING ? "Inga träffar. Prova ett annat ord." : CURRENT.length ? "Inga filer av den typen här." : "Här är det tomt. Lägg filmer, bilder och program på servern så syns de här.")); return; }
  const open = (it) => { if (it.type === "dir") { PATH = it.path; browse(); } else openMedia(it); };
  for (const it of items) {
    const meta = it.type === "dir" ? "Mapp" : [it.library, TYPENAME[it.type], human(it.size)].filter(Boolean).join(" · ");
    if (VIEW.mode === "list") {
      const r = el("div", "row " + it.type);
      r.append(preview(it, false), el("div", "nm", it.name), el("div", "sz", meta),
        el("div", "dt", it.mtime ? new Date(it.mtime * 1000).toLocaleDateString("sv-SE") : ""));
      r.onclick = () => open(it); g.append(r);
    } else {
      const t = el("div", "tile " + it.type);
      t.append(preview(it, true), el("div", "nm", it.name), el("div", "sz", meta));
      t.onclick = () => open(it); g.append(t);
    }
  }
}

for (const b of document.querySelectorAll("#view button")) {
  b.classList.toggle("on", b.dataset.v === VIEW.mode);
  b.onclick = () => { VIEW.mode = b.dataset.v; for (const x of document.querySelectorAll("#view button")) x.classList.toggle("on", x === b); savePref(); render(); };
}
$("size").value = VIEW.size;
$("size").addEventListener("input", () => { VIEW.size = Number($("size").value); $("grid").style.setProperty("--tile", VIEW.size + "px"); });
$("size").addEventListener("change", () => { savePref(); render(); });
$("sort").value = VIEW.sort;
$("sort").addEventListener("change", () => { VIEW.sort = $("sort").value; savePref(); render(); });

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
  if (!["video", "audio", "image"].includes(it.type)) {   // program, packade filer och dokument laddas ner
    if (it.type === "doc" && /\.(pdf|txt|md|log|nfo|srt)$/i.test(it.name)) { window.open(it.url, "_blank", "noopener"); return; }
    const a = el("a"); a.href = it.url; a.download = it.name; document.body.append(a); a.click(); a.remove(); return;
  }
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
