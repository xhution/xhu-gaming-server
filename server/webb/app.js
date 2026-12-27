"use strict";
const $ = (id) => document.getElementById(id);
let jag = "", klocka = 0;

async function api(vag, val) {
  const r = await fetch("/api/" + vag, val);
  const svar = r.status === 204 ? null : await r.json();
  if (!r.ok) throw Object.assign(new Error(svar.fel), { status: r.status });
  return svar;
}

function el(tagg, text, klass) {
  const e = document.createElement(tagg);
  if (text !== undefined) e.textContent = text;
  if (klass) e.className = klass;
  return e;
}

const gb = (b) => (b / 1e9).toLocaleString("sv-SE", { maximumFractionDigits: b < 1e11 ? 1 : 0 });
const andel = (m) => (m.totalt ? Math.round((100 * m.anvant) / m.totalt) : 0);

function tid(sek) {
  const d = Math.floor(sek / 86400), h = Math.floor(sek / 3600) % 24, m = Math.floor(sek / 60) % 60;
  if (d) return `${d} d ${h} h`;
  return h ? `${h} h ${m} min` : `${m} min`;
}

function sedan(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  // Servern sparar bara var femte minut.
  return s < 600 ? "Aktiv nu" : `Sågs för ${tid(s)} sedan`;
}

function rader(lista, data) {
  lista.replaceChildren(...data.map(([namn, varde, proc]) => {
    const d = el("div");
    d.append(el("dt", namn), el("dd", varde));
    if (proc !== undefined) {
      const m = el("meter");
      Object.assign(m, { max: 100, high: 90, optimum: 0, value: proc });
      m.setAttribute("aria-label", namn);
      d.append(m);
    }
    return d;
  }));
}

function ritaStatus(s, kort) {
  $("namn").textContent = document.title = s.namn;
  $("lage").textContent = kort.text;
  $("lage").className = kort.lage;
  $("uppe").textContent = `Igång i ${tid(s.uppe_sek)}`;
  const grad = (g) => (g ? ` · ${g} °C` : "");
  const m = [
    ["Processor", `${s.cpu_procent} %${grad(s.cpu_grader)}`, s.cpu_procent],
    ["Minne", `${gb(s.minne.anvant)} av ${gb(s.minne.totalt)} GB`, andel(s.minne)],
    ["Disk", `${gb(s.disk.anvant)} av ${gb(s.disk.totalt)} GB`, andel(s.disk)],
  ];
  if (s.gpu) m.push(["Grafik", `${s.gpu.procent} %${grad(s.gpu.grader)}`, s.gpu.procent]);
  rader($("matare"), m);

  const y = [["Adress", s.adress || "Okänd"], ["Version", s.version]];
  y.push(["Grafikkort", s.gpu ? `${s.gpu.namn}, drivrutin ${s.gpu.drivrutin}` : "Hittas inte"]);
  if (s.batteri !== undefined) y.push(["Batteri", `${s.batteri} %${s.natstrom === false ? ", utan ström" : ""}`]);
  const u = s.uppdatering;
  if (u) y.push(["Uppdatering", `${u.text}, ${new Date(u.tid).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" })}`]);
  rader($("system"), y);
}

function ritaEnheter(svar) {
  jag = svar.jag;
  // Rita inte om medan någon är på väg att bekräfta en borttagning.
  if (document.querySelector("button.saker")) return;
  $("enheter").replaceChildren(...svar.enheter.map((e) => {
    const li = el("li"), namn = el("span", e.namn + (e.id === jag ? " (den här)" : ""));
    namn.append(el("small", sedan(e.senast)));
    const knapp = el("button", "Ta bort", "tyst");
    knapp.setAttribute("aria-label", `Ta bort ${e.namn}`);
    knapp.onclick = async () => {
      if (!knapp.classList.contains("saker")) {
        knapp.classList.add("saker");
        knapp.textContent = "Säker?";
        setTimeout(() => { knapp.classList.remove("saker"); knapp.textContent = "Ta bort"; }, 4000);
        return;
      }
      knapp.disabled = true;
      try { await api("enheter/" + e.id, { method: "DELETE" }); } catch { /* listan ritas om nedan */ }
      knapp.classList.remove("saker");
      uppdatera();
    };
    li.append(namn, knapp);
    return li;
  }));
}

async function uppdatera() {
  clearTimeout(klocka);
  try {
    const [s, kort, kod, enheter] = await Promise.all(["status", "kort", "parkod", "enheter"].map((v) => api(v)));
    ritaStatus(s, kort);
    $("parkod").textContent = `${kod.kod.slice(0, 3)} ${kod.kod.slice(3)}`;
    $("utgar").textContent = "Gäller till " + new Date(kod.utgar).toLocaleTimeString("sv-SE", { timeStyle: "short" });
    ritaEnheter(enheter);
    $("hem").hidden = false;
    $("para").hidden = $("avbrott").hidden = true;
  } catch (e) {
    if (e.status === 401) {
      $("para").hidden = false;
      $("hem").hidden = $("avbrott").hidden = true;
      return; // vänta på att någon parar
    }
    $("avbrott").hidden = false;
  }
  klocka = setTimeout(uppdatera, 5000);
}

$("paraform").onsubmit = async (h) => {
  h.preventDefault();
  const knapp = h.target.querySelector("button");
  knapp.disabled = true;
  $("parafel").textContent = "";
  try {
    await api("para", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kod: $("kod").value, namn: $("enhetsnamn").value, typ: "webb" }),
    });
    $("kod").value = "";
    uppdatera();
  } catch (e) {
    $("parafel").textContent = e.status ? e.message : "Ingen kontakt med servern. Försök igen.";
    $("kod").select();
  }
  knapp.disabled = false;
};

document.addEventListener("visibilitychange", () => {
  if (document.hidden) clearTimeout(klocka);
  else if ($("para").hidden) uppdatera();
});

const ua = navigator.userAgent;
$("enhetsnamn").value = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android"
  : /Windows/.test(ua) ? "Windows-dator" : /Mac/.test(ua) ? "Mac" : "Dator";
uppdatera();
