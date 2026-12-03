// Lucky Industries – Version 6, Teil 2: Streak-Kalender, Lucky Wrapped, Lieferanten-Ausweis, Monatsabrechnung
import { computeStats, onTime, duration } from "./stats.js";
import { computeTipStats, euro } from "./tips.js";
import { confetti, play, vibrate } from "./effects.js";
import { photoField, bindPhoto, todayISO as dayISO } from "./v8.js";

let C;
export function initV9(ctx) { C = ctx; }
const e = (s) => C.esc(s);
const me = () => C.myProfile();
const isCourier = () => C.state.role === "lieferant";
const same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
const delivered = (list) => [...list].filter((o) => o.status === "abgeliefert" && o.delivered_at);
const mineAsCourier = (o, pid) => !o.courier_profile_id || o.courier_profile_id === pid;
const monthName = (d) => d.toLocaleDateString("de-DE", { month: "long", year: "numeric" });
const num = (x, d = 1) => x.toLocaleString("de-DE", { maximumFractionDigits: d });

/** Alle Lieferungen. Die App haelt die letzten 1000 Auftraege; darueber hinaus wird nachgeladen. */
let hist = null;
async function history() {
  if (C.state.orders.size < 1000) return delivered(C.state.orders.values());
  if (!hist) hist = await C.backend.range("orders", "delivered_at", "2000-01-01", new Date(Date.now() + 864e5).toISOString());
  return delivered(new Map([...hist.map((o) => [o.id, o]), ...C.state.orders]).values());
}

// ================================================================== Statistik-Bausteine
export function statsHTML() {
  if (!C.serverMode() || !C.state.session) return "";
  return `<div class="xtra-grid">
      <button class="xtra" data-action="id-card"><span>🪪</span><b>Ausweis</b></button>
      <button class="xtra x-wrapped" data-action="wrapped"><span>🎁</span><b>Lucky Wrapped</b></button>
      <button class="xtra" data-action="page" data-page="lob"><span>⭐</span><b>Lob-Pinnwand</b></button>
      <button class="xtra" data-action="invoice"><span>🧾</span><b>Monats&shy;abrechnung</b></button></div>
    ${streakHTML()}`;
}

// ================================================================== 6. Streak-Kalender
function dayCounts(list) {
  const m = new Map();
  for (const o of list) { const k = dayISO(new Date(o.delivered_at)); m.set(k, (m.get(k) || 0) + 1); }
  return m;
}
const addDays = (d, k) => { const x = new Date(d); x.setDate(x.getDate() + k); return x; };
/** Serien in Tagen. Heute ohne Lieferung beendet die aktuelle Serie noch nicht. */
export function dayStreaks(counts, today = new Date()) {
  let current = 0, best = 0, run = 0, prev = null;
  let d = counts.has(dayISO(today)) ? today : addDays(today, -1);
  while (counts.has(dayISO(d))) { current++; d = addDays(d, -1); }
  for (const k of [...counts.keys()].sort()) {
    run = prev && dayISO(addDays(new Date(prev + "T12:00"), 1)) === k ? run + 1 : 1;
    best = Math.max(best, run); prev = k;
  }
  return { current, best };
}
let streakList = null, streakDay = null;
function streakSource() {
  if (C.state.orders.size >= 1000 && !streakList) history().then((l) => { streakList = l; C.refreshStats(); }).catch(() => {});
  const all = streakList && C.state.orders.size >= 1000 ? delivered(new Map([...streakList.map((o) => [o.id, o]), ...C.state.orders]).values()) : delivered(C.state.orders.values());
  return isCourier() ? all.filter((o) => mineAsCourier(o, me()?.id)) : all;
}
function streakHTML() {
  const list = streakSource(), counts = dayCounts(list), s = dayStreaks(counts);
  const today = new Date(); today.setHours(12, 0, 0, 0);
  let start = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() + 1, 12);
  start = addDays(start, -((start.getDay() + 6) % 7)); // Montag
  let cells = "", months = "", col = 0, lastMonth = -1;
  for (let d = start; d <= today; d = addDays(d, 1)) {
    const k = dayISO(d), n = counts.get(k) || 0;
    if ((d.getDay() + 6) % 7 === 0) {
      col++;
      if (d.getMonth() !== lastMonth) { if (lastMonth !== -1 || d.getDate() <= 14) months += `<span style="grid-column:${col}">${d.toLocaleDateString("de-DE", { month: "short" }).replace(".", "")}</span>`; lastMonth = d.getMonth(); }
    }
    cells += `<button class="sk l${n >= 6 ? 4 : n >= 4 ? 3 : n >= 2 ? 2 : n}${k === streakDay ? " on" : ""}" data-action="streak-day" data-day="${k}" tabindex="${n ? 0 : -1}" aria-label="${d.toLocaleDateString("de-DE")}: ${n} Lieferungen"></button>`;
  }
  return `<details class="card streak" ${C.state.streakOpen ? "open" : ""}><summary><b>🟩 Streak-Kalender</b><span>Serie <b>${s.current}</b> ${s.current === 1 ? "Tag" : "Tage"} · Rekord <b>${s.best}</b></span></summary>
    <div class="sk-scroll"><div class="sk-months">${months}</div><div class="sk-grid">${cells}</div></div>
    <div class="sk-legend">weniger ${[0, 1, 2, 3, 4].map((l) => `<i class="sk l${l}"></i>`).join("")} mehr</div>
    <div id="sk-day">${streakDay ? streakDayHTML(list) : `<p class="muted tiny">Tippe auf einen Tag, um die Lieferungen zu sehen.</p>`}</div></details>`;
}
function streakDayHTML(list = streakSource()) {
  const day = list.filter((o) => dayISO(new Date(o.delivered_at)) === streakDay).sort((a, b) => new Date(a.delivered_at) - new Date(b.delivered_at));
  return `<b>${new Date(streakDay + "T12:00").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}</b>
    ${day.length ? `<ul>${day.map((o) => `<li><button data-action="open-order" data-id="${o.id}">${e(o.icon)} ${e(o.title)} <small>${e(o.orderer)} · ${C.fmtTime(o.delivered_at)}${o.rating ? ` · ${o.rating} ★` : ""}</small></button></li>`).join("")}</ul>` : `<p class="muted tiny">Keine Lieferung.</p>`}`;
}
// <details>-Zustand merken und ans Ende (heute) scrollen
document.addEventListener("toggle", (ev) => {
  if (!ev.target.matches?.(".streak")) return;
  C.state.streakOpen = ev.target.open;
  if (ev.target.open) { const s = ev.target.querySelector(".sk-scroll"); s.scrollLeft = s.scrollWidth; }
}, true);

// ================================================================== Dateien teilen / speichern
async function offerFile(blob, name, title, image) {
  const file = new File([blob], name, { type: blob.type }), url = URL.createObjectURL(blob);
  const canShare = !!navigator.canShare?.({ files: [file] });
  const w = C.openModal(`<div class="file-modal"><h2>${e(title)}</h2>${image ? `<img src="${url}" alt="${e(title)}">` : `<div class="fl-pdf"><span>🧾</span><b>${e(name)}</b><small>${Math.max(1, Math.round(blob.size / 1024))} KB</small></div>`}
    <div class="modal-actions">${canShare ? `<button class="btn btn-gold" id="fl-share">Teilen / Sichern</button>` : ""}<a class="btn ${canShare ? "btn-ghost" : "btn-gold"}" href="${url}" download="${e(name)}">Herunterladen</a></div></div>`, { cls: image ? "file-wrap" : "small" });
  if (canShare) C.$("#fl-share", w).onclick = () => navigator.share({ files: [file], title }).catch(() => {});
  w._resolve = () => setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const toBlob = (c) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Bild konnte nicht erzeugt werden."))), "image/png"));
const loadImg = (src, cors) => new Promise((res, rej) => { const i = new Image(); if (cors) i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = rej; i.src = src; });
function canvas(w, h) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d");
  const font = (s, weight = 700) => { x.font = `${weight} ${s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`; };
  const text = (t, px, py, { size = 40, weight = 700, color = "#f5f2ea", align = "left", max = 0 } = {}) => {
    let s = size; font(s, weight);
    while (max && s > 14 && x.measureText(t).width > max) font(--s, weight);
    x.fillStyle = color; x.textAlign = align; x.fillText(t, px, py);
  };
  const box = (px, py, bw, bh, r, fill, stroke) => { x.beginPath(); x.roundRect(px, py, bw, bh, r); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.strokeStyle = stroke; x.lineWidth = 3; x.stroke(); } };
  return { c, x, text, box };
}
const goldFill = (x, x0, y0, x1, y1) => { const g = x.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, "#ffe9a3"); g.addColorStop(0.5, "#f5c451"); g.addColorStop(1, "#b8861f"); return g; };

// ================================================================== 4. Lucky Wrapped
const LITER = { Espresso: 0.04, Klein: 0.15, Normal: 0.2, "Groß": 0.3, "XXL-Pott": 0.5, Glas: 0.25, Flasche: 0.75, Karaffe: 1 };
const liters = (list, cat) => list.filter((o) => o.category === cat).reduce((s, o) => s + (LITER[cat === "wasser" ? o.details?.menge : o.details?.groesse] ?? 0.2), 0);
const top = (list, f) => { const m = new Map(); for (const o of list) { const k = f(o); m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]); };
const durShort = (sec) => { const m = Math.floor(sec / 60), s = Math.round(sec % 60); return m >= 60 ? `${Math.floor(m / 60)} Std. ${m % 60} Min.` : m ? `${m}:${String(s).padStart(2, "0")} Min.` : `${s} Sek.`; };

export async function wrappedData(from, to) {
  const all = await history(), courier = isCourier(), pid = me().id;
  const mine = all.filter((o) => (courier ? mineAsCourier(o, pid) : same(o.orderer, me().name)));
  const list = mine.filter((o) => new Date(o.delivered_at) >= from && new Date(o.delivered_at) < to);
  const tips = [...C.state.tips.values()].filter((t) => (courier ? t.to_profile_id === pid : t.from_profile_id === pid));
  const inTips = tips.filter((t) => new Date(t.created_at) >= from && new Date(t.created_at) < to);
  const rated = list.filter((o) => o.rating);
  const timed = list.filter((o) => !o.timer_kind || o.timer_kind === "minuten").sort((a, b) => duration(a) - duration(b));
  // Abzeichen, die in diesem Zeitraum dazugekommen sind
  const unlocked = (end) => [...computeStats(mine.filter((o) => new Date(o.delivered_at) < end)).achievements, ...computeTipStats(tips.filter((t) => new Date(t.created_at) < end)).achievements].filter((a) => a.unlocked);
  const before = new Set(courier ? unlocked(from).map((a) => a.id) : []);
  const people = [...new Set(list.map((o) => o.orderer))].map((n) => { const [t, c] = top(list.filter((o) => o.orderer === n), (o) => `${o.icon} ${o.title}`)[0]; return { name: n, top: t, count: c }; }).sort((a, b) => b.count - a.count);
  const facts = [];
  const coffee = liters(list, "kaffee"), drinks = coffee + liters(list, "tee") + liters(list, "wasser");
  const verb = courier ? "geliefert" : "bekommen";
  if (coffee) facts.push(`Du hast ${num(coffee)} Liter Kaffee ${verb} ☕`);
  if (drinks > coffee) facts.push(`Zusammen sind das ${num(drinks)} Liter Getränke 💧`);
  const sum = timed.reduce((s, o) => s + duration(o), 0);
  if (sum > 60) facts.push(courier ? `${durShort(sum)} warst du im Einsatz 🛵` : `${durShort(sum)} hast du insgesamt gewartet ⏳`);
  const trash = list.filter((o) => o.category === "muell").length, dog = list.filter((o) => o.category === "hund").length;
  if (trash) facts.push(`${trash}× ist der Müll verschwunden 🗑️`);
  if (dog) facts.push(`${dog}× hat sich der Hund gefreut 🐕`);
  const hour = top(list, (o) => new Date(courier ? o.delivered_at : o.created_at).getHours())[0]?.[0];
  return {
    courier, count: list.length, onTime: list.filter(onTime).length, people, fastest: timed[0], streak: dayStreaks(dayCounts(list), to).best,
    avg: rated.length ? rated.reduce((s, o) => s + o.rating, 0) / rated.length : null, rated: rated.length, tips: inTips.reduce((s, t) => s + t.amount_cents, 0), hour,
    badges: courier ? unlocked(to).filter((a) => !before.has(a.id)) : [], facts: facts.slice(0, 4),
  };
}

function slides(d, label) {
  const c = d.courier, big = (v, unit = "") => `<strong>${v}</strong>${unit ? `<em>${unit}</em>` : ""}`;
  const out = [
    ["a", `<img src="icons/logo.svg" alt=""><h2>Lucky Wrapped</h2><p>${e(label)}</p><p>${e(me().name)}, das war deine Zeit mit Lucky Industries.</p>`],
    ["b", `<p>${c ? "Du hast geliefert:" : "Für dich geliefert:"}</p>${big(d.count, d.count === 1 ? "Lieferung" : "Lieferungen")}<p>${Math.round((d.onTime / d.count) * 100)} % davon pünktlich.</p>`],
    ["c", `<p>${c ? "Am liebsten bestellt:" : "Dein Favorit:"}</p><ul class="wr-list">${d.people.slice(0, 4).map((p) => `<li><b>${e(p.top)}</b><span>${c ? `${e(p.name)} · ` : ""}${p.count}×</span></li>`).join("")}</ul>`],
  ];
  if (d.fastest) out.push(["d", `<p>Die schnellste Lieferung:</p>${big(durShort(duration(d.fastest)))}<p>${e(d.fastest.icon)} ${e(d.fastest.title)} für ${e(d.fastest.orderer)} ⚡</p>`]);
  out.push(["a", `<p>Längste Serie:</p>${big(d.streak, d.streak === 1 ? "Tag" : "Tage in Folge")}<p>${d.streak > 2 ? "Auf Lucky ist Verlass 🔥" : "Da geht noch was 😉"}</p>`]);
  if (d.avg) out.push(["b", `<p>${c ? "So fanden dich alle:" : "So hast du bewertet:"}</p>${big(num(d.avg), "von 5 Sternen")}<p>${"⭐".repeat(Math.round(d.avg))}<br>aus ${d.rated} ${d.rated === 1 ? "Bewertung" : "Bewertungen"}</p>`]);
  if (d.tips) out.push(["c", `<p>${c ? "Trinkgeld verdient:" : "Trinkgeld gegeben:"}</p>${big(euro(d.tips))}<p>Großzügig! 💰</p>`]);
  out.push(["d", `<p>${c ? "Deine Lieblings-Uhrzeit:" : "Da bestellst du am liebsten:"}</p>${big(d.hour, "Uhr")}<p>${d.hour < 10 ? "Früher Vogel 🌅" : d.hour < 17 ? "Mitten am Tag ☀️" : "Abends läuft's 🌙"}</p>`]);
  if (d.badges.length) out.push(["a", `<p>Neue Abzeichen:</p><div class="wr-badges">${d.badges.slice(0, 6).map((a) => `<span>${a.emoji}<small>${a.title}</small></span>`).join("")}</div>`]);
  if (d.facts.length) out.push(["b", `<p>Schon gewusst?</p><ul class="wr-facts">${d.facts.map((f) => `<li>${e(f)}</li>`).join("")}</ul>`]);
  out.push(["c", `<img src="icons/logo.svg" alt=""><h2>Danke!</h2><p>Auf viele weitere Glückslieferungen 🍀</p><button class="btn btn-gold btn-lg" id="wr-share">Als Bild sichern</button>`]);
  return out;
}

function pickWrapped() {
  const now = new Date(), y = now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1;
  const list = [...C.state.orders.values()].filter((o) => o.delivered_at);
  const hasYear = now.getMonth() === 11 || list.some((o) => new Date(o.delivered_at).getFullYear() === y);
  const months = [...Array(12)].map((_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1)).filter((m, i) => !i || list.some((o) => { const d = new Date(o.delivered_at); return d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth(); }));
  C.openModal(`<div class="wr-pick"><h2>🎁 Lucky Wrapped</h2>
    ${hasYear ? `<button class="wr-year" data-action="wrapped-go" data-from="${y}-01-01" data-to="${y + 1}-01-01" data-label="Jahr ${y}"><small>Dein Jahr</small><b>${y}</b></button>` : `<p class="muted">Dein Jahres-Wrapped gibt es ab dem 1. Dezember.</p>`}
    <p class="sh-label">Monats-Rückblick</p><div class="seg-chips">${months.map((m) => `<button class="chip" data-action="wrapped-go" data-from="${dayISO(m)}" data-to="${dayISO(new Date(m.getFullYear(), m.getMonth() + 1, 1))}" data-label="${monthName(m)}">${monthName(m)}</button>`).join("")}</div></div>`, { cls: "small" });
}

async function playWrapped(fromISO, toISO, label) {
  let d;
  try { d = await wrappedData(new Date(fromISO + "T00:00"), new Date(toISO + "T00:00")); }
  catch (err) { return C.toast("Rückblick nicht geladen", err.message, { tone: "red" }); }
  if (!d.count) return C.toast("Noch nichts zu feiern", `${label}: noch keine Lieferungen.`, { icon: "🎁" });
  const list = slides(d, label);
  const root = document.createElement("div");
  root.className = "wrapped"; root.tabIndex = -1;
  root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", `Lucky Wrapped ${label}`);
  root.innerHTML = `<div class="wr-bars">${list.map(() => "<i><b></b></i>").join("")}</div><button class="icon-btn wr-x" aria-label="Schließen">${C.UI.x}</button><div class="wr-stage"></div><button class="wr-nav prev" aria-label="Zurück"></button><button class="wr-nav next" aria-label="Weiter"></button>`;
  document.body.appendChild(root);
  root.focus();
  let i = -1, x0 = null, swiped = false;
  const close = () => { document.removeEventListener("keydown", keys, true); root.remove(); };
  const show = (k) => {
    if (k >= list.length) return;
    i = Math.max(0, k);
    const [bg, html] = list[i];
    root.dataset.bg = bg;
    C.$(".wr-stage", root).innerHTML = `<div class="wr-slide">${html}</div>`;
    C.$$(".wr-bars i", root).forEach((b, j) => { b.className = j < i ? "done" : j === i && i < list.length - 1 ? "run" : j === i ? "done" : ""; });
    root.classList.toggle("last", i === list.length - 1);
    if (i === list.length - 1) { confetti({ count: 120 }); const b = C.$("#wr-share", root); b.onclick = async () => { b.disabled = true; try { const img = await wrappedImage(d, label); close(); offerFile(img, `lucky-wrapped-${label.replace(/\s+/g, "-").toLowerCase()}.png`, "Dein Lucky Wrapped", true); } catch (err) { b.disabled = false; C.toast("Bild nicht erstellt", err.message, { tone: "red" }); } }; }
    vibrate(8);
  };
  const keys = (ev) => {
    if (!["Escape", "ArrowRight", "ArrowLeft"].includes(ev.key)) return;
    ev.stopPropagation();
    if (ev.key === "Escape") close(); else show(i + (ev.key === "ArrowRight" ? 1 : -1));
  };
  document.addEventListener("keydown", keys, true);
  root.addEventListener("animationend", (ev) => { if (ev.animationName === "wr-run") show(i + 1); });
  C.$(".wr-x", root).onclick = close;
  C.$(".prev", root).onclick = () => { if (!swiped) show(i - 1); };
  C.$(".next", root).onclick = () => { if (!swiped) show(i + 1); };
  root.addEventListener("pointerdown", (ev) => { x0 = ev.clientX; swiped = false; root.classList.add("hold"); });
  root.addEventListener("pointerup", (ev) => { root.classList.remove("hold"); const dx = ev.clientX - x0; if (x0 != null && Math.abs(dx) > 50) { swiped = true; show(i + (dx < 0 ? 1 : -1)); } x0 = null; });
  root.addEventListener("pointercancel", () => { root.classList.remove("hold"); x0 = null; });
  play("neu", C.state.sound);
  show(0);
}

async function wrappedImage(d, label) {
  const { c, x, text, box } = canvas(1080, 1920);
  const bg = x.createLinearGradient(0, 0, 1080, 1920); bg.addColorStop(0, "#17351f"); bg.addColorStop(0.45, "#0d0d14"); bg.addColorStop(1, "#4a3406");
  x.fillStyle = bg; x.fillRect(0, 0, 1080, 1920);
  x.drawImage(await loadImg("icons/logo.svg"), 430, 110, 220, 220);
  text("LUCKY WRAPPED", 540, 430, { size: 84, weight: 900, color: goldFill(x, 200, 360, 880, 440), align: "center", max: 920 });
  text(`${me().name} · ${label}`, 540, 500, { size: 42, weight: 600, color: "#cfc9ba", align: "center", max: 920 });
  text(String(d.count), 540, 800, { size: 280, weight: 900, color: goldFill(x, 300, 560, 780, 820), align: "center", max: 900 });
  text(d.courier ? "Lieferungen geschafft" : "Lieferungen bekommen", 540, 880, { size: 46, align: "center" });
  const rows = [[d.courier ? "Meistbestellt" : "Mein Favorit", d.people[0]?.top], d.fastest && ["Schnellste Lieferung", durShort(duration(d.fastest))], ["Längste Serie", `${d.streak} ${d.streak === 1 ? "Tag" : "Tage"}`], d.avg && ["Bewertung", `${num(d.avg)} von 5 ⭐`], d.tips && ["Trinkgeld", euro(d.tips)]].filter(Boolean);
  rows.forEach(([l, v], i) => { const y = 970 + i * 150; box(90, y, 900, 126, 34, "rgba(255,255,255,.07)", "rgba(245,196,81,.25)"); text(l, 130, y + 76, { size: 36, weight: 600, color: "#cfc9ba" }); text(v, 950, y + 78, { size: 44, weight: 800, align: "right", max: 440 }); });
  text("Lucky Industries Lieferservice 🍀", 540, 1840, { size: 34, weight: 600, color: "#cfc9ba", align: "center" });
  return toBlob(c);
}

// ================================================================== 5. Lieferanten-Ausweis
const RANKS = [[0, "Azubi"], [5, "Junior-Bote"], [15, "Bote"], [30, "Lieferprofi"], [60, "Meisterbote"], [100, "Lucky-Legende"]];
const staffNo = (p) => `LI-MA-${String(p.staff_no || 1).padStart(4, "0")}`;
async function cardData(p) {
  const list = (await history()).filter((o) => mineAsCourier(o, p.id)), s = computeStats(list);
  const tips = computeTipStats(C.state.tips.values(), p.id);
  const all = [...s.achievements, ...tips.achievements].filter((a) => a.unlocked);
  const level = RANKS.filter(([n]) => s.deliveredCount >= n).length;
  const fav = (p.fav_badges || []).map((id) => all.find((a) => a.id === id)).filter(Boolean);
  return { p, s, all, level, rank: RANKS[level - 1][1], next: RANKS[level]?.[0], badges: fav.length ? fav : all.slice(0, 3), tips, days: dayStreaks(dayCounts(list)), since: new Date(p.created_at).toLocaleDateString("de-DE", { month: "long", year: "numeric" }) };
}
const backRows = (d) => [["Lieferungen", d.s.deliveredCount], ["Pünktlich", d.s.deliveredCount ? Math.round((d.s.onTimeCount / d.s.deliveredCount) * 100) + " %" : "–"], ["Schnellste Lieferung", d.s.fastest != null ? durShort(d.s.fastest) : "–"], ["Tage in Folge (Rekord)", d.days.best], ["Trinkgeld gesamt", euro(d.tips.total)], ["Abzeichen", d.all.length]];
function cardHTML(d, qr) {
  return `<div class="idc" data-action="id-flip" role="button" tabindex="0" aria-label="Ausweis von ${e(d.p.name)} umdrehen"><div class="idc-in">
    <div class="idc-side front"><header><img src="icons/logo.svg" alt=""><span>LUCKY INDUSTRIES<small>Mitarbeiterausweis</small></span><b>LVL ${d.level}</b></header>
      <div class="idc-main"><span class="idc-photo">${d.p.photo_path ? `<img data-sign="${e(d.p.photo_path)}" alt="">` : e(d.p.name.slice(0, 1))}</span><div><h3>${e(d.p.name)}</h3><em>${d.rank}</em><code>${staffNo(d.p)}</code><small>seit ${d.since}</small></div></div>
      <footer><span class="idc-avg">★ ${d.s.avg ? num(d.s.avg) : "–"}</span><span class="idc-badges">${d.badges.map((a) => `<i title="${e(a.title)}">${a.emoji}</i>`).join("")}</span><span class="idc-qr">${qr}</span></footer><i class="idc-holo"></i></div>
    <div class="idc-side back"><h4>Statistik</h4><dl>${backRows(d).map(([l, v]) => `<div><dt>${l}</dt><dd>${v}</dd></div>`).join("")}</dl><p>${d.next ? `Noch ${d.next - d.s.deliveredCount} Lieferungen bis „${RANKS[d.level][1]}“` : "Höchster Rang erreicht 👑"}</p><i class="idc-holo"></i></div></div></div>`;
}
const appUrl = () => location.origin + location.pathname;
async function showCards() {
  const list = C.state.profiles.filter((p) => p.role === "lieferant" && (!isCourier() || p.id === me().id));
  if (!list.length) return C.toast("Noch kein Lieferant", "Lade einen Lieferanten in die Familie ein.", { icon: "🪪" });
  const w = C.openModal(`<div class="idc-wrap"><h2>🪪 Lieferanten-Ausweis</h2><div class="idc-list"><div class="card skeleton"><i></i><i></i><i></i></div></div></div>`, { cls: "idc-modal" });
  const render = async () => {
    const qr = await C.qrSVG(appUrl());
    const data = await Promise.all(list.map((p) => cardData(C.state.profiles.find((x) => x.id === p.id) || p)));
    C.$(".idc-list", w).innerHTML = data.map((d) => `${cardHTML(d, qr)}<div class="modal-actions idc-acts">${isCourier() ? `<button class="btn btn-ghost" data-edit>Anpassen</button>` : ""}<button class="btn btn-gold" data-save="${d.p.id}">Als Bild speichern</button></div>`).join("");
    C.V4.fillSigned();
    for (const card of C.$$(".idc", w)) {
      card.onpointermove = (ev) => { const r = card.getBoundingClientRect(), px = (ev.clientX - r.left) / r.width, py = (ev.clientY - r.top) / r.height; card.style.cssText = `--mx:${px * 100}%;--my:${py * 100}%;--ry:${(px - 0.5) * 16}deg;--rx:${(0.5 - py) * 14}deg`; };
      card.onpointerleave = () => (card.style.cssText = "");
      card.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); card.classList.toggle("flip"); } };
    }
    for (const b of C.$$("[data-save]", w)) b.onclick = async () => {
      b.disabled = true;
      const d = data.find((x) => x.p.id === b.dataset.save);
      try { offerFile(await cardImage(d, qr, b.parentElement.previousElementSibling.querySelector(".idc-photo img")?.src), `ausweis-${staffNo(d.p)}.png`, `Ausweis ${d.p.name}`, true); } catch (err) { C.toast("Bild nicht erstellt", err.message, { tone: "red" }); }
      b.disabled = false;
    };
    const ed = C.$("[data-edit]", w);
    if (ed) ed.onclick = () => editCard(data[0], render);
  };
  render().catch((err) => C.toast("Ausweis nicht geladen", err.message, { tone: "red" }));
}
function editCard(d, done) {
  const sel = new Set(d.badges.map((a) => a.id));
  const w = C.openModal(`<div class="form-modal"><h2>Ausweis anpassen</h2>${photoField("id-photo", d.p.photo_path, "Profilfoto wählen")}
    <p class="f-label">Lieblings-Abzeichen <small>bis zu 3</small></p><div class="seg-chips">${d.all.map((a) => `<button class="chip ${sel.has(a.id) ? "on" : ""}" data-b="${a.id}">${a.emoji} ${a.title}</button>`).join("") || `<span class="muted tiny">Noch keine Abzeichen freigeschaltet.</span>`}</div>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="id-save">Speichern</button></div></div>`, { cls: "small" });
  const photo = bindPhoto(w, "id-photo", "avatar", 600);
  C.V4.fillSigned();
  C.$$("[data-b]", w).forEach((b) => (b.onclick = () => {
    if (sel.has(b.dataset.b)) sel.delete(b.dataset.b); else if (sel.size < 3) sel.add(b.dataset.b); else return C.toast("Höchstens drei", "Nimm erst ein anderes heraus.", { icon: "🏅", timeout: 2500 });
    b.classList.toggle("on", sel.has(b.dataset.b));
  }));
  C.$("#id-save", w).onclick = async (ev) => {
    ev.target.disabled = true;
    try {
      const p = await C.backend.rpc("profile_card_set", { p_token: C.state.session.token, p_photo: photo(), p_badges: [...sel] });
      C.state.profiles = C.state.profiles.map((x) => (x.id === p.id ? p : x));
      C.closeModal(w);
      await done();
    } catch (err) { ev.target.disabled = false; C.toast("Nicht gespeichert", err.message, { tone: "red" }); }
  };
}
async function cardImage(d, qr, photoUrl) {
  const { c, x, text, box } = canvas(1200, 1560);
  x.fillStyle = "#07070b"; x.fillRect(0, 0, 1200, 1560);
  const side = (y) => { const g = x.createLinearGradient(60, y, 1140, y + 680); g.addColorStop(0, "#1d3a2a"); g.addColorStop(0.5, "#14141d"); g.addColorStop(1, "#4a3406"); box(60, y, 1080, 680, 54, g, "#f5c451"); };
  side(70); side(810);
  x.drawImage(await loadImg("icons/logo.svg"), 100, 106, 100, 100);
  text("LUCKY INDUSTRIES", 222, 152, { size: 42, weight: 900, color: goldFill(x, 222, 110, 700, 160) });
  text("Mitarbeiterausweis", 222, 192, { size: 27, weight: 600, color: "#cfc9ba" });
  text(`LVL ${d.level}`, 1096, 168, { size: 46, weight: 900, color: "#f5c451", align: "right" });
  x.save(); x.beginPath(); x.roundRect(100, 250, 260, 300, 34); x.clip();
  x.fillStyle = goldFill(x, 100, 250, 360, 550); x.fillRect(100, 250, 260, 300);
  let img = null;
  if (photoUrl) try { img = await loadImg(photoUrl, photoUrl.startsWith("http")); } catch {}
  if (img) { const k = Math.max(260 / img.width, 300 / img.height); x.drawImage(img, 230 - (img.width * k) / 2, 400 - (img.height * k) / 2, img.width * k, img.height * k); }
  x.restore();
  if (!img) text(d.p.name.slice(0, 1), 230, 455, { size: 160, weight: 900, color: "#1d1300", align: "center" });
  text(d.p.name, 400, 330, { size: 78, weight: 900, max: 690 });
  text(d.rank, 400, 392, { size: 40, color: "#34f5a1" });
  text(staffNo(d.p), 400, 462, { size: 42, weight: 700, color: "#f5c451" });
  text(`Mitarbeiter seit ${d.since}`, 400, 524, { size: 30, weight: 500, color: "#cfc9ba" });
  text(`★ ${d.s.avg ? num(d.s.avg) : "–"}`, 100, 670, { size: 58, weight: 900, color: "#f5c451" });
  d.badges.forEach((a, i) => text(a.emoji, 360 + i * 110, 672, { size: 68 }));
  if (qr.startsWith("<svg")) {
    const svg = qr.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" ');
    x.drawImage(await loadImg("data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)), 936, 556, 160, 160);
  }
  text("Statistik", 110, 900, { size: 46, weight: 900, color: "#f5c451" });
  backRows(d).forEach(([l, v], i) => { const y = 980 + i * 80; text(l, 110, y, { size: 36, weight: 500, color: "#cfc9ba" }); text(String(v), 1090, y, { size: 42, weight: 800, align: "right" }); });
  return toBlob(c);
}

// ================================================================== 9. Monatsabrechnung
function pickInvoice() {
  const now = new Date(), months = [...Array(12)].map((_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1));
  const w = C.openModal(`<div class="form-modal"><h2>🧾 Monatsabrechnung</h2><label class="field"><span class="f-label">Monat</span><select class="input" id="in-month">${months.map((m) => `<option value="${dayISO(m)}">${monthName(m)}</option>`).join("")}</select></label>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="in-go">PDF erstellen</button></div></div>`, { cls: "small" });
  C.$("#in-go", w).onclick = async (ev) => {
    const b = ev.currentTarget; b.disabled = true; b.classList.add("loading");
    try {
      const from = new Date(C.$("#in-month", w).value + "T00:00");
      const blob = await invoiceBlob(from);
      C.closeModal(w);
      offerFile(blob, `lucky-abrechnung-${dayISO(from).slice(0, 7)}.pdf`, `Abrechnung ${monthName(from)}`, false);
    } catch (err) { b.disabled = false; b.classList.remove("loading"); C.toast("PDF nicht erstellt", err.message, { tone: "red", icon: "🧾" }); }
  };
}
export async function invoiceBlob(from) {
  const to = new Date(from.getFullYear(), from.getMonth() + 1, 1), pid = isCourier() ? me().id : null;
  const R = (t, col) => C.backend.range(t, col, from.toISOString(), to.toISOString());
  const [orders, tips, points, pdf] = await Promise.all([R("orders", "delivered_at"), R("tips", "created_at"), R("points_ledger", "created_at"), import("./pdf.js")]);
  const list = delivered(orders).filter((o) => !pid || mineAsCourier(o, pid)), rated = list.filter((o) => o.rating);
  const dt = (iso) => new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
  const groups = new Map();
  for (const x of points.filter((q) => !pid || q.profile_id === pid)) { const g = groups.get(x.reason) || { label: x.reason, n: 0, sum: 0 }; g.n++; g.sum += x.delta; groups.set(x.reason, g); }
  return pdf.buildInvoice({
    family: C.state.session.family?.name || "Lucky Industries", month: monthName(from), who: me().name, euro,
    rows: list.map((o) => ({ date: dt(o.delivered_at), no: C.orderNo(o), item: o.title, orderer: o.orderer, time: durShort(duration(o)), late: !onTime(o), rating: o.rating })),
    tips: tips.filter((t) => !pid || t.to_profile_id === pid).map((t) => ({ date: dt(t.created_at), from: t.from_name, no: t.order_id ? C.orderNo(t.order_id) : "", amount: t.amount_cents, paid: t.paid_cents })),
    points: [...groups.values()].sort((a, b) => b.sum - a.sum), avg: rated.length ? rated.reduce((s, o) => s + o.rating, 0) / rated.length : null, onTime: list.filter(onTime).length,
  });
}

export const CLICK = {
  "streak-day": (el) => { streakDay = el.dataset.day; C.$$(".sk.on").forEach((b) => b.classList.remove("on")); el.classList.add("on"); C.$("#sk-day").innerHTML = streakDayHTML(); },
  wrapped: () => pickWrapped(),
  "wrapped-go": (el) => { C.closeModal(el.closest(".modal-backdrop")); playWrapped(el.dataset.from, el.dataset.to, el.dataset.label); },
  "id-card": () => showCards(),
  "id-flip": (el) => { el.classList.toggle("flip"); play("klick", C.state.sound); },
  invoice: () => pickInvoice(),
};
