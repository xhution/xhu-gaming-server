const v = document.getElementById("v"), tag = document.getElementById("tag"), msg = document.getElementById("msg");
let hls = null, on = false, hideT = null;
function start() {
  if (window.Hls && Hls.isSupported()) {
    hls = new Hls({ lowLatencyMode: true, liveSyncDurationCount: 2, maxLiveSyncPlaybackRate: 1.5 });
    hls.loadSource("hls/live.m3u8"); hls.attachMedia(v);
    hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) stop(); });
  } else v.src = "hls/live.m3u8";
  v.play().catch(() => {});
}
function stop() { if (hls) { hls.destroy(); hls = null; } v.removeAttribute("src"); v.load(); on = false; }
async function tick() {
  let live = false;
  try { live = (await (await fetch("api/status", { cache: "no-store" })).json()).live; } catch (e) {}
  tag.classList.toggle("on", live); tag.querySelector("span").textContent = live ? "LIVE" : "OFFLINE";
  msg.style.display = live ? "none" : "";
  if (live && !on) { on = true; start(); }
  if (!live && on) stop();
}
document.addEventListener("mousemove", () => { tag.style.opacity = 1; clearTimeout(hideT); hideT = setTimeout(() => { if (on) tag.style.opacity = 0; }, 3000); });
tick(); setInterval(tick, 3000);
