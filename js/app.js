// Lucky Industries Lieferservice – Haupt-App
import { createBackend } from "./data.js";
import { CATEGORIES, CAT, ICONS, UI, defaults, titleFor, summarize, detailChips, PRIORITIES, STATUS } from "./catalog.js";
import { confetti, sparkle, play, unlockAudio, vibrate, coins } from "./effects.js";
import { platform, registerSW, enablePush, refreshPush, disablePush, permission, currentSubscription, localNotify } from "./push.js";
import { computeStats, onTime, duration } from "./stats.js";
import { buildMessage, orderNo, mmss, TARGET, setOrderLookup } from "./messages.js";
import { euro, parseEuro, tipStatus, openCents, computeTipStats } from "./tips.js";
import * as V3 from "./v3.js";
import * as V4 from "./v4.js";
import * as V5 from "./v5.js";
import * as V6 from "./v6.js";
import * as V7 from "./v7.js";
import * as V8 from "./v8.js";
import * as V9 from "./v9.js";

const VERSION = "6.0.0";
const backend = createBackend();
window.__lucky = { backend }; // fuer Tests in der Konsole

// ------------------------------------------------------------------ Hilfen
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const LS = {
  get: (k, d = null) => { const v = localStorage.getItem("lucky." + k); return v === null ? d : v; },
  set: (k, v) => localStorage.setItem("lucky." + k, v),
  del: (k) => localStorage.removeItem("lucky." + k),
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtTime = (iso) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const fmtDate = (iso) => new Date(iso).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
const fmtFull = (iso) => new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
const fmtNum = (n, d = 1) => n == null ? "–" : n.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
function rel(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 45) return "gerade eben";
  if (s < 3600) return `vor ${Math.round(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.round(s / 3600)} Std.`;
  const d = Math.round(s / 86400);
  return d === 1 ? "gestern" : `vor ${d} Tagen`;
}
function durText(sec) {
  if (sec == null) return "–";
  if (sec < 60) return `${Math.round(sec)} Sek.`;
  if (sec < 3600) return `${mmss(sec)} Min.`;
  return `${Math.floor(sec / 3600)} Std. ${Math.round((sec % 3600) / 60)} Min.`;
}
function dayLabel(iso) {
  const d = new Date(iso); d.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - d) / 86400000);
  if (diff === 0) return "Heute";
  if (diff === 1) return "Gestern";
  return d.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
}
function guessDevice() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || platform.iOS) return "iPad";
  if (/Android/.test(ua)) return "Android-Handy";
  const b = /Edg\//.test(ua) ? "Edge" : /Chrome/.test(ua) ? "Chrome" : /Firefox/.test(ua) ? "Firefox" : "Browser";
  return /Mac/.test(ua) ? `Mac (${b})` : `PC (${b})`;
}
function deviceKind() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iphone";
  if (/iPad/.test(ua) || platform.iOS) return "ipad";
  if (/Android/.test(ua)) return "android";
  if (/Mac/.test(ua)) return "mac";
  if (/Windows/.test(ua)) return "windows";
  return "pc";
}
const deviceIcon = (kind) => UI["dev_" + kind] || UI.dev_pc;
async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const pinHash = (pin) => sha256("lucky-industries:" + pin);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ------------------------------------------------------------------ Zustand
const state = {
  role: LS.get("role"),
  device: LS.get("device") || guessDevice(),
  me: LS.get("me"),
  sound: LS.get("sound", "on") === "on",
  tab: null,
  orders: new Map(),
  settings: { names: ["Mama", "Papa"], pinHash: null },
  loaded: false,
  conn: "connecting",
  form: null,
  histFilter: "alle",
  histPerson: "alle",
  drafts: {},
  installPrompt: null,
  devices: null,
  // Profil dieses Geraets (Server-Modus): { token, device, profile }
  session: (() => { try { return JSON.parse(LS.get("session")); } catch { return null; } })(),
  tips: new Map(),
  profiles: [],
  tipFilter: "alle",
  points: [],
  rewards: new Map(),
  vouchers: new Map(),
  recurring: new Map(),
  reports: [],
  expanded: new Set(),
  rewardSeg: "trinkgeld",
  voucherFilter: "alle",
  quickWho: null,
  chat: new Map(),
  chatReads: [],
  chatThread: null,
  orderSeg: "live",
  groupFilter: "alle",
  calMode: "woche",
  calRef: null,
  calDay: null,
  tipChart: "woche",
  pauseLine: pick([
    "Zeit für einen Snack. Für sich selbst, ausnahmsweise.",
    "Die Lieferbox ist leer. Füße hoch!",
    "Ruhe vor dem Kaffeesturm ☕",
    "Akku wird aufgeladen… 🔋",
    "Bereit, wenn ihr es seid.",
  ]),
};

const OPEN = ["angefordert", "angenommen", "unterwegs"];
const ordersArr = () => [...state.orders.values()].sort((a, b) => b.id - a.id);
const openOrders = () => ordersArr().filter((o) => OPEN.includes(o.status));
const unrated = () => ordersArr().filter((o) => o.status === "abgeliefert" && o.rating == null);
const tipsArr = () => [...state.tips.values()].sort((a, b) => new Date(b.created_at) - new Date(a.created_at) || b.id - a.id);
const myProfile = () => state.session?.profile || null;
const serverMode = () => backend.mode !== "demo";
/** Trinkgeld, das den Lieferanten dieses Geraets betrifft (Lieferant: nur eigenes) */
const myTips = () => tipsArr().filter((t) => state.role !== "lieferant" || !myProfile() || t.to_profile_id === myProfile().id);

function newForm() {
  const cat = state.form?.cat || "kaffee";
  return {
    cat,
    details: defaults(CAT[cat]),
    note: "",
    limit: Number(LS.get("lastLimit", 600)),
    custom: false,
    customMin: "",
    prio: "normal",
    orderer: myOrderer(),
  };
}

/** Besteller ist immer das eigene Profil dieses Geraets (Demo-Modus: gespeicherter Name) */
function myOrderer() {
  const p = myProfile();
  if (serverMode()) return p?.name || "";
  return [state.me].find((n) => n && state.settings.names.includes(n)) || state.settings.names[0] || "Mama";
}
/** Ist das mein eigener Auftrag? (nur der Besteller bewertet und storniert) */
function isMine(o) {
  if (!serverMode()) return true;
  const p = myProfile();
  return !!p && p.role === "auftraggeber" && String(o.orderer || "").trim().toLowerCase() === p.name.trim().toLowerCase();
}

// ------------------------------------------------------------------ Tabs
const tabsFor = (r) => (TABS[r] || []).filter((t) => !t.server || serverMode());
const TABS = {
  auftraggeber: [
    { id: "bestellen", label: "Bestellen", icon: UI.plus },
    { id: "aktiv", label: "Aufträge", icon: UI.box, badge: () => openOrders().length + unrated().length },
    { id: "chat", label: "Chat", icon: UI.chat, server: true, badge: () => V4.unreadTotal() },
    { id: "trinkgeld", label: "Belohnung", icon: UI.coin, server: true, badge: () => [...state.vouchers.values()].filter((v) => v.status === "angefragt").length },
    { id: "statistik", label: "Lieferant", icon: UI.trophy },
    { id: "einstellungen", label: "Mehr", icon: UI.settings },
  ],
  lieferant: [
    { id: "auftraege", label: "Aufträge", icon: UI.box, badge: () => openOrders().length },
    { id: "chat", label: "Chat", icon: UI.chat, server: true, badge: () => V4.unreadTotal() },
    { id: "trinkgeld", label: "Belohnung", icon: UI.coin, server: true, badge: () => myTips().filter((t) => tipStatus(t) !== "ausgezahlt").length },
    { id: "statistik", label: "Statistik", icon: UI.stats },
    { id: "einstellungen", label: "Mehr", icon: UI.settings },
  ],
};

function renderShell() {
  const app = $("#app");
  app.dataset.role = state.role || "";
  const roleLabel = state.role === "lieferant" ? "Lieferant" : "Auftraggeber";
  const who = myProfile()?.name;
  $("#role-pill").innerHTML = state.role ? (serverMode() && who ? `👤<span class="rp-name">${esc(who)}</span>` : `${state.role === "lieferant" ? "🛵" : "👑"}<span> ${esc(roleLabel)}</span>`) : "";
  $("#role-pill").title = who ? `Angemeldet als ${who} (${roleLabel})` : roleLabel;
  $("#role-pill").setAttribute("aria-label", who ? `Angemeldet als ${who}, ${roleLabel}` : roleLabel);
  $("#tabs").dataset.n = tabsFor(state.role).length;
  renderConn();
  renderTabs();
  renderInstallBanner();
}

function renderTabs() {
  const tabs = tabsFor(state.role) || [];
  $("#tabs").innerHTML = tabs.map((t) => {
    const n = t.badge ? t.badge() : 0;
    return `<button class="tab ${state.tab === t.id ? "active" : ""}" data-action="tab" data-tab="${t.id}" aria-label="${t.label}">
      <span class="tab-icon">${t.icon}${n ? `<b class="tab-badge">${n}</b>` : t.id === "chat" && V8.notesUnread() ? `<b class="tab-dot"></b>` : ""}</span><span class="tab-label">${t.label}</span></button>`;
  }).join("") + (tabs.length ? `<span class="tab-glider"></span>` : "");
  moveGlider();
  requestAnimationFrame(moveGlider);
  setTimeout(moveGlider, 300);
}
function moveGlider() {
  const act = $("#tabs .tab.active");
  const g = $("#tabs .tab-glider");
  if (!act || !g) return;
  const vertical = getComputedStyle($("#tabs")).flexDirection === "column";
  g.style.transform = vertical ? `translateY(${act.offsetTop}px)` : `translateX(${act.offsetLeft}px)`;
  g.style.width = vertical ? "" : act.offsetWidth + "px";
  g.style.height = vertical ? act.offsetHeight + "px" : "";
}
function updateBadges() {
  const tabs = tabsFor(state.role) || [];
  for (const t of tabs) {
    if (!t.badge) continue;
    const n = t.badge();
    const icon = $(`#tabs [data-tab="${t.id}"] .tab-icon`);
    if (!icon) continue;
    icon.querySelector(".tab-dot")?.remove();
    if (!n && t.id === "chat" && V8.notesUnread()) icon.insertAdjacentHTML("beforeend", `<b class="tab-dot"></b>`);
    let b = icon.querySelector(".tab-badge");
    if (n && !b) { b = document.createElement("b"); b.className = "tab-badge"; icon.appendChild(b); }
    if (b) { if (n) { if (b.textContent !== String(n)) { b.textContent = n; b.classList.remove("bump"); void b.offsetWidth; b.classList.add("bump"); } } else b.remove(); }
  }
  const open = openOrders().length;
  document.title = (open ? `(${open}) ` : "") + "Lucky Industries Lieferservice";
  if (state.role === "lieferant" && navigator.setAppBadge) {
    (open ? navigator.setAppBadge(open) : navigator.clearAppBadge()).catch(() => {});
  }
}

function renderConn() {
  const map = { live: ["live", "Live"], connecting: ["wait", "Verbinde…"], offline: ["off", "Offline"], demo: ["demo", "Demo"] };
  const [cls, label] = map[state.conn] || map.connecting;
  $("#conn").className = `conn conn-${cls}`;
  $("#conn").innerHTML = `<i></i><span>${label}</span>`;
  $("#conn").title = state.conn === "demo" ? "Demo-Modus: Daten nur auf diesem Gerät" : "Verbindung zum Server";
}

function renderInstallBanner() {
  const el = $("#install-banner");
  const dismissed = LS.get("bannerDismissed") === "1";
  if (platform.needsInstallForPush && state.role && !dismissed) {
    el.innerHTML = `<span>📲 Für Push-Benachrichtigungen die App zum Home-Bildschirm hinzufügen.</span>
      <button class="btn btn-xs btn-gold" data-action="install-guide">Anleitung</button>
      <button class="icon-btn" data-action="dismiss-banner" aria-label="Schließen">${UI.x}</button>`;
    el.hidden = false;
  } else el.hidden = true;
}

// ------------------------------------------------------------------ View-Router
function setTab(tab) {
  if (state.tab === tab) return;
  state.tab = tab;
  LS.set("tab." + state.role, tab);
  $$("#tabs .tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  moveGlider();
  mountView();
  window.scrollTo({ top: 0, behavior: "instant" });
}

const VIEWS = {
  bestellen: { mount: (v) => (serverMode() ? V3.mountQuick(v) : mountOrderForm(v)), update: () => serverMode() && V3.updateQuick() },
  aktiv: { mount: (v) => (serverMode() ? V4.mountOrders(v) : mountLiveList(v)), update: () => (serverMode() ? V4.updateOrders() : updateLiveList()) },
  auftraege: { mount: (v) => (serverMode() ? V4.mountOrders(v) : mountLiveList(v)), update: () => (serverMode() ? V4.updateOrders() : updateLiveList()) },
  verlauf: { mount: mountHistory, update: updateHistory },
  chat: { mount: V4.mountChat, update: V4.updateChat },
  statistik: { mount: mountStats, update: updateStats },
  trinkgeld: { mount: V3.mountReward, update: V3.updateReward },
  einstellungen: { mount: mountSettings, update: updateSettings },
};

function mountView() {
  const view = $("#view");
  view.dataset.tab = state.tab;
  view.classList.remove("view-enter");
  void view.offsetWidth;
  view.classList.add("view-enter");
  VIEWS[state.tab]?.mount(view);
  tick();
  V3.fillPhotos();
  V4.fillSigned();
  if (state.tab === "einstellungen") V6.loadPrefs();
}
function updateView() {
  updateBadges();
  VIEWS[state.tab]?.update?.($("#view"));
  tick();
  V3.fillPhotos();
}

// ------------------------------------------------------------------ Auftragskarte
function prioBadge(p) {
  if (p === "sofort") return `<span class="badge prio-sofort">🚨 SOFORT!</span>`;
  if (p === "dringend") return `<span class="badge prio-dringend">⚡ Dringend</span>`;
  return "";
}
function statusBadge(st) {
  return `<span class="badge status status-${st}"><i></i>${STATUS[st]?.label || st}</span>`;
}
function starsHTML(n, cls = "") {
  return `<span class="stars-static ${cls}" aria-label="${n} von 5 Sternen">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? "on" : ""}">${UI.star}</i>`).join("")}</span>`;
}

function timerHTML(o) {
  if (o.status === "storniert") return `<div class="countdown done cancelled"><div class="cd-text"><b>✕</b><small>storniert</small></div></div>`;
  if (o.status === "abgeliefert") {
    const ok = onTime(o);
    const late = (new Date(o.delivered_at) - new Date(o.deadline)) / 1000;
    return `<div class="countdown done ${ok ? "ok" : "late"}">
      <svg viewBox="0 0 100 100"><circle class="ring-bg" cx="50" cy="50" r="44"/><circle class="ring" cx="50" cy="50" r="44" pathLength="100" style="stroke-dashoffset:0"/></svg>
      <div class="cd-text"><b>${ok ? "✓" : "+" + mmss(late)}</b><small>${ok ? "pünktlich" : "zu spät"}</small></div></div>`;
  }
  return `<div class="countdown" data-deadline="${o.deadline}" data-total="${o.time_limit_sec}">
    <svg viewBox="0 0 100 100"><circle class="ring-bg" cx="50" cy="50" r="44"/><circle class="ring" cx="50" cy="50" r="44" pathLength="100"/></svg>
    <div class="cd-text"><b class="cd-time">--:--</b><small class="cd-label">verbleibend</small></div></div>`;
}

function trackerHTML(o) {
  if (o.status === "storniert") return "";
  const steps = [
    ["Angefordert", o.created_at, UI.bell],
    ["Angenommen", o.accepted_at, UI.check],
    ["Unterwegs", o.en_route_at, UI.scooter],
    ["Abgeliefert", o.delivered_at, UI.box],
  ];
  const cur = STATUS[o.status].step;
  const open = state.expanded.has(o.id);
  const last = [...steps].reverse().find((x) => x[1]);
  return `<div class="trk ${open ? "open" : ""}" data-action="track-toggle" data-id="${o.id}" role="button" tabindex="0" aria-expanded="${open}" title="Antippen für Details">
    <div class="trk-bar" style="--progress:${cur / 3}"><i class="trk-fill"></i>${[0, 1, 2, 3].map((i) => `<i class="trk-dot ${i <= cur ? "on" : ""}" style="left:${(i / 3) * 100}%"></i>`).join("")}<i class="trk-scooter">${cur === 3 ? "📦" : "🛵"}</i></div>
    <div class="trk-row"><b>${steps[cur][0]}</b><small>${last ? fmtTime(last[1]) : ""} <span class="trk-caret">▾</span></small></div>
    ${open ? trackerFullHTML(o, steps, cur) : ""}
  </div>`;
}

function trackerFullHTML(o, steps, cur) {
  return `<div class="tracker" style="--progress:${cur / 3}">
    <div class="tr-line"><i class="tr-fill"></i><i class="tr-runner">${cur === 3 ? "📦" : "🛵"}</i></div>
    <ol>${steps.map((s, i) => `<li class="${i < cur || cur === 3 ? "done" : i === cur ? "current" : ""}">
      <span class="tr-dot">${s[2]}</span><span class="tr-label">${s[0]}</span><span class="tr-time">${s[1] ? fmtTime(s[1]) : "–"}</span>${i > 0 && s[1] && steps[i - 1][1] ? `<span class="tr-dur">+${mmss((new Date(s[1]) - new Date(steps[i - 1][1])) / 1000)}</span>` : ""}</li>`).join("")}</ol>
  </div>`;
}

const RATE_LABELS = ["Tippe auf die Sterne", "Naja… 😬", "Geht so 😐", "Gut 🙂", "Sehr gut 😄", "Weltklasse! 🤩"];
const QUICK = ["Perfekt! 👌", "Superschnell ⚡", "Mit Liebe gemacht ❤️", "Genau richtig ☕", "Nächstes Mal schneller 🐢"];

function actionsHTML(o, readonly) {
  if (readonly) {
    const tips = tipsArr().filter((t) => t.order_id === o.id);
    const tipSum = tips.reduce((a, t) => a + t.amount_cents, 0);
    const canTip = serverMode() && state.role === "auftraggeber" && o.status === "abgeliefert";
    const rated = o.rating != null ? `${starsHTML(o.rating)}${o.rating_comment ? `<p>„${esc(o.rating_comment)}“</p>` : ""}` : "";
    const tipLine = tipSum ? `<span class="tip-pill">💰 ${euro(tipSum)} Trinkgeld${tips.every((t) => tipStatus(t) === "ausgezahlt") ? " · erhalten ✅" : ""}</span>` : "";
    if (!rated && !tipLine && !canTip) return "";
    const pin = serverMode() && o.rating_comment && isMine(o) ? `<button class="btn btn-ghost btn-sm" data-action="wall-set" data-id="${o.id}" data-f="wall">📌 ${o.wall ? "Von der Pinnwand nehmen" : "An die Pinnwand"}</button>` : "";
    return `<div class="oc-rated">${rated}<div class="oc-tiprow">${tipLine}${pin}${canTip ? `<button class="btn btn-ghost btn-sm" data-action="tip-later" data-id="${o.id}">💰 ${tipSum ? "Mehr " : ""}Trinkgeld geben</button>` : ""}</div></div>`;
  }
  const id = o.id;
  if (state.role === "lieferant") {
    if (o.status === "angefordert") return `<div class="oc-actions"><button class="btn btn-primary btn-lg" data-action="status" data-id="${id}" data-to="angenommen">✋ Annehmen</button></div>`;
    if (o.status === "angenommen") return `<div class="oc-actions"><button class="btn btn-primary btn-lg" data-action="status" data-id="${id}" data-to="unterwegs">🛵 Unterwegs</button><button class="btn btn-ghost" data-action="status" data-id="${id}" data-to="abgeliefert">Abgeliefert ✅</button></div>`;
    if (o.status === "unterwegs") return `<div class="oc-actions"><button class="btn btn-gold btn-lg btn-shine" data-action="status" data-id="${id}" data-to="abgeliefert">Abgeliefert ✅</button></div>`;
    if (o.status === "abgeliefert" && o.rating == null) return `<p class="oc-wait"><span class="dots"><i></i><i></i><i></i></span> Warte auf Bewertung von ${esc(o.orderer)}…</p>`;
    return actionsHTML(o, true);
  }
  // Auftraggeber
  const lines = {
    angefordert: "📡 Auftrag ist raus – warte auf den Lieferanten…",
    angenommen: "👨‍🍳 Angenommen! Wird vorbereitet…",
    unterwegs: "🛵 Unterwegs zu dir – Tür freihalten!",
  };
  if (OPEN.includes(o.status)) {
    return `<div class="oc-actions split"><p class="oc-line">${lines[o.status]}</p>${isMine(o) ? `<button class="btn btn-ghost btn-sm" data-action="cancel" data-id="${id}">Stornieren</button>` : ""}</div>`;
  }
  if (o.status === "abgeliefert" && o.rating == null && !isMine(o)) {
    return `<p class="oc-wait"><span class="dots"><i></i><i></i><i></i></span> Warte auf Bewertung von ${esc(o.orderer)}…</p>${actionsHTML(o, true)}`;
  }
  if (o.status === "abgeliefert" && o.rating == null) {
    const d = state.drafts[id] || { stars: 0, comment: "" };
    return `<div class="rate" data-id="${id}">
      <p class="rate-q">Wie war die Lieferung?</p>
      <div class="stars" role="radiogroup" aria-label="Bewertung">${[1, 2, 3, 4, 5].map((n) => `<button class="star ${n <= d.stars ? "on" : ""}" data-action="star" data-id="${id}" data-n="${n}" aria-label="${n} ${n === 1 ? "Stern" : "Sterne"}">${UI.star}</button>`).join("")}</div>
      <p class="rate-label">${RATE_LABELS[d.stars]}</p>
      <div class="quick">${QUICK.map((q) => `<button class="chip chip-sm" data-action="quick" data-id="${id}" data-text="${esc(q)}">${q}</button>`).join("")}</div>
      <textarea class="input" rows="2" data-draft="${id}" maxlength="200" placeholder="Kommentar (optional)">${esc(d.comment)}</textarea>
      ${serverMode() ? `<label class="wall-check"><input type="checkbox" data-draftwall="${id}" ${d.wall ? "checked" : ""}> 📌 An die Pinnwand <small>(mit Kommentar)</small></label>` : ""}
      ${serverMode() ? tipPickerHTML(String(id)) : ""}
      <button class="btn btn-gold btn-lg" data-action="rate" data-id="${id}" ${d.stars ? "" : "disabled"}>Bewertung abschicken</button>
    </div>`;
  }
  return actionsHTML(o, true);
}


// ------------------------------------------------------------------ Trinkgeld-Auswahl (Bewertung & spaeter)
const TIP_PRESETS = [50, 100, 200, 500];
function tipDraft(key) {
  return (state.drafts["tip:" + key] ||= { cents: 0, custom: false, customText: "", note: "" });
}
function tipPickerHTML(key) {
  const t = tipDraft(key);
  return `<div class="tip-picker" data-tipkey="${esc(key)}">
    <p class="tp-title">💰 Trinkgeld? <small>optional</small></p>
    <div class="tp-chips">
      <button type="button" class="chip coin-chip ${!t.custom && !t.cents ? "on" : ""}" data-action="tip-amt" data-key="${esc(key)}" data-cents="0">Keins</button>
      ${TIP_PRESETS.map((c) => `<button type="button" class="chip coin-chip ${!t.custom && t.cents === c ? "on" : ""}" data-action="tip-amt" data-key="${esc(key)}" data-cents="${c}"><i class="mini-coin"></i>${euro(c).replace(",00", "")}</button>`).join("")}
      <button type="button" class="chip coin-chip ${t.custom ? "on" : ""}" data-action="tip-amt" data-key="${esc(key)}" data-cents="custom">Eigener</button>
    </div>
    <div class="tp-custom" ${t.custom ? "" : "hidden"}><input class="input" inputmode="decimal" placeholder="Betrag, z. B. 3,50" data-tipcustom="${esc(key)}" value="${esc(t.customText)}"><span>€</span></div>
    <input class="input tp-note" maxlength="120" placeholder="Notiz zum Trinkgeld (z. B. „Super schnell!“)" data-tipnote="${esc(key)}" value="${esc(t.note)}" ${t.cents || t.custom ? "" : "hidden"}>
    <p class="cash-hint">💵 Nur zum Mitschreiben – das Geld gibt es in bar.</p>
  </div>`;
}
function tipDraftCents(key) {
  const t = tipDraft(key);
  return t.custom ? parseEuro(t.customText) : t.cents || null;
}

async function giveTip(orderId, key) {
  const cents = tipDraftCents(key);
  if (!cents) return null;
  if (cents > 100000) throw new Error("Maximal 1.000 € pro Trinkgeld.");
  const t = tipDraft(key);
  const tip = await backend.rpc("tip_add", { p_token: state.session?.token, p_order_id: orderId, p_amount_cents: cents, p_note: t.note || null });
  delete state.drafts["tip:" + key];
  state.tips.set(tip.id, tip);
  backend.notifyTip(tip);
  return tip;
}

function orderCardHTML(o, readonly = false) {
  const chips = detailChips(o.category, o.details);
  const items = o.category === "einkaufen" ? (o.details?.liste || "").split(/\n|,/).map((x) => x.trim()).filter(Boolean) : [];
  return `
  <header class="oc-head">
    <span class="oc-no">${orderNo(o.id)}</span>${prioBadge(o.priority)}${statusBadge(o.status)}${serverMode() ? V4.groupBadge(o) + V5.orderBadge(o) : ""}
    <time class="oc-time" title="${fmtFull(o.created_at)}">${fmtTime(o.created_at)} · <span data-rel="${o.created_at}"></span></time>
  </header>
  <div class="oc-main">
    <div class="oc-icon cat-${esc(o.category)}">${ICONS[o.category] || ICONS.sonstiges}</div>
    <div class="oc-text">
      <h3>${esc(o.title)}</h3>
      <p class="oc-from">für <strong>${esc(o.orderer)}</strong> · ${o.timer_kind === "kein" ? "ohne Timer" : o.timer_kind === "frist" ? "Frist" : `Limit ${Math.round(o.time_limit_sec / 60)} Min.`}</p>
      ${chips.length ? `<ul class="chips-list">${chips.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : ""}
      ${items.length ? `<ul class="shoplist">${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}
      ${o.note ? `<blockquote class="oc-note">${esc(o.note)}</blockquote>` : ""}
      ${o.photo_path ? `<button class="oc-photo" data-action="photo-view" data-id="${o.id}" aria-label="Foto ansehen"><img data-photo="${o.id}" alt="Foto der Lieferung"><span>📸 Foto</span></button>` : o.photo_required && o.status !== "abgeliefert" && o.status !== "storniert" ? `<span class="badge photo-req">📸 Foto beim Abliefern</span>` : ""}
      ${o.recurring_id ? `<span class="badge rec-badge">🔁 automatisch</span>` : ""}
      ${serverMode() ? V4.extrasHTML(o, readonly) + V8.orderExtraHTML(o, readonly) : ""}
    </div>
    ${(serverMode() && V4.timerAltHTML(o)) || timerHTML(o)}
  </div>
  ${trackerHTML(o)}
  ${actionsHTML(o, readonly)}`;
}

function cardClass(o) {
  return `card order-card prio-${o.priority} st-${o.status}`;
}

/** Karten per ID abgleichen: neue fliegen rein, alte fliegen raus, vorhandene werden nur bei Aenderung aktualisiert */
function syncCards(container, items) {
  const existing = new Map($$(":scope > [data-id]", container).map((el) => [el.dataset.id, el]));
  let i = 0;
  let prev = null;
  for (const o of items) {
    const key = String(o.id);
    const html = orderCardHTML(o);
    let el = existing.get(key);
    if (el && !el.classList.contains("leaving")) {
      existing.delete(key);
      if (el._html !== html) {
        el.innerHTML = html;
        el._html = html;
        el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
      }
      el.className = cardClass(o) + (el.classList.contains("flash") ? " flash" : "");
    } else {
      el = document.createElement("article");
      el.dataset.id = key;
      el.className = cardClass(o) + " enter";
      el.style.animationDelay = `${Math.min(i, 6) * 70}ms`;
      el.innerHTML = html;
      el._html = html;
      el.addEventListener("animationend", (e) => { if (e.animationName === "card-in") el.classList.remove("enter"); });
    }
    const ref = prev ? prev.nextSibling : container.firstChild;
    if (ref !== el) container.insertBefore(el, ref);
    prev = el;
    i++;
  }
  for (const el of existing.values()) {
    if (el.classList.contains("leaving")) continue;
    el.classList.add("leaving");
    el.style.height = el.offsetHeight + "px";
    setTimeout(() => el.remove(), 500);
  }
}

// ------------------------------------------------------------------ Live-Liste (beide Rollen)
function liveItems() {
  const prioRank = { sofort: 0, dringend: 1, normal: 2 };
  const due = (o) => (o.deadline ? new Date(o.deadline).getTime() : 9e15);
  const open = openOrders().filter(V4.groupOk).sort((a, b) => prioRank[a.priority] - prioRank[b.priority] || due(a) - due(b));
  if (state.role === "lieferant") {
    // abgelieferte, noch unbewertete Auftraege noch kurz anzeigen
    const waiting = unrated().filter(V4.groupOk).filter((o) => Date.now() - new Date(o.delivered_at) < 6 * 3600e3);
    return [...open, ...waiting];
  }
  return [...unrated().filter(V4.groupOk), ...open];
}

function skeleton(n = 2) {
  return Array.from({ length: n }, () => `<div class="card skeleton"><i></i><i></i><i></i></div>`).join("");
}

function mountLiveList(view) {
  const isL = state.role === "lieferant";
  view.innerHTML = `
    <section class="page">
      <div class="page-head">
        <div><p class="eyebrow">${isL ? "Lieferanten-Cockpit" : "Live-Tracking"}</p><h1>${isL ? "Deine Aufträge" : "Deine Bestellungen"}</h1></div>
        <div class="head-kpi" id="live-kpi"></div>
      </div>
      <div id="live-list" class="card-list">${state.loaded ? "" : skeleton()}</div>
      <div id="live-empty"></div>
    </section>`;
  updateLiveList(view);
}

function updateLiveList() {
  const list = $("#live-list");
  if (!list || !state.loaded) return;
  $$(".skeleton", list).forEach((s) => s.remove());
  const items = liveItems();
  syncCards(list, items);
  const empty = $("#live-empty");
  const isL = state.role === "lieferant";
  if (!items.length) {
    if (!empty.firstChild) {
      empty.innerHTML = isL
        ? `<div class="empty"><div class="empty-art chill">😎</div><h2>Keine Aufträge – der Lieferant macht Pause 😎</h2><p>${state.pauseLine}</p></div>`
        : `<div class="empty"><div class="empty-art bell">🛎️</div><h2>Keine offenen Aufträge</h2><p>Der Lieferant langweilt sich schon. Bestell doch was!</p><button class="btn btn-gold" data-action="tab" data-tab="bestellen">Jetzt bestellen</button></div>`;
    }
  } else empty.innerHTML = "";
  const s = computeStats(state.orders.values());
  $("#live-kpi").innerHTML = isL
    ? `${V3.pointsPillHTML()}<span class="mini-kpi"><b>${fmtNum(s.avg)}</b><small>Ø ⭐</small></span><span class="mini-kpi"><b>${s.streak}</b><small>Serie 🔥</small></span>`
    : `<span class="mini-kpi"><b>${openOrders().length}</b><small>offen</small></span>`;
}

// ------------------------------------------------------------------ Bestellformular (Auftraggeber)
function fieldHTML(f, v) {
  const k = esc(f.key);
  switch (f.type) {
    case "slider":
      return `<label class="field"><span class="f-label">${f.label} <b class="f-val" data-val="${k}">${v} · ${f.labels[v - 1]}</b></span>
        <input type="range" class="range" min="${f.min}" max="${f.max}" step="1" value="${v}" data-field="${k}" style="--fill:${((v - f.min) / (f.max - f.min)) * 100}%">
        <span class="range-ticks">${f.labels.map((l, i) => `<i class="${i + 1 === Number(v) ? "on" : ""}">${i + 1}</i>`).join("")}</span></label>`;
    case "choice":
      return `<div class="field"><span class="f-label">${f.label}</span><div class="seg-chips">${f.options.map((o) => `<button type="button" class="chip ${o === v ? "on" : ""}" data-action="choice" data-field="${k}" data-value="${esc(o)}">${esc(o)}</button>`).join("")}</div></div>`;
    case "multi":
      return `<div class="field"><span class="f-label">${f.label}</span><div class="seg-chips">${f.options.map((o) => `<button type="button" class="chip ${v.includes(o) ? "on" : ""}" data-action="multi" data-field="${k}" data-value="${esc(o)}">${esc(o)}</button>`).join("")}</div></div>`;
    case "toggle":
      return `<label class="field toggle-row"><span class="f-label">${f.label}</span><input type="checkbox" class="switch" data-field="${k}" ${v ? "checked" : ""}></label>`;
    case "stepper":
      return `<div class="field toggle-row"><span class="f-label">${f.label}</span><div class="stepper"><button type="button" data-action="step" data-field="${k}" data-d="-1" aria-label="weniger">−</button><b data-val="${k}">${v} ${f.unit}</b><button type="button" data-action="step" data-field="${k}" data-d="1" aria-label="mehr">+</button></div></div>`;
    case "textarea":
      return `<label class="field"><span class="f-label">${f.label}</span><textarea class="input" rows="3" data-field="${k}" placeholder="${esc(f.placeholder || "")}">${esc(v)}</textarea></label>`;
    case "number":
      return `<label class="field"><span class="f-label">${f.label}</span><input class="input" type="number" inputmode="decimal" min="0" data-field="${k}" value="${esc(v)}" placeholder="${esc(f.placeholder || "")}"></label>`;
    default:
      return `<label class="field"><span class="f-label">${f.label}${f.required ? " *" : ""}</span><input class="input" type="text" maxlength="60" data-field="${k}" value="${esc(v)}" placeholder="${esc(f.placeholder || "")}"></label>`;
  }
}

function detailsHTML() {
  const cat = CAT[state.form.cat];
  return `<div class="details-head"><span class="dh-icon cat-${cat.id}">${ICONS[cat.id]}</span><div><b>${cat.title}</b><small>${cat.hint}</small></div></div>
    ${cat.fields.map((f) => fieldHTML(f, state.form.details[f.key])).join("")}`;
}

function whoHTML() {
  const f = state.form;
  return state.settings.names.map((n) => `<button type="button" class="chip chip-lg ${n === f.orderer ? "on" : ""}" data-action="who" data-value="${esc(n)}"><span class="avatar">${esc(n.slice(0, 1))}</span>${esc(n)}</button>`).join("")
    + `<button type="button" class="chip chip-lg chip-add" data-action="add-name" aria-label="Name hinzufügen">＋</button>`;
}

function limitSec() {
  const f = state.form;
  if (f.custom) return Math.max(1, Math.min(240, Number(f.customMin) || 0)) * 60;
  return f.limit;
}

function previewHTML() {
  const f = state.form;
  const cat = CAT[f.cat];
  const title = titleFor(f.cat, f.details);
  const sum = summarize(f.cat, f.details);
  const prio = PRIORITIES.find((p) => p.id === f.prio);
  return `<div class="receipt">
    <div class="rc-top"><img src="icons/logo.svg" alt=""><div><b>LUCKY INDUSTRIES</b><small>Lieferschein · Vorschau</small></div></div>
    <div class="rc-row big"><span class="rc-ico cat-${cat.id}">${ICONS[cat.id]}</span><div><b>${esc(title)}</b><small>${esc(sum) || "Ganz nach Wunsch"}</small></div></div>
    <dl>
      <div><dt>Besteller</dt><dd>${esc(f.orderer)}</dd></div>
      ${serverMode() && f.startMode && f.startMode !== "jetzt" ? `<div><dt>Start</dt><dd>${V4.startLabel(f)}</dd></div>` : ""}
      <div><dt>Zeit</dt><dd>${serverMode() && f.timerKind ? V4.limitLabel(f, limitSec()) : `${Math.round(limitSec() / 60)} Min.`}</dd></div>
      <div><dt>Priorität</dt><dd class="p-${f.prio}">${prio.emoji} ${prio.label}</dd></div>
      ${f.note ? `<div class="full"><dt>Notiz</dt><dd>„${esc(f.note)}“</dd></div>` : ""}
    </dl>
    <div class="rc-barcode" aria-hidden="true"></div>
  </div>`;
}

function mountOrderForm(view) {
  if (!state.form) state.form = newForm();
  const f = state.form;
  if (serverMode()) V4.initForm(f);
  view.innerHTML = `
  <section class="page order-page">
    <div class="page-head"><div><p class="eyebrow">Neuer Auftrag</p><h1>Was darf's sein?</h1></div></div>
    <div class="order-grid">
      <form class="order-form" id="order-form" autocomplete="off" onsubmit="return false">
        <div class="step"><h3><span class="num">1</span>Auftrag wählen</h3>
          <div class="cat-grid">${CATEGORIES.map((c) => `<button type="button" class="cat-tile ${c.id === f.cat ? "on" : ""}" data-action="cat" data-value="${c.id}">
            <span class="ct-icon cat-${c.id}">${ICONS[c.id]}</span><span class="ct-title">${c.title}</span></button>`).join("")}</div></div>
        <div class="step"><h3><span class="num">2</span>Details &amp; Wünsche</h3>
          <div id="details" class="details">${detailsHTML()}</div>
          <label class="field"><span class="f-label">Notiz / eigener Text</span><textarea class="input" rows="2" maxlength="300" id="note" placeholder="z. B. In die blaue Tasse, bitte 💙">${esc(f.note)}</textarea></label>
        </div>
        ${serverMode() ? V4.startStepHTML() : ""}
        ${(() => {
          const chips = `<div class="seg-chips" id="limits">${[5, 10, 15, 30].map((m) => `<button type="button" class="chip chip-lg ${!f.custom && f.limit === m * 60 ? "on" : ""}" data-action="limit" data-value="${m}">${m} Min.</button>`).join("")}
            <button type="button" class="chip chip-lg ${f.custom ? "on" : ""}" data-action="limit" data-value="custom">⏱ Eigene</button></div>
          <label class="field custom-limit" ${f.custom ? "" : "hidden"}><span class="f-label">Eigene Zeit in Minuten</span><input class="input" type="number" min="1" max="240" inputmode="numeric" id="custom-min" value="${esc(f.customMin)}" placeholder="z. B. 45"></label>`;
          return serverMode() ? V4.timeStepHTML(chips) : `<div class="step"><h3><span class="num">3</span>Zeitlimit</h3>${chips}</div>`;
        })()}
        <div class="step"><h3><span class="num">4</span>Priorität</h3>
          <div class="prio-seg" id="prio">${PRIORITIES.map((p) => `<button type="button" class="prio-btn p-${p.id} ${p.id === f.prio ? "on" : ""}" data-action="prio" data-value="${p.id}"><span>${p.emoji}</span>${p.label}</button>`).join("")}</div>
        </div>
        ${serverMode() ? V4.moreStepsHTML() + V3.extraStepsHTML() : ""}
      </form>
      <aside class="order-side">
        <div id="preview">${previewHTML()}</div>
        <button class="btn btn-gold btn-xl btn-shine send-btn" data-action="send" id="send-btn"><span class="sb-label">Auftrag senden</span><span class="sb-icon">${UI.box}</span></button>
        <p class="side-hint">Der Lieferant bekommt sofort eine Push-Nachricht.</p>
      </aside>
    </div>
  </section>`;
  if (serverMode()) V4.afterFormMount();
}

function refreshPreview() {
  const p = $("#preview");
  if (p) p.innerHTML = previewHTML();
}

async function sendOrder(btn) {
  const f = state.form;
  if (f.cat === "sonstiges" && !f.details.titel?.trim()) {
    toast("Was soll geliefert werden?", "Bitte bei „Sonstiges“ kurz beschreiben, was du möchtest.", { tone: "red", icon: "✍️" });
    $('[data-field="titel"]')?.focus();
    return;
  }
  if (f.custom && !(Number(f.customMin) > 0)) {
    toast("Zeitlimit fehlt", "Bitte eine eigene Zeit in Minuten eingeben.", { tone: "red", icon: "⏱" });
    $("#custom-min")?.focus();
    return;
  }
  const cat = CAT[f.cat];
  const order = {
    category: f.cat,
    title: titleFor(f.cat, f.details),
    icon: cat.emoji,
    orderer: myOrderer(),
    details: f.details,
    summary: summarize(f.cat, f.details),
    note: f.note.trim() || null,
    time_limit_sec: limitSec(),
    priority: f.prio,
  };
  if (serverMode()) {
    const err = V4.validate(f, limitSec());
    if (err) return toast("Bitte prüfen", err, { tone: "red", icon: "📅" });
    Object.assign(order, V4.orderExtras(f, limitSec()));
  }
  if (serverMode() && (await V3.beforeSend(order, f, btn)) === false) return;
  btn.disabled = true;
  btn.classList.add("sending");
  try {
    const saved = await backend.createOrder(order);
    state.orders.set(saved.id, saved);
    LS.set("me", f.orderer);
    state.me = f.orderer;
    if (!f.custom) LS.set("lastLimit", f.limit);
    btn.classList.remove("sending");
    btn.classList.add("sent");
    btn.querySelector(".sb-label").textContent = "Gesendet!";
    play("neu", state.sound);
    vibrate(30);
    flyBox(btn);
    backend.notify("new", saved);
    setTimeout(() => {
      V3.closeOrderModal();
      state.form = newForm();
      setTab("aktiv");
      toast(`${orderNo(saved.id)} ist raus!`, `${saved.icon} ${saved.title} – der Lieferant wird benachrichtigt.`, { icon: "🚀", tone: "gold" });
    }, 900);
  } catch (e) {
    btn.disabled = false;
    btn.classList.remove("sending");
    toast("Senden fehlgeschlagen", e.message, { tone: "red", icon: "⚠️" });
  }
}

function flyBox(from) {
  const tab = $('#tabs [data-tab="aktiv"]');
  if (!tab) return;
  const a = from.getBoundingClientRect();
  const b = tab.getBoundingClientRect();
  const el = document.createElement("div");
  el.className = "fly-box";
  el.innerHTML = UI.box;
  el.style.left = a.left + a.width / 2 - 20 + "px";
  el.style.top = a.top + a.height / 2 - 20 + "px";
  el.style.setProperty("--dx", b.left + b.width / 2 - (a.left + a.width / 2) + "px");
  el.style.setProperty("--dy", b.top + b.height / 2 - (a.top + a.height / 2) + "px");
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 900);
}

// ------------------------------------------------------------------ Verlauf
function historyRowHTML(o) {
  const dur = duration(o);
  const timing = o.status === "abgeliefert"
    ? `<span class="badge ${onTime(o) ? "ok" : "late"}">${onTime(o) ? "pünktlich" : "zu spät"} · ${durText(dur)}</span>` : "";
  return `<li class="hist-row st-${o.status}" data-action="open-order" data-id="${o.id}" tabindex="0">
    <span class="h-icon cat-${esc(o.category)}">${ICONS[o.category] || ICONS.sonstiges}</span>
    <div class="h-main"><b>${esc(o.title)}</b><small>${orderNo(o.id)} · ${esc(o.orderer)} · ${fmtTime(o.created_at)}</small>${o.summary ? `<small class="h-sum">${esc(o.summary)}</small>` : ""}</div>
    <div class="h-side">${statusBadge(o.status)}${timing}${o.rating != null ? starsHTML(o.rating, "sm") : ""}</div>
  </li>`;
}

function mountHistory(view) {
  view.innerHTML = `<section class="page">
    <div class="page-head"><div><p class="eyebrow">Archiv</p><h1>Verlauf</h1></div><div class="head-kpi" id="hist-count"></div></div>
    <div class="filters">
      <div class="seg-chips" id="hist-filter">${[["alle", "Alle"], ["offen", "Offen"], ["geliefert", "Geliefert"], ["storniert", "Storniert"]].map(([id, l]) => `<button class="chip ${state.histFilter === id ? "on" : ""}" data-action="hfilter" data-value="${id}">${l}</button>`).join("")}</div>
      <select class="input select" id="hist-person" aria-label="Person"><option value="alle">Alle Personen</option></select>
    </div>
    <div id="hist-list">${state.loaded ? "" : skeleton(3)}</div>
  </section>`;
  updateHistory();
}

function updateHistory() {
  const list = $("#hist-list");
  if (!list || !state.loaded) return;
  const sel = $("#hist-person");
  const people = [...new Set([...state.settings.names, ...ordersArr().map((o) => o.orderer)])];
  sel.innerHTML = `<option value="alle">Alle Personen</option>` + people.map((p) => `<option ${p === state.histPerson ? "selected" : ""}>${esc(p)}</option>`).join("");
  let items = ordersArr();
  if (state.histFilter === "offen") items = items.filter((o) => OPEN.includes(o.status));
  if (state.histFilter === "geliefert") items = items.filter((o) => o.status === "abgeliefert");
  if (state.histFilter === "storniert") items = items.filter((o) => o.status === "storniert");
  if (state.histPerson !== "alle") items = items.filter((o) => o.orderer === state.histPerson);
  items = items.filter((o) => o.status !== "geplant" && V4.groupOk(o));
  $("#hist-count").innerHTML = `<span class="mini-kpi"><b>${items.length}</b><small>Aufträge</small></span>`;
  if (!items.length) {
    list.innerHTML = `<div class="empty"><div class="empty-art">📜</div><h2>Noch keine Geschichte geschrieben</h2><p>Der erste Auftrag wird legendär.</p></div>`;
    return;
  }
  const groups = [];
  for (const o of items) {
    const label = dayLabel(o.created_at);
    if (!groups.length || groups.at(-1).label !== label) groups.push({ label, items: [] });
    groups.at(-1).items.push(o);
  }
  list.innerHTML = groups.map((g) => `<h4 class="day-head">${g.label}<small>${g.items.length}</small></h4><ul class="hist-list">${g.items.map(historyRowHTML).join("")}</ul>`).join("");
}

// ------------------------------------------------------------------ Statistik
let lastStatsKey = "";
function mountStats(view) {
  lastStatsKey = "";
  view.innerHTML = `<section class="page"><div class="page-head"><div><p class="eyebrow">Leistungsbilanz</p><h1>${state.role === "lieferant" ? "Deine Statistik" : "Der Lieferant"}</h1></div></div><div id="stats-body">${state.loaded ? "" : skeleton(2)}</div></section>`;
  updateStats();
}

function updateStats() {
  const body = $("#stats-body");
  if (!body || !state.loaded) return;
  const s = allStats();
  const ts = s.tipStats;
  const key = JSON.stringify([s.deliveredCount, s.ratedCount, s.avg, s.streak, s.openCount, ts.total, ts.received, ts.count, state.tipChart, state.reports.length, state.reports[0]?.id]);
  if (key === lastStatsKey) return;
  lastStatsKey = key;
  if (!s.deliveredCount) {
    body.innerHTML = `${V9.statsHTML()}${V3.reportsCardHTML()}<div class="empty"><div class="empty-art">🏆</div><h2>Noch keine Lieferungen</h2><p>Die Statistik wartet auf ihren ersten Helden.</p></div>${serverMode() && ts.count ? tipStatsHTML(ts) : ""}${badgesHTML(s)}`;
    return;
  }
  const pct = Math.round((s.onTimeCount / s.deliveredCount) * 100);
  const maxDay = Math.max(1, ...s.days.map((d) => d.count));
  const people = Object.entries(s.byPerson).sort((a, b) => b[1].count - a[1].count);
  body.innerHTML = `
  ${V9.statsHTML()}
  ${V3.reportsCardHTML()}
  ${V3.recordsCardHTML()}
  <div class="stats-grid">
    <div class="card hero-stat">
      <p class="eyebrow">Durchschnittsbewertung</p>
      <div class="hero-num"><b data-count="${s.avg ?? 0}" data-dec="1">${fmtNum(s.avg)}</b><span>/ 5</span></div>
      ${starsHTML(Math.round(s.avg || 0), "lg")}
      <p class="muted">aus ${s.ratedCount} ${s.ratedCount === 1 ? "Bewertung" : "Bewertungen"}</p>
    </div>
    <div class="kpis">
      <div class="card kpi"><small>Lieferungen</small><b data-count="${s.deliveredCount}">${s.deliveredCount}</b></div>
      <div class="card kpi"><small>Pünktlich</small><b>${pct}&thinsp;%</b></div>
      <div class="card kpi fire"><small>Aktuelle Serie</small><b>${s.streak} 🔥</b></div>
      <div class="card kpi"><small>Beste Serie</small><b>${s.bestStreak}</b></div>
      <div class="card kpi"><small>Ø Lieferzeit</small><b class="sm">${durText(s.avgDuration)}</b></div>
      <div class="card kpi"><small>Rekord</small><b class="sm">${durText(s.fastest)}</b></div>
    </div>
    <div class="card">
      <h3 class="card-title">Pünktlich vs. zu spät</h3>
      <div class="split-bar" role="img" aria-label="${s.onTimeCount} pünktlich, ${s.lateCount} zu spät">${pct ? `<i class="ok" style="--w:${pct}%"></i>` : ""}${pct < 100 ? `<i class="late" style="--w:${100 - pct}%"></i>` : ""}</div>
      <div class="legend"><span><i class="dot ok"></i>Pünktlich <b>${s.onTimeCount}</b></span><span><i class="dot late"></i>Zu spät <b>${s.lateCount}</b></span></div>
    </div>
    <div class="card">
      <h3 class="card-title">Letzte 7 Tage</h3>
      <div class="week">${s.days.map((d) => `<div class="wk-col" title="${d.count} Lieferungen"><span class="wk-n">${d.count || ""}</span><i style="--h:${(d.count / maxDay) * 100}%"></i><small>${d.date.toLocaleDateString("de-DE", { weekday: "short" }).slice(0, 2)}</small></div>`).join("")}</div>
    </div>
    <div class="card">
      <h3 class="card-title">Kundschaft</h3>
      <ul class="people">${people.map(([n, p]) => `<li><span class="avatar">${esc(n.slice(0, 1))}</span><b>${esc(n)}</b><span class="muted">${p.count}×</span>${p.rated ? `<span class="pp-avg">Ø ${fmtNum(p.sum / p.rated)} ⭐</span>` : ""}</li>`).join("")}</ul>
    </div>
    ${serverMode() ? tipStatsHTML(ts) : ""}
  </div>
  ${badgesHTML(s)}`;
  countUp(body);
}

function allStats() {
  const s = computeStats(state.orders.values());
  s.tipStats = computeTipStats(myTips());
  if (serverMode()) s.achievements = [...s.achievements, ...s.tipStats.achievements];
  return s;
}

function tipStatsHTML(ts) {
  const rows = state.tipChart === "monat" ? ts.months : ts.weeks;
  const max = Math.max(1, ...rows.map((r) => r.cents));
  return `<div class="card tip-stats">
    <h3 class="card-title">${UI.coin} Trinkgeld
      <span class="seg-mini">${[["woche", "Woche"], ["monat", "Monat"]].map(([id, l]) => `<button class="chip chip-sm ${state.tipChart === id ? "on" : ""}" data-action="tchart" data-value="${id}">${l}</button>`).join("")}</span></h3>
    <div class="tip-bars">${rows.map((r) => `<div class="tb-col" title="${esc(r.label)}: ${euro(r.cents)}"><span class="tb-n">${r.cents ? euro(r.cents).replace(",00", "") : ""}</span><i style="--h:${(r.cents / max) * 100}%"></i><small>${esc(r.short)}</small></div>`).join("")}</div>
    <div class="tip-facts">
      <div><small>Gesamt</small><b>${euro(ts.total)}</b></div>
      <div><small>Bester Tag</small><b>${ts.bestDay ? euro(ts.bestDay.cents) : "–"}</b>${ts.bestDay ? `<span>${ts.bestDay.date.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" })}</span>` : ""}</div>
      <div><small>Größtes Trinkgeld</small><b>${ts.biggest ? euro(ts.biggest.amount_cents) : "–"}</b>${ts.biggest ? `<span>von ${esc(ts.biggest.from_name)}</span>` : ""}</div>
    </div>
  </div>`;
}

function badgesHTML(s) {
  const n = s.achievements.filter((a) => a.unlocked).length;
  return `<div class="card badges-card"><h3 class="card-title">Abzeichen <small>${n} / ${s.achievements.length}</small></h3>
    <div class="badges">${s.achievements.map((a) => `<div class="ach ${a.unlocked ? "unlocked" : ""}" title="${esc(a.desc)}">
      <span class="ach-emoji">${a.emoji}</span><b>${a.title}</b><small>${a.desc}</small>
      ${a.unlocked ? `<span class="ach-check">✓</span>` : `<span class="ach-prog"><i style="--w:${(a.cur / a.goal) * 100}%"></i></span><small class="ach-num">${a.fmt === "euro" ? `${euro(a.cur)} / ${euro(a.goal)}` : `${a.cur}/${a.goal}`}</small>`}
    </div>`).join("")}</div></div>`;
}

function countUp(root) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const el of $$("[data-count]", root)) {
    const target = Number(el.dataset.count);
    const dec = Number(el.dataset.dec || 0);
    const t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / 900);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmtNum(target * e, dec);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}


// ------------------------------------------------------------------ Trinkgeld / Kassenbuch
function ledgerRowHTML(t) {
  const st = tipStatus(t);
  const isL = state.role === "lieferant";
  const mine = isL && myProfile() && t.to_profile_id === myProfile().id;
  const d = new Date(t.created_at);
  return `<li class="lg-row st-${st}" data-tip="${t.id}">
    <span class="lg-date"><b>${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}</b><small>${fmtTime(t.created_at)}</small></span>
    <span class="lg-what">
      <b>${t.order_id ? `<button class="lg-order" data-action="open-order" data-id="${t.order_id}">${orderNo(t.order_id)}</button>` : "—"} <span class="lg-flow">${esc(t.from_name)} → ${esc(t.to_name)}</span></b>
      ${t.note ? `<small class="lg-note">„${esc(t.note)}“</small>` : ""}
      ${st === "teilweise" ? `<small class="lg-part">${euro(t.paid_cents)} von ${euro(t.amount_cents)} erhalten</small>` : ""}
    </span>
    <span class="lg-amt">${euro(t.amount_cents)}</span>
    <span class="lg-stamp stamp-${st}">${{ offen: "Offen", teilweise: "Teilweise", ausgezahlt: "Erhalten" }[st]}</span>
    ${mine && st !== "ausgezahlt" ? `<button class="btn btn-primary btn-xs lg-btn" data-action="tip-receive" data-id="${t.id}">In bar erhalten ✅</button>` : ""}
  </li>`;
}

function mountTips(view) {
  const isL = state.role === "lieferant";
  view.innerHTML = `<section class="page tips-page">
    <div class="page-head"><div><p class="eyebrow">Kassenbuch</p><h1>Trinkgeld</h1></div>
      ${isL ? "" : `<button class="btn btn-gold" data-action="tip-later">💰 Trinkgeld geben</button>`}</div>
    <div class="cash-banner"><span class="cb-icon">💵</span><div><b>Nur zum Mitschreiben – das Geld gibt es in bar.</b><small>Hier wird kein echtes Geld überwiesen. Die App merkt sich nur, was versprochen und was schon bar übergeben wurde.</small></div></div>
    <div id="tips-top"></div>
    <div class="card ledger">
      <div class="lg-head"><div><b>KASSENBUCH</b><small>Lucky Industries · Trinkgeld</small></div>
        <div class="seg-chips lg-filter">${[["alle", "Alle"], ["offen", "Offen"], ["ausgezahlt", "Erhalten"]].map(([id, l]) => `<button class="chip chip-sm ${state.tipFilter === id ? "on" : ""}" data-action="tfilter" data-value="${id}">${l}</button>`).join("")}</div>
      </div>
      <ul class="lg-list" id="tips-list">${state.loaded ? "" : skeleton(1)}</ul>
      <div class="lg-foot" id="tips-foot"></div>
    </div>
  </section>`;
  updateTips();
}

function updateTips() {
  const list = $("#tips-list");
  if (!list || !state.loaded) return;
  const isL = state.role === "lieferant";
  const tips = myTips();
  const s = computeTipStats(tips);
  const top = $("#tips-top");
  if (isL) {
    top.innerHTML = `<div class="tip-tiles">
      <div class="card tip-tile open"><small>Offen</small><b>${euro(s.open)}</b><span>versprochen, noch nicht bar</span></div>
      <div class="card tip-tile got"><small>Bekommen</small><b>${euro(s.received)}</b><span>schon in bar erhalten</span></div>
      <div class="card tip-tile total"><small>Gesamt verdient</small><b>${euro(s.total)}</b><span>${s.count} ${s.count === 1 ? "Trinkgeld" : "Trinkgelder"}</span></div>
    </div>
    ${s.open ? `<div class="tip-actions"><button class="btn btn-primary" data-action="tip-all">Alle offenen als erhalten markieren ✅</button><button class="btn btn-ghost" data-action="tip-cash">Bar-Betrag eintragen…</button></div>` : ""}`;
  } else {
    const byTo = {};
    for (const t of tips) (byTo[t.to_name] ||= []).push(t);
    const names = Object.keys(byTo);
    top.innerHTML = names.length ? `<div class="tip-tiles">${names.map((n) => {
      const x = computeTipStats(byTo[n]);
      return `<div class="card tip-tile ${x.open ? "open" : "got"}"><small>${esc(n)} · noch offen</small><b>${euro(x.open)}</b><span>bekommen ${euro(x.received)} von ${euro(x.total)}</span></div>`;
    }).join("")}</div>` : "";
  }
  let rows = tips;
  if (state.tipFilter === "offen") rows = rows.filter((t) => tipStatus(t) !== "ausgezahlt");
  if (state.tipFilter === "ausgezahlt") rows = rows.filter((t) => tipStatus(t) === "ausgezahlt");
  list.innerHTML = rows.length ? rows.map(ledgerRowHTML).join("")
    : `<li class="empty lg-empty"><div class="empty-art">🪙</div><h2>${tips.length ? "Nichts in diesem Filter" : "Noch kein Trinkgeld"}</h2><p>${isL ? "Pünktlich liefern, Sterne sammeln – das Sparschwein wartet." : "Nach einer guten Lieferung kannst du beim Bewerten Trinkgeld geben."}</p></li>`;
  $("#tips-foot").innerHTML = tips.length ? `<span>Summe offen <b>${euro(s.open)}</b></span><span>Erhalten <b>${euro(s.received)}</b></span><span>Gesamt <b>${euro(s.total)}</b></span>` : "";
}

function showTipDialog(orderId = null) {
  const delivered = ordersArr().filter((o) => o.status === "abgeliefert").slice(0, 25);
  if (!delivered.length) return toast("Noch keine Lieferung", "Trinkgeld gibt es nach dem Abliefern.", { icon: "📦" });
  let sel = orderId ? Number(orderId) : delivered[0].id;
  const key = "dlg";
  delete state.drafts["tip:" + key];
  const m = openModal(`<div class="tip-dialog">
    <div class="td-coin">€</div>
    <h2>Trinkgeld geben</h2>
    <p class="muted">Für welche Lieferung?</p>
    <div class="td-orders">${delivered.map((o) => `<button type="button" class="td-order ${o.id === sel ? "on" : ""}" data-oid="${o.id}"><span class="h-icon cat-${esc(o.category)}">${ICONS[o.category] || ICONS.sonstiges}</span><span><b>${esc(o.title)}</b><small>${orderNo(o.id)} · ${esc(o.orderer)} · ${fmtDate(o.delivered_at)}</small></span></button>`).join("")}</div>
    ${tipPickerHTML(key)}
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="td-go">💰 Trinkgeld geben</button></div>
  </div>`, { cls: "tip-modal" });
  $$(".td-order", m).forEach((b) => (b.onclick = () => { sel = Number(b.dataset.oid); $$(".td-order", m).forEach((x) => x.classList.toggle("on", x === b)); }));
  $(".td-order.on", m)?.scrollIntoView({ block: "nearest" });
  $("#td-go", m).onclick = async (e) => {
    const btn = e.currentTarget;
    if (!tipDraftCents(key)) return toast("Betrag wählen", "Bitte einen Betrag antippen oder eingeben.", { tone: "red", icon: "💰" });
    btn.disabled = true;
    try {
      const tip = await giveTip(sel, key);
      const r = btn.getBoundingClientRect();
      coins({ x: r.left + r.width / 2, y: r.top });
      play("kasse", state.sound);
      closeModal(m);
      toast(`${euro(tip.amount_cents)} Trinkgeld vergeben`, `${orderNo(sel)} – ${tip.to_name} wird benachrichtigt.`, { icon: "💰", tone: "green" });
      updateView();
    } catch (err) {
      btn.disabled = false;
      toast("Trinkgeld nicht gespeichert", err.message, { tone: "red", icon: "⚠️" });
    }
  };
}

function showCashDialog() {
  const tips = myTips().filter((t) => tipStatus(t) !== "ausgezahlt");
  const givers = [...new Set(tips.map((t) => t.from_name))];
  const total = tips.reduce((a, t) => a + openCents(t), 0);
  const m = openModal(`<div class="cash-dialog">
    <div class="td-coin">💵</div>
    <h2>Bar-Betrag eintragen</h2>
    <p class="muted">Z. B. „Mama hat mir 5 € gegeben“. Der Betrag wird von den offenen Trinkgeldern abgezogen – älteste zuerst.</p>
    <label class="field"><span class="f-label">Von wem?</span><select class="input select" id="cd-from"><option value="">Egal / alle</option>${givers.map((g) => `<option>${esc(g)}</option>`).join("")}</select></label>
    <label class="field"><span class="f-label">Betrag <b class="f-val" id="cd-max">max. ${euro(total)}</b></span><input class="input" id="cd-amt" inputmode="decimal" placeholder="z. B. 5"></label>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="cd-go">Eintragen ✅</button></div>
  </div>`, { cls: "small" });
  const from = $("#cd-from", m);
  from.onchange = () => {
    const max = tips.filter((t) => !from.value || t.from_name === from.value).reduce((a, t) => a + openCents(t), 0);
    $("#cd-max", m).textContent = "max. " + euro(max);
  };
  setTimeout(() => $("#cd-amt", m).focus(), 60);
  $("#cd-go", m).onclick = async (e) => {
    const btn = e.currentTarget;
    const cents = parseEuro($("#cd-amt", m).value);
    if (!cents) return toast("Betrag prüfen", "Bitte einen Betrag wie 5 oder 2,50 eingeben.", { tone: "red", icon: "💵" });
    btn.disabled = true;
    try {
      const r = await backend.rpc("tip_cash", { p_token: state.session.token, p_amount_cents: cents, p_from_name: from.value || null });
      closeModal(m);
      await reloadTips();
      coins({ count: 18 });
      play("kasse", state.sound);
      toast(`${euro(cents)} als erhalten eingetragen`, `${r.tips} ${r.tips === 1 ? "Trinkgeld" : "Trinkgelder"} aktualisiert.`, { icon: "✅", tone: "green" });
    } catch (err) {
      btn.disabled = false;
      toast("Nicht eingetragen", err.message, { tone: "red", icon: "⚠️" });
    }
  };
}

async function reloadTips() {
  if (!serverMode()) return;
  try {
    const list = await backend.listTips();
    state.tips = new Map(list.map((t) => [t.id, t]));
    updateView();
  } catch (e) { console.warn(e); }
}

function applyTip(t) {
  const prev = state.tips.get(t.id);
  state.tips.set(t.id, t);
  if (!prev && state.loaded && state.role === "lieferant" && myProfile() && t.to_profile_id === myProfile().id) {
    coins();
    confetti({ count: 70 });
    play("kasse", state.sound);
    vibrate([60, 40, 60]);
    toast(`💰 ${t.from_name} hat dir ${euro(t.amount_cents)} Trinkgeld gegeben!`, (t.note ? `„${t.note}“ – ` : "") + "Nur zum Mitschreiben, das Geld gibt es in bar.", { icon: "🪙", tone: "gold", timeout: 9000, action: state.tab !== "trinkgeld" ? { label: "Ansehen", fn: () => setTab("trinkgeld") } : null });
    checkNewAchievements();
  } else if (prev && state.role === "auftraggeber" && tipStatus(prev) !== "ausgezahlt" && tipStatus(t) === "ausgezahlt") {
    toast("Trinkgeld als erhalten markiert", `${t.to_name} hat ${euro(t.amount_cents)}${t.order_id ? ` (${orderNo(t.order_id)})` : ""} in bar bekommen ✅`, { icon: "💵", tone: "green" });
  }
  updateView();
}

// ------------------------------------------------------------------ Profile & verknuepfte Geraete
function saveSession(sess) {
  state.session = sess;
  backend.token = sess?.token || null;
  if (sess) {
    LS.set("session", JSON.stringify(sess));
    state.role = sess.profile.role;
    LS.set("role", state.role);
    state.device = sess.device.name;
    LS.set("device", state.device);
  } else LS.del("session");
}

/** Beim Start: Geraet beim Server melden. Ergebnis: "ok" | "removed" | "offline" | "none" */
let helloRunning = null;
function helloSession() {
  helloRunning ||= helloSessionNow().finally(() => { helloRunning = null; });
  return helloRunning;
}
async function helloSessionNow() {
  if (!serverMode() || !state.session?.token) return "none";
  const token = state.session.token;
  backend.token = token;
  try {
    const r = await backend.rpc("device_hello", { p_token: token });
    saveSession({ ...r, token });
    return "ok";
  } catch (e) {
    if (e.code === "28000") {
      saveSession(null);
      toast("Dieses Gerät wurde entfernt", "Es ist nicht mehr mit einem Profil verknüpft. Bitte neu einrichten.", { tone: "red", icon: "🔗", timeout: 9000 });
      return "removed";
    }
    return "offline";
  }
}

function linkUrl(code) {
  return `${location.origin}${location.pathname}?link=${code}`;
}

let qrLib = null;
async function qrSVG(text) {
  try {
    qrLib ||= await import("https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm");
    const make = qrLib.default || qrLib;
    const qr = make(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return `<svg viewBox="-2 -2 ${n + 4} ${n + 4}" class="qr-svg" role="img" aria-label="QR-Code zum Verknüpfen"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" rx="2" fill="#fff8e6"/><path d="${d}" fill="#0a0a0f"/></svg>`;
  } catch {
    return `<div class="qr-fallback">QR-Code konnte nicht geladen werden – bitte den Code eintippen.</div>`;
  }
}

function showAccountSetup({ step = "welcome", code = "" } = {}) {
  const legacy = state.role && !state.session;
  const m = openModal(`<div class="acct" id="acct"></div>`, { cls: "onboard-modal", dismissable: false });
  const box = $("#acct", m);
  let role = state.role || null;

  const go = (st, extra = {}) => {
    box.classList.remove("acct-swap"); void box.offsetWidth; box.classList.add("acct-swap");
    if (st === "welcome") {
      box.innerHTML = V7.welcomeHTML({ legacy });
    } else if (st === "found") {
      V7.foundStep(box, { finish });
    } else if (st === "join") {
      V7.joinStep(box, { finish, code: extra.code || "" });
      return;
    } else if (st === "create") {
      const existing = state.profiles.map((p) => `${p.role === "lieferant" ? "🛵" : "👑"} ${esc(p.name)}`).join(" · ");
      box.innerHTML = `<div class="acct-form">
        <button class="link-back" data-go="welcome">← Zurück</button>
        <h2>Neues Profil</h2>
        <p class="muted">Ein Profil pro Person. Weitere Geräte verbindest du danach mit einem Code.</p>
        ${existing ? `<p class="acct-existing">Schon vorhanden: ${existing}<br><button class="link-btn" data-go="connect">→ Lieber mit einem davon verbinden</button></p>` : ""}
        <div class="role-cards">
          <button class="role-card ${role === "auftraggeber" ? "sel" : ""}" data-role="auftraggeber"><span class="rc-emoji">👑</span><b>Auftraggeber</b><small>bestellt & bewertet</small></button>
          <button class="role-card ${role === "lieferant" ? "sel" : ""}" data-role="lieferant"><span class="rc-emoji">🛵</span><b>Lieferant</b><small>liefert aus</small></button>
        </div>
        <label class="field"><span class="f-label">Name</span><input class="input" id="ac-name" maxlength="30" placeholder="${role === "lieferant" ? "z. B. Oskar" : "z. B. Mama"}" value="${esc(extra.name || (role === "auftraggeber" && legacy ? state.me || "" : ""))}"></label>
        <label class="field"><span class="f-label">Dieses Gerät heißt</span><input class="input" id="ac-dev" maxlength="40" value="${esc(state.device)}"></label>
        <button class="btn btn-gold btn-lg acct-go" id="ac-create" ${role ? "" : "disabled"}>Profil erstellen</button>
      </div>`;
      $$("[data-role]", box).forEach((b) => (b.onclick = () => {
        role = b.dataset.role;
        $$("[data-role]", box).forEach((x) => x.classList.toggle("sel", x === b));
        $("#ac-name", box).placeholder = role === "lieferant" ? "z. B. Oskar" : "z. B. Mama";
        $("#ac-create", box).disabled = false;
      }));
      $("#ac-create", box).onclick = async (e) => {
        const btn = e.currentTarget;
        const name = $("#ac-name", box).value.trim();
        if (!name) { $("#ac-name", box).focus(); return toast("Name fehlt", "Wie heißt die Person?", { tone: "red", icon: "✍️" }); }
        let pin = null;
        if (role === "auftraggeber" && state.settings.pinHash) {
          const p = await pinDialog("Eltern-PIN", "Für ein Auftraggeber-Profil");
          if (!p) return;
          pin = await pinHash(p);
        }
        btn.disabled = true; btn.classList.add("loading");
        try {
          const r = await backend.rpc("profile_create", { p_name: name, p_role: role, p_device_name: $("#ac-dev", box).value, p_kind: deviceKind(), p_pin_hash: pin, p_invite: extra.invite || null });
          await finish(r, `Profil „${r.profile.name}“ erstellt!`);
        } catch (err) {
          btn.disabled = false; btn.classList.remove("loading");
          toast("Profil nicht erstellt", err.message, { tone: "red", icon: "⚠️", timeout: 9000 });
        }
      };
    } else if (st === "connect") {
      const canScan = "BarcodeDetector" in window && navigator.mediaDevices?.getUserMedia;
      box.innerHTML = `<div class="acct-form">
        <button class="link-back" data-go="welcome">← Zurück</button>
        <div class="ps-bell link-bell">${UI.link}</div>
        <h2>Mit Profil verbinden</h2>
        <p class="muted">Auf einem schon verknüpften Gerät: <b>Mehr → Gerät verknüpfen</b>. Dort steht ein 6-stelliger Code (10 Minuten gültig).</p>
        <input class="input code-input" id="ac-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" value="${esc(code)}">
        ${canScan ? `<button class="btn btn-ghost" id="ac-scan">${UI.qr} QR-Code scannen</button><video id="ac-video" class="scan-video" playsinline muted hidden></video>` : ""}
        <label class="field"><span class="f-label">Dieses Gerät heißt</span><input class="input" id="ac-dev" maxlength="40" value="${esc(state.device)}"></label>
        <button class="btn btn-gold btn-lg acct-go" id="ac-connect">🔗 Verbinden</button>
      </div>`;
      const inp = $("#ac-code", box);
      setTimeout(() => inp.focus(), 80);
      inp.oninput = () => { const v = inp.value.replace(/\D/g, "").slice(0, 6); inp.value = v.length > 3 ? v.slice(0, 3) + " " + v.slice(3) : v; };
      inp.oninput();
      inp.onkeydown = (e) => { if (e.key === "Enter") $("#ac-connect", box).click(); };
      $("#ac-connect", box).onclick = async (e) => {
        const btn = e.currentTarget;
        const c = inp.value.replace(/\D/g, "");
        if (c.length !== 6) { box.querySelector(".code-input").classList.add("shake"); setTimeout(() => inp.classList.remove("shake"), 500); return; }
        btn.disabled = true; btn.classList.add("loading");
        try {
          const r = await backend.rpc("link_redeem", { p_code: c, p_device_name: $("#ac-dev", box).value, p_kind: deviceKind() });
          await finish(r, `Verbunden mit „${r.profile.name}“!`);
        } catch (err) {
          btn.disabled = false; btn.classList.remove("loading");
          inp.classList.add("shake"); setTimeout(() => inp.classList.remove("shake"), 500);
          toast("Verbinden fehlgeschlagen", err.message, { tone: "red", icon: "🔗", timeout: 8000 });
        }
      };
      if (canScan) $("#ac-scan", box).onclick = () => scanQR($("#ac-video", box), (val) => {
        const c = (String(val).match(/link=(\d{6})/) || String(val).match(/^(\d{6})$/) || [])[1];
        if (c) { inp.value = c; inp.oninput(); $("#ac-connect", box).click(); }
      });
    }
    $$("[data-go]", box).forEach((b) => (b.onclick = () => go(b.dataset.go)));
  };
  goStep = go;

  const finish = async (r, msg) => {
    saveSession(r);
    // jetzt gehoert das Geraet zu einer Familie: deren Einstellungen und Mitglieder laden
    try {
      state.settings = await backend.getSettings();
      state.profiles = await backend.listProfiles();
    } catch {}
    if (state.role === "auftraggeber") {
      state.me = r.profile.name; LS.set("me", r.profile.name);
      if (!state.settings.names.includes(r.profile.name)) state.settings = { ...state.settings, names: [...state.settings.names, r.profile.name] };
    }
    closeModal(m);
    confetti({ count: 110 });
    play("geliefert", state.sound);
    toast(msg, `${r.profile.role === "lieferant" ? "🛵 Lieferant" : "👑 Auftraggeber"} · dieses Gerät: ${r.device.name}`, { icon: "🔗", tone: "green" });
    state.form = null;
    await setRole(r.profile.role, true);
    await reloadAll();
    await Promise.all([V3.loadAll(), V4.loadAll(), V8.loadAll()]);
    updateView();
  };
  go(step, { code });
}
let goStep = () => {};

async function scanQR(video, onCode) {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    video.hidden = false;
    video.srcObject = stream;
    await video.play();
    const det = new BarcodeDetector({ formats: ["qr_code"] });
    const stop = () => { stream.getTracks().forEach((t) => t.stop()); video.hidden = true; };
    const loop = async () => {
      if (!video.isConnected) return stop();
      try {
        const res = await det.detect(video);
        if (res[0]) { stop(); onCode(res[0].rawValue); return; }
      } catch {}
      requestAnimationFrame(loop);
    };
    loop();
  } catch (e) {
    toast("Kamera nicht verfügbar", "Bitte den 6-stelligen Code eintippen.", { tone: "red", icon: "📷" });
  }
}

async function showLinkModal() {
  let data;
  try { data = await backend.rpc("link_create", { p_token: state.session.token }); }
  catch (e) { return toast("Code konnte nicht erstellt werden", e.message, { tone: "red", icon: "⚠️" }); }
  const before = (await backend.rpc("my_devices", { p_token: state.session.token }).catch(() => [])).length;
  const code = data.code;
  const exp = new Date(data.expires_at).getTime();
  const m = openModal(`<div class="link-modal">
    <p class="eyebrow">Gerät verknüpfen</p>
    <h2>Neues Gerät mit „${esc(myProfile().name)}“ verbinden</h2>
    <div class="lm-grid">
      <div class="lm-qr" id="lm-qr"><div class="qr-loading"></div></div>
      <div class="lm-code">
        <small>Code</small>
        <div class="code-digits">${code.split("").map((d, i) => `<span style="animation-delay:${i * 60}ms">${d}</span>`).join("")}</div>
        <div class="lm-timer"><i id="lm-bar"></i></div>
        <small id="lm-left">gültig 10:00 Min.</small>
      </div>
    </div>
    <ol class="lm-steps">
      <li>Auf dem neuen Gerät die App öffnen (iPhone: über das Home-Bildschirm-Icon).</li>
      <li><b>„Mit bestehendem Profil verbinden“</b> wählen (erscheint beim ersten Öffnen bzw. nach „Abmelden“).</li>
      <li>Code eintippen – oder den QR-Code mit der Kamera scannen.</li>
    </ol>
    <p class="muted tiny">💡 iPhone: Ein mit der Kamera gescannter Link öffnet Safari, nicht die installierte App. Dort also am besten den Code eintippen.</p>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Fertig</button></div>
  </div>`, { cls: "link-modal-wrap" });
  qrSVG(linkUrl(code)).then((svg) => { const q = $("#lm-qr", m); if (q) q.innerHTML = svg; });
  const timer = setInterval(async () => {
    if (!m.isConnected) return clearInterval(timer);
    const left = (exp - Date.now()) / 1000;
    $("#lm-left", m).textContent = left > 0 ? `gültig noch ${mmss(left)} Min.` : "abgelaufen";
    $("#lm-bar", m).style.transform = `scaleX(${Math.max(0, left / 600)})`;
    if (left <= 0) {
      clearInterval(timer);
      m.querySelector(".lm-grid").classList.add("expired");
      m.querySelector(".modal-actions").insertAdjacentHTML("afterbegin", `<button class="btn btn-gold" id="lm-new">Neuen Code</button>`);
      $("#lm-new", m).onclick = () => { closeModal(m); showLinkModal(); };
    }
  }, 500);
  // Erkennen, wenn sich das neue Geraet verbunden hat
  const poll = setInterval(async () => {
    if (!m.isConnected) return clearInterval(poll);
    try {
      const list = await backend.rpc("my_devices", { p_token: state.session.token });
      if (list.length > before) {
        clearInterval(poll);
        const nd = list.filter((d) => !d.is_me).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
        m.querySelector(".link-modal").innerHTML = `<div class="lm-done"><div class="lm-check">✓</div><h2>Verbunden!</h2><p class="muted">${deviceIcon(nd?.kind)}<b>${esc(nd?.name || "Neues Gerät")}</b> gehört jetzt zu „${esc(myProfile().name)}“.</p><button class="btn btn-gold" data-action="close-modal">Super</button></div>`;
        confetti({ count: 120 });
        play("geliefert", state.sound);
      }
    } catch {}
  }, 3000);
}

async function showDevicesModal() {
  const m = openModal(`<div class="devices-modal"><p class="eyebrow">Profil „${esc(myProfile().name)}“</p><h2>Meine Geräte</h2><div id="dm-list">${skeleton(1)}</div>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Schließen</button><button class="btn btn-gold" id="dm-link">${UI.link} Gerät verknüpfen</button></div></div>`, { cls: "devices-wrap" });
  $("#dm-link", m).onclick = () => { closeModal(m); showLinkModal(); };
  const render = async () => {
    let list;
    try { list = await backend.rpc("my_devices", { p_token: state.session.token }); }
    catch (e) { $("#dm-list", m).innerHTML = `<p class="warn-box">${esc(e.message)}</p>`; return; }
    $("#dm-list", m).innerHTML = `<ul class="dev-list">${list.map((d, i) => `<li class="dev-row ${d.is_me ? "me" : ""}" style="animation-delay:${i * 60}ms">
      <span class="dev-ico">${deviceIcon(d.kind)}</span>
      <div class="dev-main"><b>${esc(d.name)} ${d.is_me ? `<span class="me-tag">Dieses Gerät</span>` : ""}</b>
        <small>${d.is_me ? "jetzt aktiv" : "zuletzt aktiv " + rel(d.last_seen)} · ${d.has_push ? (d.push_enabled ? "🔔 Push an" : "🔕 Push aus") : "Push nicht eingerichtet"}</small></div>
      <label class="dev-push" title="Push an/aus"><input type="checkbox" class="switch" data-devpush="${d.id}" ${d.push_enabled ? "checked" : ""}></label>
      <div class="dev-btns"><button class="icon-btn" data-devrename="${d.id}" data-name="${esc(d.name)}" aria-label="Umbenennen">✎</button><button class="icon-btn danger" data-devremove="${d.id}" data-name="${esc(d.name)}" data-me="${d.is_me ? 1 : 0}" aria-label="Entfernen">${UI.x}</button></div>
    </li>`).join("")}</ul><p class="muted tiny">Push-Nachrichten gehen an alle Geräte mit „Push an“. Auf jedem Gerät muss Push einmal unter Mehr → Benachrichtigungen erlaubt werden.</p>`;
    $$("[data-devpush]", m).forEach((cb) => (cb.onchange = async () => {
      try { await backend.rpc("device_update", { p_token: state.session.token, p_device_id: cb.dataset.devpush, p_push_enabled: cb.checked }); render(); }
      catch (e) { toast("Fehler", e.message, { tone: "red" }); }
    }));
    $$("[data-devrename]", m).forEach((b) => (b.onclick = async () => {
      const n = await promptDialog("Gerät umbenennen", "z. B. Laptop", b.dataset.name);
      if (!n) return;
      await backend.rpc("device_update", { p_token: state.session.token, p_device_id: b.dataset.devrename, p_name: n });
      if (b.dataset.devrename === state.session.device.id) { state.session.device.name = n; saveSession(state.session); refreshPush(backend, state.role, n); }
      render();
    }));
    $$("[data-devremove]", m).forEach((b) => (b.onclick = async () => {
      const me = b.dataset.me === "1";
      const ok = await confirmDialog(me ? "Dieses Gerät abmelden?" : `„${b.dataset.name}“ entfernen?`,
        me ? "Dieses Gerät wird vom Profil getrennt und bekommt keine Push-Nachrichten mehr." : "Das Gerät verliert den Zugriff auf das Profil und bekommt keine Push-Nachrichten mehr. Es kann später mit einem neuen Code wieder verbunden werden.", "Entfernen", true);
      if (!ok) return;
      try {
        await backend.rpc("device_remove", { p_token: state.session.token, p_device_id: b.dataset.devremove });
        if (me) { closeModal(m); return localLogout(); }
        toast("Gerät entfernt", b.dataset.name, { icon: "🗑️" });
        render();
      } catch (e) { toast("Fehler", e.message, { tone: "red" }); }
    }));
  };
  render();
}

async function localLogout() {
  try { const sub = await currentSubscription(); if (sub) await sub.unsubscribe(); } catch {}
  LS.del("pushOn");
  saveSession(null);
  state.role = null;
  LS.del("role");
  renderShell();
  $("#view").innerHTML = "";
  showAccountSetup();
}

function profileCardHTML() {
  const p = myProfile();
  if (!p) return `<div class="card set-card"><h3 class="card-title">${UI.user} Profil</h3><div class="set-row"><div><b>Noch kein Profil</b><small>Dieses Gerät ist mit keinem Profil verknüpft.</small></div><button class="btn btn-gold btn-sm" data-action="account-setup">Einrichten</button></div></div>`;
  return `<div class="card set-card profile-card">
    <h3 class="card-title">${UI.user} Profil</h3>
    <div class="pc-head"><span class="avatar xl">${esc(p.name.slice(0, 1))}</span><div><b>${esc(p.name)}</b><small>${p.role === "lieferant" ? "🛵 Lieferant" : "👑 Auftraggeber"} · dieses Gerät: ${deviceIcon(state.session.device.kind)} ${esc(state.session.device.name)}</small></div></div>
    <div class="set-row"><div><b>${UI.link} Gerät verknüpfen</b><small>Code + QR-Code für ein weiteres Gerät (10 Min. gültig)</small></div><button class="btn btn-gold btn-sm" data-action="link-device">Code zeigen</button></div>
    <div class="set-row"><div><b>Meine Geräte</b><small>Alle Geräte dieses Profils, Push an/aus, entfernen</small></div><button class="btn btn-ghost btn-sm" data-action="my-devices">Anzeigen</button></div>
    ${V3.profileExtraHTML()}
    <div class="set-row"><div><b>Abmelden</b><small>Trennt dieses Gerät vom Profil. Wieder verbinden nur mit einem Code von einem Gerät dieses Profils.</small></div><button class="btn btn-ghost btn-sm" data-action="logout">Abmelden</button></div>
  </div>`;
}

// ------------------------------------------------------------------ Einstellungen
function pushStatusText() {
  if (platform.needsInstallForPush) return ["warn", "Auf dem iPhone erst die App zum Home-Bildschirm hinzufügen."];
  if (!platform.pushCapable) return ["off", "Dieser Browser unterstützt keine Push-Nachrichten."];
  const p = permission();
  if (p === "denied") return ["off", "Blockiert – in den Browser-/Systemeinstellungen erlauben."];
  if (p === "granted") return LS.get("pushOn") === "1" || backend.mode === "demo" ? ["ok", backend.mode === "demo" ? "Erlaubt (Demo: nur lokal)" : "Aktiv auf diesem Gerät"] : ["warn", "Erlaubt, aber noch nicht angemeldet."];
  return ["warn", "Noch nicht aktiviert."];
}

function mountSettings(view) {
  const isA = state.role === "auftraggeber";
  const [pcls, ptxt] = pushStatusText();
  const c = window.LUCKY_CONFIG || {};
  view.innerHTML = `<section class="page settings">
    <div class="page-head"><div><p class="eyebrow">Einstellungen</p><h1>Mehr</h1></div></div>
    <div class="settings-grid">
    ${serverMode() ? profileCardHTML() + V7.familyCardHTML() : `<div class="card set-card">
      <h3 class="card-title">${UI.user} Dieses Gerät</h3>
      <div class="set-row"><div><b>Rolle</b><small>${isA ? "👑 Auftraggeber (Eltern)" : "🛵 Lieferant"}</small></div><button class="btn btn-ghost btn-sm" data-action="switch-role">Rolle wechseln</button></div>
    </div>`}
    <div class="card set-card">
      <h3 class="card-title">${UI.bell} Benachrichtigungen</h3>
      <div class="set-row"><div><b>Status</b><small class="pstat ${pcls}"><i></i>${ptxt}</small></div>
        ${platform.needsInstallForPush ? `<button class="btn btn-gold btn-sm" data-action="install-guide">Anleitung</button>` : `<button class="btn btn-gold btn-sm" data-action="enable-push">${pcls === "ok" ? "Neu anmelden" : "Aktivieren"}</button>`}</div>
      <div class="set-row"><div><b>Test</b><small>Schickt eine Probe-Nachricht an dieses Gerät</small></div><button class="btn btn-ghost btn-sm" data-action="test-push">Test senden</button></div>
      ${pcls === "ok" && backend.mode !== "demo" ? `<div class="set-row"><div><b>Abmelden</b><small>Keine Push-Nachrichten mehr auf diesem Gerät</small></div><button class="btn btn-ghost btn-sm" data-action="disable-push">Abmelden</button></div>` : ""}
      <div class="devices" id="devices"></div>
    </div>
    ${serverMode() && state.session ? V8.settingsCardHTML() : ""}
    ${V6.notifyCardHTML()}
    ${V4.settingsCardHTML()}
    ${V3.soundCardHTML()}
    ${V3.themeCardHTML()}
    ${isA ? `<div class="card set-card">
      <h3 class="card-title">👑 Auftraggeber & PIN</h3>
      ${serverMode() ? "" : `<div class="set-row col"><div><b>Namen der Auftraggeber</b><small>Gilt für alle Geräte</small></div>
        <div class="seg-chips" id="names">${state.settings.names.map((n) => `<span class="chip on name-chip">${esc(n)}<button data-action="del-name" data-value="${esc(n)}" aria-label="${esc(n)} entfernen">×</button></span>`).join("")}<button class="chip chip-add" data-action="add-name">＋ Name</button></div></div>`}
      <div class="set-row"><div><b>${UI.lock} Eltern-PIN</b><small>${state.settings.pinHash ? "Aktiv – nötig, um Auftraggeber zu werden" : "Aus – jeder kann Auftraggeber werden"}</small></div>
        <div class="btn-row"><button class="btn btn-ghost btn-sm" data-action="set-pin">${state.settings.pinHash ? "Ändern" : "PIN setzen"}</button>${state.settings.pinHash ? `<button class="btn btn-ghost btn-sm" data-action="remove-pin">Entfernen</button>` : ""}</div></div>
    </div>` : ""}
    <div class="card set-card">
      <h3 class="card-title">${UI.download} App installieren</h3>
      ${platform.standalone ? `<div class="set-row"><div><b>✓ Installiert</b><small>Du nutzt die App-Version.</small></div></div>`
        : platform.iOS ? `<div class="set-row"><div><b>iPhone / iPad</b><small>Teilen → Zum Home-Bildschirm</small></div><button class="btn btn-gold btn-sm" data-action="install-guide">Anleitung</button></div>`
        : `<div class="set-row"><div><b>Als App installieren</b><small>${state.installPrompt ? "Eigenes Fenster, Icon in der Taskleiste" : "Im Browser-Menü: „App installieren“ (Chrome/Edge)"}</small></div>${state.installPrompt ? `<button class="btn btn-gold btn-sm" data-action="install">Installieren</button>` : `<button class="btn btn-ghost btn-sm" data-action="install-help">So geht's</button>`}</div>`}
    </div>
    ${serverMode() ? V7.infoCardHTML() : ""}
    <div class="card set-card">
      <h3 class="card-title">${UI.wifi} Verbindung</h3>
      <div class="set-row"><div><b>${backend.mode === "demo" ? "Demo-Modus" : "Live-Server"}</b><small>${backend.mode === "demo" ? "Daten nur auf diesem Gerät. Server noch nicht eingerichtet." : esc(new URL(c.supabaseUrl).host)}</small></div><span class="conn conn-${{ live: "live", demo: "demo", offline: "off" }[state.conn] || "wait"}"><i></i>${{ live: "Live", demo: "Demo", offline: "Offline" }[state.conn] || "Verbinde…"}</span></div>
      <div class="set-row"><div><b>Neu laden</b><small>Holt die neueste Version der App</small></div><button class="btn btn-ghost btn-sm" data-action="reload">Neu laden</button></div>
    </div>
    </div>
    <footer class="about"><img src="icons/logo.svg" alt="" class="about-logo"><b>Lucky Industries Lieferservice</b><small>Version ${VERSION} · Wir liefern Glück. 🍀</small></footer>
  </section>`;
}

function updateSettings(view) {
  if (view.contains(document.activeElement) && document.activeElement.matches("input,textarea,select")) return;
  mountSettings(view);
  V6.loadPrefs();
}

async function loadDevices() {
  const el = $("#devices");
  if (!el || backend.mode === "demo") return;
  try {
    const list = await backend.pushDevices();
    if (!$("#devices")) return;
    $("#devices").innerHTML = list.length
      ? `<p class="dev-title">Angemeldete Geräte (${list.length})</p><ul>${list.map((d) => `<li><span>${d.role === "lieferant" ? "🛵" : "👑"}</span><b>${esc(d.device || "Gerät")}</b><small>${d.role === "lieferant" ? "Lieferant" : "Auftraggeber"} · ${rel(d.updated_at)}</small></li>`).join("")}</ul>`
      : `<p class="dev-title muted">Noch kein Gerät für Push angemeldet.</p>`;
  } catch {}
}

// ------------------------------------------------------------------ Modals & Toasts
function openModal(html, { cls = "", dismissable = true } = {}) {
  const root = document.createElement("div");
  root.className = "modal-backdrop";
  root.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true">${dismissable ? `<button class="icon-btn modal-x" data-action="close-modal" aria-label="Schließen">${UI.x}</button>` : ""}${html}</div>`;
  root.addEventListener("click", (e) => { if (e.target === root && dismissable) closeModal(root); });
  $("#overlay-root").appendChild(root);
  requestAnimationFrame(() => root.classList.add("open"));
  return root;
}
function closeModal(root = $("#overlay-root .modal-backdrop:last-child")) {
  if (!root) return;
  root.classList.remove("open");
  root.classList.add("closing");
  setTimeout(() => root.remove(), 250);
  root._resolve?.(null);
}

function confirmDialog(title, text, okLabel = "OK", danger = false) {
  return new Promise((resolve) => {
    const m = openModal(`<h2>${title}</h2><p class="muted">${text}</p><div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn ${danger ? "btn-danger" : "btn-gold"}" id="cf-ok">${okLabel}</button></div>`, { cls: "small" });
    m._resolve = resolve;
    $("#cf-ok", m).onclick = () => { m._resolve = null; closeModal(m); resolve(true); };
  });
}

function promptDialog(title, placeholder = "", value = "", max = 20) {
  return new Promise((resolve) => {
    const m = openModal(`<h2>${title}</h2><input class="input" id="pd-in" maxlength="${max}" placeholder="${esc(placeholder)}" value="${esc(value)}"><div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="pd-ok">OK</button></div>`, { cls: "small" });
    m._resolve = resolve;
    const inp = $("#pd-in", m);
    setTimeout(() => inp.focus(), 50);
    const ok = () => { const v = inp.value.trim(); if (!v) return; m._resolve = null; closeModal(m); resolve(v); };
    $("#pd-ok", m).onclick = ok;
    inp.onkeydown = (e) => { if (e.key === "Enter") ok(); };
  });
}

function pinDialog(title, subtitle) {
  return new Promise((resolve) => {
    let pin = "";
    const m = openModal(`<div class="pin">
      <div class="pin-lock">${UI.lock}</div><h2>${title}</h2><p class="muted">${subtitle}</p>
      <div class="pin-dots">${"<i></i>".repeat(4)}</div>
      <div class="pin-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map((k) => k === "" ? "<span></span>" : `<button class="pin-key" data-k="${k}">${k}</button>`).join("")}</div></div>`, { cls: "small" });
    m._resolve = resolve;
    const dots = $$(".pin-dots i", m);
    const show = () => dots.forEach((d, i) => d.classList.toggle("on", i < pin.length));
    const press = (k) => {
      play("klick", state.sound);
      if (k === "⌫") pin = pin.slice(0, -1);
      else if (pin.length < 4) pin += k;
      show();
      if (pin.length === 4) setTimeout(() => { m._resolve = null; closeModal(m); resolve(pin); }, 150);
    };
    $$(".pin-key", m).forEach((b) => (b.onclick = () => press(b.dataset.k)));
    m._keys = (e) => { if (/^\d$/.test(e.key)) press(e.key); if (e.key === "Backspace") press("⌫"); };
    document.addEventListener("keydown", m._keys);
    const orig = m._resolve;
    m._resolve = (v) => { document.removeEventListener("keydown", m._keys); orig(v); };
    const origRemove = m.remove.bind(m);
    m.remove = () => { document.removeEventListener("keydown", m._keys); origRemove(); };
  });
}

function toast(title, body = "", { icon = "🍀", tone = "gold", action, timeout = 5200 } = {}) {
  const el = document.createElement("div");
  el.className = `toast tone-${tone}`;
  el.innerHTML = `<span class="t-icon">${icon}</span><div class="t-body"><b>${esc(title)}</b>${body ? `<small>${esc(body)}</small>` : ""}</div>${action ? `<button class="btn btn-xs btn-gold">${esc(action.label)}</button>` : ""}<i class="t-timer" style="animation-duration:${timeout}ms"></i>`;
  if (action) el.querySelector("button").onclick = () => { action.fn(); el.remove(); };
  el.onclick = (e) => { if (!e.target.closest("button")) dismiss(); };
  $("#toasts").appendChild(el);
  const dismiss = () => { el.classList.add("out"); setTimeout(() => el.remove(), 300); };
  setTimeout(dismiss, timeout);
  return el;
}

// ------------------------------------------------------------------ Onboarding, Install-Anleitung, Push-Setup
function showOnboarding() {
  const m = openModal(`<div class="onboard">
    <div class="ob-logo"><img src="icons/logo.svg" alt="Lucky Industries Logo"><span class="ob-glow"></span></div>
    <p class="eyebrow">Willkommen bei</p>
    <h1 class="brand-title">LUCKY INDUSTRIES</h1>
    <p class="ob-sub">Premium-Lieferservice · seit heute 🍀</p>
    <h3>Wer bist du auf diesem Gerät?</h3>
    <div class="role-cards">
      <button class="role-card" data-role="auftraggeber"><span class="rc-emoji">👑</span><b>Auftraggeber</b><small>Ich bestelle & bewerte<br>(Mama, Papa …)</small></button>
      <button class="role-card" data-role="lieferant"><span class="rc-emoji">🛵</span><b>Lieferant</b><small>Ich bekomme Aufträge<br>& liefere sie aus</small></button>
    </div>
    <p class="muted tiny">Lässt sich jederzeit unter „Mehr“ ändern.</p>
  </div>`, { cls: "onboard-modal", dismissable: !!state.role });
  $$(".role-card", m).forEach((b) => (b.onclick = async () => {
    unlockAudio();
    const role = b.dataset.role;
    if (role === "auftraggeber" && state.settings.pinHash) {
      const pin = await pinDialog("Eltern-PIN", "Bitte die 4-stellige PIN eingeben");
      if (!pin) return;
      if ((await pinHash(pin)) !== state.settings.pinHash) {
        toast("Falsche PIN", "Netter Versuch 😏", { tone: "red", icon: "🔒" });
        m.querySelector(".modal").classList.add("shake");
        setTimeout(() => m.querySelector(".modal").classList.remove("shake"), 500);
        return;
      }
    }
    closeModal(m);
    await setRole(role, true);
  }));
}

async function setRole(role, fromOnboarding = false) {
  state.role = role;
  LS.set("role", role);
  state.tab = LS.get("tab." + role) || tabsFor(role)[0].id;
  if (!tabsFor(role).some((t) => t.id === state.tab)) state.tab = tabsFor(role)[0].id;
  renderShell();
  mountView();
  refreshPush(backend, role, state.device);
  if (fromOnboarding) setTimeout(showPushSetup, 350);
}

function showPushSetup() {
  if (platform.needsInstallForPush) return showInstallGuide();
  if (!platform.pushCapable || permission() === "granted" && (LS.get("pushOn") === "1" || backend.mode === "demo")) return;
  const isL = state.role === "lieferant";
  const m = openModal(`<div class="push-setup">
    <div class="ps-bell">${UI.bell}<i></i></div>
    <h2>Benachrichtigungen aktivieren</h2>
    <p class="muted">${isL ? "Damit du neue Aufträge sofort bekommst – auch wenn die App zu ist." : "Damit du erfährst, wann deine Lieferung angenommen und abgeliefert wurde."}</p>
    <div class="ps-preview"><img src="icons/icon-192.png" alt=""><div><b>${isL ? "🚨 SOFORT! Neuer Auftrag #LI-0042" : "📦 Abgeliefert · #LI-0042"}</b><small>${isL ? "☕ Kaffee von Mama angefordert – Stärke 4, mit Milch – du hast 10:00 Min." : "☕ Kaffee ist da (pünktlich ✅). Jetzt bewerten ⭐"}</small></div></div>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Später</button><button class="btn btn-gold" id="ps-go">🔔 Jetzt aktivieren</button></div>
  </div>`, { cls: "small" });
  $("#ps-go", m).onclick = async () => { closeModal(m); await doEnablePush(); };
}

async function doEnablePush() {
  try {
    const r = await enablePush(backend, state.role, state.device);
    LS.set("pushOn", "1");
    if (r.local) toast("Benachrichtigungen erlaubt", backend.mode === "demo" ? "Demo-Modus: Hinweise kommen zwischen Tabs auf diesem Gerät." : "", { icon: "🔔" });
    else toast("Benachrichtigungen aktiv!", "Dieses Gerät ist angemeldet. Tipp: „Test senden“ unter Mehr.", { icon: "🔔", tone: "green" });
  } catch (e) {
    toast("Benachrichtigungen nicht aktiv", e.message, { tone: "red", icon: "🔕", timeout: 8000 });
  }
  if (state.tab === "einstellungen") mountView();
}

function showInstallGuide() {
  const old = platform.iosVersion && platform.iosVersion < 16.4;
  const notSafari = platform.iOS && !platform.safari;
  const m = openModal(`<div class="guide">
    <p class="eyebrow">iPhone-Anleitung</p>
    <h2>App auf den Home-Bildschirm</h2>
    <p class="muted">Auf dem iPhone kommen Push-Nachrichten <b>nur</b>, wenn die App über den Home-Bildschirm geöffnet wird.</p>
    ${old ? `<p class="warn-box">⚠️ Dein iPhone hat iOS ${platform.iosVersion}. Push geht erst ab iOS 16.4 – bitte zuerst unter Einstellungen → Allgemein → Softwareupdate aktualisieren.</p>` : ""}
    ${notSafari ? `<p class="warn-box">💡 Am zuverlässigsten klappt es in <b>Safari</b>. Öffne diesen Link am besten dort.</p>` : ""}
    <ol class="guide-steps">
      <li><span class="gs-num">1</span><span class="gs-ico">${UI.share}</span><div><b>Teilen antippen</b><small>Das Quadrat mit Pfeil nach oben – unten in der Mitte (oder oben rechts / hinter „…“).</small></div></li>
      <li><span class="gs-num">2</span><span class="gs-ico">${UI.addSquare}</span><div><b>„Zum Home-Bildschirm“</b><small>Im Menü etwas nach unten scrollen. Ggf. erst „Mehr“ antippen.</small></div></li>
      <li><span class="gs-num">3</span><span class="gs-ico txt">Hinzu&shy;fügen</span><div><b>Oben rechts „Hinzufügen“</b><small>„Als Web-App öffnen“ muss eingeschaltet sein.</small></div></li>
      <li><span class="gs-num">4</span><span class="gs-ico"><img src="icons/icon-192.png" alt=""></span><div><b>App über das neue Icon öffnen</b><small>Rolle wählen und „Benachrichtigungen aktivieren“ → „Erlauben“.</small></div></li>
    </ol>
    <div class="modal-actions"><button class="btn btn-gold" data-action="close-modal">Verstanden</button></div>
  </div>`, { cls: "guide-modal" });
  if (platform.iOS && !platform.standalone && /iPhone/.test(navigator.userAgent)) {
    const arrow = document.createElement("div");
    arrow.className = "share-arrow";
    arrow.innerHTML = `<span>Hier: Teilen</span>⬇`;
    m.appendChild(arrow);
  }
}

function showInstallHelp() {
  openModal(`<div class="guide"><p class="eyebrow">PC / Laptop</p><h2>Als App installieren</h2>
    <ol class="guide-steps">
      <li><span class="gs-num">1</span><span class="gs-ico">${UI.download}</span><div><b>Chrome oder Edge</b><small>In der Adressleiste rechts auf das Installieren-Symbol (Bildschirm mit Pfeil) klicken.</small></div></li>
      <li><span class="gs-num">2</span><span class="gs-ico txt">⋮</span><div><b>Oder übers Menü</b><small>Chrome: ⋮ → „Streamen, speichern und teilen“ → „Seite als App installieren“. Edge: … → „Apps“ → „Diese Website als App installieren“.</small></div></li>
      <li><span class="gs-num">3</span><span class="gs-ico">${UI.bell}</span><div><b>Benachrichtigungen erlauben</b><small>In der App unter „Mehr“ → „Aktivieren“. Windows: Fokus-Assistent/Nicht stören darf nicht an sein.</small></div></li>
    </ol><div class="modal-actions"><button class="btn btn-gold" data-action="close-modal">Alles klar</button></div></div>`, { cls: "guide-modal" });
}

function showOrderModal(id) {
  const o = state.orders.get(Number(id));
  if (!o) return;
  const m = openModal(`<article class="${cardClass(o)} in-modal">${orderCardHTML(o, true)}</article>`, { cls: "order-modal" });
  tick();
  V3.fillPhotos();
  return m;
}

// ------------------------------------------------------------------ Aktionen
async function changeStatus(btn, id, to, extra = {}) {
  const o = state.orders.get(id);
  if (!o) return;
  if (to === "abgeliefert" && o.photo_required && !extra.photo_path) return V3.photoDeliver(o, btn);
  btn.disabled = true;
  btn.classList.add("loading");
  try {
    const patch = { status: to, ...extra };
    if (myProfile()?.role === "lieferant") patch.courier_profile_id = myProfile().id;
    const saved = await backend.updateOrder(id, patch);
    applyOrder(saved, true);
    const type = { angenommen: "accepted", unterwegs: "enroute", abgeliefert: "delivered" }[to];
    backend.notify(type, saved);
    if (to === "abgeliefert") {
      const r = btn.getBoundingClientRect();
      confetti({ x: r.left + r.width / 2, y: r.top });
      play("geliefert", state.sound);
      vibrate([40, 60, 40]);
      V3.recordCheck(saved);
      toast(onTime(saved) ? "Pünktlich geliefert! 🎉" : "Geliefert – knapp drüber ⏰", onTime(saved) ? "Die Serie lebt. Jetzt auf die Bewertung warten…" : "Nächstes Mal klappt's!", { icon: "📦", tone: onTime(saved) ? "green" : "gold" });
      checkNewAchievements();
    } else {
      play("status", state.sound);
      vibrate(20);
    }
  } catch (e) {
    btn.disabled = false;
    btn.classList.remove("loading");
    toast("Hat nicht geklappt", e.message, { tone: "red", icon: "⚠️" });
  }
}

async function submitRating(btn, id) {
  const d = state.drafts[id];
  if (!d?.stars) return;
  const tipCents = serverMode() ? tipDraftCents(String(id)) : null;
  if (serverMode() && tipDraft(String(id)).custom && !tipCents) {
    toast("Trinkgeld-Betrag prüfen", "Bitte einen Betrag wie 3,50 eingeben – oder „Keins“ wählen.", { tone: "red", icon: "💰" });
    return;
  }
  btn.disabled = true;
  try {
    const saved = await backend.updateOrder(id, { rating: d.stars, rating_comment: d.comment.trim() || null, ...(d.wall && d.comment.trim() ? { wall: true } : {}) });
    delete state.drafts[id];
    backend.notify("rated", saved);
    sparkle(btn, 24);
    play("stern", state.sound);
    const r = btn.getBoundingClientRect();
    if (d.stars === 5) confetti({ x: r.left + r.width / 2, y: r.top, count: 90 });
    let tip = null;
    if (tipCents) {
      try { tip = await giveTip(id, String(id)); } catch (e) { toast("Trinkgeld nicht gespeichert", e.message, { tone: "red", icon: "💰" }); }
    }
    if (tip) { coins({ x: r.left + r.width / 2, y: r.top }); play("kasse", state.sound); }
    toast("Danke für deine Bewertung!", `${"⭐".repeat(d.stars)}${tip ? ` + ${euro(tip.amount_cents)} Trinkgeld` : ""} – der Lieferant wird benachrichtigt.`, { icon: "💛" });
    applyOrder(saved, true);
  } catch (e) {
    btn.disabled = false;
    toast("Bewertung fehlgeschlagen", e.message, { tone: "red", icon: "⚠️" });
  }
}

let knownAchievements = null;
function checkNewAchievements(silent = false) {
  const s = allStats();
  const ids = new Set(s.achievements.filter((a) => a.unlocked).map((a) => a.id));
  if (knownAchievements && !silent && state.role === "lieferant") {
    for (const a of s.achievements) {
      if (ids.has(a.id) && !knownAchievements.has(a.id)) {
        setTimeout(() => { toast(`Abzeichen freigeschaltet: ${a.title}`, a.desc, { icon: a.emoji, tone: "gold", timeout: 7000 }); play("stern", state.sound); }, 1200);
      }
    }
  }
  knownAchievements = ids;
}

const CLICK = {
  tab: (el) => setTab(el.dataset.tab),
  cat: (el) => {
    const id = el.dataset.value;
    if (state.form.cat === id) return;
    state.form.cat = id;
    state.form.details = defaults(CAT[id]);
    $$(".cat-tile").forEach((t) => t.classList.toggle("on", t.dataset.value === id));
    const d = $("#details");
    d.classList.remove("swap"); void d.offsetWidth; d.classList.add("swap");
    d.innerHTML = detailsHTML();
    if (serverMode()) V4.onFormCatChange(id);
    refreshPreview();
    play("klick", state.sound);
  },
  who: (el) => { state.form.orderer = el.dataset.value; $("#who").innerHTML = whoHTML(); refreshPreview(); },
  "add-name": async () => {
    const n = await promptDialog("Neuer Name", "z. B. Oma");
    if (!n) return;
    if (state.settings.names.includes(n)) return;
    state.settings = { ...state.settings, names: [...state.settings.names, n] };
    await backend.saveSettings(state.settings);
    if (state.form) state.form.orderer = n;
    mountView();
  },
  "del-name": async (el) => {
    const n = el.dataset.value;
    if (state.settings.names.length <= 1) return toast("Mindestens ein Name", "Einer muss ja bestellen 😉", { icon: "🙃" });
    state.settings = { ...state.settings, names: state.settings.names.filter((x) => x !== n) };
    await backend.saveSettings(state.settings);
    mountView();
  },
  choice: (el) => {
    state.form.details[el.dataset.field] = el.dataset.value;
    $$(`[data-action="choice"][data-field="${el.dataset.field}"]`).forEach((b) => b.classList.toggle("on", b === el));
    refreshPreview();
  },
  multi: (el) => {
    const arr = state.form.details[el.dataset.field];
    const v = el.dataset.value;
    const i = arr.indexOf(v);
    if (i >= 0) arr.splice(i, 1); else arr.push(v);
    el.classList.toggle("on", i < 0);
    refreshPreview();
  },
  step: (el) => {
    const f = CAT[state.form.cat].fields.find((x) => x.key === el.dataset.field);
    const v = Math.max(f.min, Math.min(f.max, state.form.details[f.key] + Number(el.dataset.d)));
    state.form.details[f.key] = v;
    $(`[data-val="${f.key}"]`).textContent = `${v} ${f.unit}`;
    refreshPreview();
  },
  limit: (el) => {
    const v = el.dataset.value;
    state.form.custom = v === "custom";
    if (!state.form.custom) state.form.limit = Number(v) * 60;
    $$("#limits .chip").forEach((b) => b.classList.toggle("on", b === el));
    $(".custom-limit").hidden = !state.form.custom;
    if (state.form.custom) $("#custom-min").focus();
    refreshPreview();
  },
  prio: (el) => {
    state.form.prio = el.dataset.value;
    $$("#prio .prio-btn").forEach((b) => b.classList.toggle("on", b === el));
    if (state.form.prio === "sofort") { vibrate(30); play("klick", state.sound); }
    refreshPreview();
  },
  send: (el) => sendOrder(el),
  status: (el) => changeStatus(el, Number(el.dataset.id), el.dataset.to),
  cancel: async (el) => {
    const id = Number(el.dataset.id);
    if (!(await confirmDialog("Auftrag stornieren?", `${orderNo(id)} wird abgebrochen. Der Lieferant bekommt Bescheid.`, "Stornieren", true))) return;
    try {
      const saved = await backend.updateOrder(id, { status: "storniert" });
      applyOrder(saved, true);
      backend.notify("cancelled", saved);
      toast("Storniert", `${orderNo(id)} wurde abgebrochen.`, { icon: "❌", tone: "red" });
    } catch (e) { toast("Fehler", e.message, { tone: "red" }); }
  },
  star: (el) => {
    const id = Number(el.dataset.id);
    const n = Number(el.dataset.n);
    const d = (state.drafts[id] ||= { stars: 0, comment: "" });
    d.stars = n;
    const box = el.closest(".rate");
    $$(".star", box).forEach((s, i) => { s.classList.toggle("on", i < n); s.classList.remove("pop"); if (i < n) { void s.offsetWidth; s.style.animationDelay = i * 50 + "ms"; s.classList.add("pop"); } });
    $(".rate-label", box).textContent = RATE_LABELS[n];
    $('[data-action="rate"]', box).disabled = false;
    if (n >= 4) sparkle(el, n === 5 ? 18 : 10);
    play(n >= 4 ? "stern" : "klick", state.sound);
  },
  quick: (el) => {
    const id = Number(el.dataset.id);
    const d = (state.drafts[id] ||= { stars: 0, comment: "" });
    d.comment = d.comment ? d.comment.replace(/\s*$/, " ") + el.dataset.text : el.dataset.text;
    $(`[data-draft="${id}"]`).value = d.comment;
    el.classList.add("on");
  },
  rate: (el) => submitRating(el, Number(el.dataset.id)),
  hfilter: (el) => { state.histFilter = el.dataset.value; $$("#hist-filter .chip").forEach((b) => b.classList.toggle("on", b === el)); updateHistory(); },
  "open-order": (el) => showOrderModal(el.dataset.id),
  "close-modal": () => closeModal(),
  "switch-role": () => showOnboarding(),
  "account-setup": () => showAccountSetup(),
  "link-device": () => showLinkModal(),
  "my-devices": () => showDevicesModal(),
  logout: async () => {
    if (!(await confirmDialog("Dieses Gerät abmelden?", "Es wird vom Profil getrennt und bekommt keine Push-Nachrichten mehr. Mit einem Code kannst du es jederzeit wieder verbinden.", "Abmelden", true))) return;
    try { await backend.rpc("device_remove", { p_token: state.session.token, p_device_id: state.session.device.id }); } catch {}
    localLogout();
  },
  "tip-amt": (el) => {
    const key = el.dataset.key;
    const t = tipDraft(key);
    const box = el.closest(".tip-picker");
    t.custom = el.dataset.cents === "custom";
    t.cents = t.custom ? 0 : Number(el.dataset.cents);
    $$(".coin-chip", box).forEach((b) => b.classList.toggle("on", b === el));
    $(".tp-custom", box).hidden = !t.custom;
    $(".tp-note", box).hidden = !(t.custom || t.cents);
    if (t.custom) $(".tp-custom input", box).focus();
    if (t.cents) { play("kasse", state.sound); el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); }
  },
  "tip-later": (el) => showTipDialog(el.dataset.id || null),
  "tip-receive": async (el) => {
    el.disabled = true;
    try {
      await backend.rpc("tip_receive", { p_token: state.session.token, p_tip_id: Number(el.dataset.id) });
      const r = el.getBoundingClientRect();
      coins({ x: r.left + r.width / 2, y: r.top, count: 14 });
      play("kasse", state.sound);
      await reloadTips();
    } catch (e) { el.disabled = false; toast("Fehler", e.message, { tone: "red", icon: "⚠️" }); }
  },
  "tip-all": async () => {
    const open = myTips().reduce((a, t) => a + openCents(t), 0);
    if (!(await confirmDialog("Alles in bar erhalten?", `Alle offenen Trinkgelder (${euro(open)}) werden als erhalten markiert.`, "Ja, alles erhalten ✅"))) return;
    try {
      await backend.rpc("tip_cash", { p_token: state.session.token, p_amount_cents: null, p_from_name: null });
      coins({ count: 30 });
      confetti({ count: 80 });
      play("kasse", state.sound);
      await reloadTips();
      toast(`${euro(open)} als erhalten eingetragen`, "Kassenbuch ist ausgeglichen. 🧾", { icon: "✅", tone: "green" });
    } catch (e) { toast("Fehler", e.message, { tone: "red", icon: "⚠️" }); }
  },
  "tip-cash": () => showCashDialog(),
  tfilter: (el) => { state.tipFilter = el.dataset.value; $$(".lg-filter .chip").forEach((b) => b.classList.toggle("on", b === el)); updateTips(); },
  tchart: (el) => { state.tipChart = el.dataset.value; lastStatsKey = ""; updateStats(); },
  "enable-push": () => doEnablePush(),
  "disable-push": async () => { await disablePush(backend); LS.del("pushOn"); toast("Abgemeldet", "Keine Push-Nachrichten mehr auf diesem Gerät.", { icon: "🔕" }); mountView(); },
  "test-push": async (el) => {
    el.disabled = true;
    try {
      if (backend.mode === "demo") {
        if (permission() !== "granted") await Notification.requestPermission();
        const ok = await localNotify("🍀 Test erfolgreich", "Benachrichtigungen funktionieren (Demo, lokal).", "test");
        if (!ok) throw new Error("Benachrichtigungen sind nicht erlaubt.");
        toast("Test gesendet", "Lokale Benachrichtigung angezeigt.", { icon: "🔔" });
      } else {
        const sub = await currentSubscription();
        if (!sub) throw new Error("Dieses Gerät ist noch nicht angemeldet. Erst „Aktivieren“ tippen.");
        const r = await backend.testPush(sub.endpoint);
        if (!r.total) throw new Error("Gerät ist beim Server nicht bekannt – bitte „Neu anmelden“.");
        if (!r.sent) throw new Error(`Push-Dienst meldet Fehler ${r.results?.[0]?.status}: ${r.results?.[0]?.error || ""}`);
        toast("Test gesendet", "Die Nachricht sollte gleich erscheinen.", { icon: "🚀", tone: "green" });
      }
    } catch (e) { toast("Test fehlgeschlagen", e.message, { tone: "red", icon: "⚠️", timeout: 9000 }); }
    el.disabled = false;
  },
  "sound-test": (el) => { unlockAudio(); setTimeout(() => play(el.dataset.s, true), 50); },
  "set-pin": async () => {
    if (state.settings.pinHash) {
      const old = await pinDialog("Aktuelle PIN", "Zur Sicherheit erst die alte PIN");
      if (!old) return;
      if ((await pinHash(old)) !== state.settings.pinHash) return toast("Falsche PIN", "", { tone: "red", icon: "🔒" });
    }
    const p1 = await pinDialog("Neue PIN", "4 Ziffern, die nur die Eltern kennen");
    if (!p1) return;
    const p2 = await pinDialog("PIN wiederholen", "Noch einmal zur Bestätigung");
    if (p1 !== p2) return toast("PINs stimmen nicht überein", "Bitte nochmal versuchen.", { tone: "red", icon: "🔒" });
    state.settings = { ...state.settings, pinHash: await pinHash(p1) };
    await backend.saveSettings(state.settings);
    toast("PIN gespeichert", "Ab jetzt braucht man sie für die Auftraggeber-Rolle.", { icon: "🔐", tone: "green" });
    mountView();
  },
  "remove-pin": async () => {
    const old = await pinDialog("PIN entfernen", "Bitte aktuelle PIN eingeben");
    if (!old) return;
    if ((await pinHash(old)) !== state.settings.pinHash) return toast("Falsche PIN", "", { tone: "red", icon: "🔒" });
    state.settings = { ...state.settings, pinHash: null };
    await backend.saveSettings(state.settings);
    toast("PIN entfernt", "", { icon: "🔓" });
    mountView();
  },
  "install-guide": () => showInstallGuide(),
  "install-help": () => showInstallHelp(),
  install: async () => {
    const p = state.installPrompt;
    if (!p) return showInstallHelp();
    p.prompt();
    const r = await p.userChoice;
    state.installPrompt = null;
    if (r.outcome === "accepted") toast("Installiert!", "Lucky Industries ist jetzt eine App auf diesem Gerät.", { icon: "🎉", tone: "green" });
    mountView();
  },
  "dismiss-banner": () => { LS.set("bannerDismissed", "1"); renderInstallBanner(); },
  reload: () => location.reload(),
};

document.addEventListener("click", (e) => {
  unlockAudio();
  const el = e.target.closest("[data-action]");
  if (!el || el.disabled) return;
  if (el.dataset.seg) state.rewardSeg = el.dataset.seg;
  const fn = CLICK[el.dataset.action] || V3.CLICK[el.dataset.action] || V4.CLICK[el.dataset.action] || V5.CLICK[el.dataset.action] || V6.CLICK[el.dataset.action] || V7.CLICK[el.dataset.action] || V8.CLICK[el.dataset.action] || V9.CLICK[el.dataset.action];
  if (fn) { e.preventDefault(); fn(el, e); }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { const m = $("#overlay-root .modal-backdrop:last-child"); if (m && m.querySelector(".modal-x")) closeModal(m); }
  if (e.key === "Enter" && e.target.matches(".hist-row")) showOrderModal(e.target.dataset.id);
});

document.addEventListener("input", (e) => {
  const t = e.target;
  if (V6.onInput(t) || V3.onInput(t) || V4.onFormInput(t)) return;
  if (t.dataset.field && state.form && t.closest("#order-form")) {
    const f = CAT[state.form.cat].fields.find((x) => x.key === t.dataset.field);
    if (!f) return;
    let v = t.type === "checkbox" ? t.checked : t.value;
    if (f.type === "slider") {
      v = Number(v);
      t.style.setProperty("--fill", ((v - f.min) / (f.max - f.min)) * 100 + "%");
      $(`[data-val="${f.key}"]`).textContent = `${v} · ${f.labels[v - 1]}`;
      $$(".range-ticks i", t.parentElement).forEach((i, n) => i.classList.toggle("on", n + 1 === v));
    }
    state.form.details[f.key] = v;
    refreshPreview();
  } else if (t.id === "note") { state.form.note = t.value; refreshPreview(); }
  else if (t.id === "custom-min") { state.form.customMin = t.value; refreshPreview(); }
  else if (t.dataset.tipcustom) { tipDraft(t.dataset.tipcustom).customText = t.value; }
  else if (t.dataset.tipnote) { tipDraft(t.dataset.tipnote).note = t.value; }
  else if (t.dataset.draft) { (state.drafts[t.dataset.draft] ||= { stars: 0, comment: "" }).comment = t.value; }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (V6.onChange(t) || V6.onInput(t) || V3.onFormChange(t) || V3.onChange(t) || V4.onChange(t)) return;
  if (t.dataset.draftwall) (state.drafts[t.dataset.draftwall] ||= { stars: 0, comment: "" }).wall = t.checked;
  if (t.id === "sound-toggle") { state.sound = t.checked; LS.set("sound", t.checked ? "on" : "off"); if (t.checked) play("status", true); }
  if (t.id === "device-name") {
    state.device = t.value.trim() || guessDevice();
    LS.set("device", state.device);
    refreshPush(backend, state.role, state.device);
    toast("Gerätename gespeichert", state.device, { icon: "💾" });
  }
  if (t.id === "hist-person") { state.histPerson = t.value; updateHistory(); }
});

// ------------------------------------------------------------------ Countdown-Ticker
function tick() {
  const now = Date.now();
  if (serverMode()) V4.tick();
  for (const el of $$(".countdown[data-deadline]")) {
    const total = Number(el.dataset.total);
    const left = (new Date(el.dataset.deadline).getTime() - now) / 1000;
    const frac = Math.max(0, Math.min(1, left / total));
    const t = $(".cd-time", el);
    const l = $(".cd-label", el);
    const txt = left >= 0 ? mmss(left) : "+" + mmss(-left);
    if (t.textContent !== txt) t.textContent = txt;
    l.textContent = left >= 0 ? "verbleibend" : "überfällig";
    $(".ring", el).style.strokeDashoffset = String(100 - frac * 100);
    const danger = left < Math.min(60, total * 0.25) || left < total * 0.2;
    el.classList.toggle("warn", !danger && frac < 0.5);
    el.classList.toggle("danger", danger && left >= 0);
    el.classList.toggle("over", left < 0);
    el.closest(".order-card")?.classList.toggle("urgent", left < 0 || danger);
  }
  for (const el of $$("[data-rel]")) {
    const r = rel(el.dataset.rel);
    if (el.textContent !== r) el.textContent = r;
  }
}
setInterval(tick, 250);

// ------------------------------------------------------------------ Echtzeit-Ereignisse
function applyOrder(o, own = false) {
  const prev = state.orders.get(o.id);
  state.orders.set(o.id, o);
  if (!own && state.loaded) announce(o, prev);
  if (o.status === "abgeliefert" || o.rating != null) checkNewAchievements(own && state.role !== "lieferant");
  updateView();
}

function announce(o, prev) {
  const isL = state.role === "lieferant";
  if (prev?.status === "geplant" && o.status === "angefordert") prev = null; // wie ein neuer Auftrag
  if (!prev) {
    if (isL && o.status === "angefordert") {
      const m = buildMessage("new", o);
      toast(m.title, m.body, { icon: o.icon, tone: o.priority === "sofort" ? "red" : "gold", timeout: 9000, action: state.tab !== "auftraege" ? { label: "Ansehen", fn: () => setTab("auftraege") } : null });
      V3.orderSound(o.priority);
      vibrate(o.priority === "sofort" ? [100, 50, 100, 50, 200] : [80, 40, 80]);
    }
    return;
  }
  if (prev.status !== o.status) {
    if (!isL) {
      const type = { angenommen: "accepted", unterwegs: "enroute", abgeliefert: "delivered" }[o.status];
      if (type) {
        const m = buildMessage(type, o);
        toast(m.title, m.body, { icon: o.icon, tone: type === "delivered" ? "green" : "gold" });
        play(type === "delivered" ? "geliefert" : "status", state.sound);
        if (type === "delivered") confetti({ count: 120 });
      }
    } else if (o.status === "storniert") {
      const m = buildMessage("cancelled", o);
      toast(m.title, m.body, { icon: "❌", tone: "red" });
    }
  }
  if (prev.rating == null && o.rating != null && isL) {
    const m = buildMessage("rated", o);
    toast(m.title, m.body, { icon: "⭐", tone: "gold", timeout: 8000 });
    play("stern", state.sound);
    if (o.rating === 5) confetti({ count: 100 });
  }
}

async function reloadAll() {
  try {
    const [list, tips, profiles] = await Promise.all([
      backend.listOrders(),
      serverMode() ? backend.listTips().catch(() => null) : [],
      serverMode() ? backend.listProfiles().catch(() => null) : [],
    ]);
    if (tips) state.tips = new Map(tips.map((t) => [t.id, t]));
    if (profiles) state.profiles = profiles;
    const fresh = new Map(list.map((o) => [o.id, o]));
    if (state.loaded) for (const o of list) { const prev = state.orders.get(o.id); if (!prev || JSON.stringify(prev) !== JSON.stringify(o)) announce(o, prev); }
    state.orders = fresh;
    state.loaded = true;
    checkNewAchievements(true);
    updateView();
  } catch (e) {
    console.error(e);
    state.loaded = true;
    toast("Server nicht erreichbar", e.message, { tone: "red", icon: "📡", timeout: 8000 });
    updateView();
  }
}

// ------------------------------------------------------------------ Start
V3.initV3({
  state, backend, $, $$, esc, LS, toast, openModal, closeModal, confirmDialog, promptDialog, setTab, updateView, mountView,
  mountOrderForm, newForm, changeStatus, ordersArr, myProfile, serverMode, orderNo, fmtTime, fmtDate, rel, mmss,
  mountTips, updateTips, hubHTML: () => V8.hubHTML(),
});
V6.initV6({ state, backend, $, $$, esc, toast, serverMode, ordersArr, V4, tileByKey: (k) => V3.tileByKey(k), ordererName: () => V3.ordererName(), openOrderModal: (p) => V3.openOrderModal(p), queueOrder: (o) => V3.queueOrder(o) });
V5.initV5({ state, backend, $, $$, esc, toast, openModal, closeModal, updateView, myProfile, serverMode });
V7.initV7({
  state, backend, $, $$, esc, toast, openModal, closeModal, confirmDialog, promptDialog, pinDialog, pinHash, UI, rel, VERSION,
  deviceKind, qrSVG, scanQR, saveSession, localLogout: () => localLogout(), goStep: (s, x) => goStep(s, x),
  refreshSettings: () => { if (state.tab === "einstellungen") mountView(); },
});
setOrderLookup((id) => state.orders.get(id));
{
  const ctx = {
    state, backend, $, $$, esc, toast, openModal, closeModal, confirmDialog, updateView, updateBadges, myProfile, serverMode, ordersArr, orderNo, rel, fmtTime, UI, V4, isMine, applyOrder, qrSVG,
    quickTiles: () => V3.quickTiles(), orderFromTile: (t) => V3.orderFromTile(t), queueOrder: (o) => V3.queueOrder(o), openSheet: (t, who) => V6.openSheet(t, who),
    refreshStats: () => { lastStatsKey = ""; updateStats(); },
  };
  V8.initV8(ctx);
  V9.initV9(ctx);
}
V4.initV4({
  state, backend, $, $$, esc, toast, openModal, closeModal, confirmDialog, setTab, updateView, mountView, updateBadges,
  mountLiveList, updateLiveList, mountHistory, updateHistory, ordersArr, myProfile, serverMode, orderNo, fmtTime, rel, mmss,
  hubHTML: () => V8.hubHTML(), chatRowHTML: () => V8.chatRowHTML(),
  changeStatus, refreshPreview: () => refreshPreview(), highlight: (id) => highlight(id),
});

async function init() {
  registerSW().then((reg) => {
    if (!reg) return;
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => {
        if (w.state === "installed" && navigator.serviceWorker.controller) {
          toast("Update verfügbar", "Eine neue Version ist bereit.", { icon: "✨", action: { label: "Neu laden", fn: () => location.reload() }, timeout: 15000 });
        }
      });
    });
  });
  navigator.serviceWorker?.addEventListener("message", (e) => {
    if (e.data?.type === "push") window.__lastPush = e.data.payload;
    if (e.data?.type === "open-order") { const id = e.data.orderId; if (id) setTimeout(() => highlight(id), 300); }
    if (e.data?.type === "accept") V3.acceptFromPush(Number(e.data.orderId));
  });

  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); state.installPrompt = e; if (state.tab === "einstellungen") mountView(); });
  window.addEventListener("resize", moveGlider);

  backend.onStatus((s) => { state.conn = s; renderConn(); });
  backend.onChange((o, kind) => { if (kind === "reload") { reloadAll(); V3.loadAll().then(updateView); V8.loadAll(); } else if (o) applyOrder(o); });
  backend.onSettings((s) => {
    state.settings = s;
    if (!serverMode() && state.tab === "bestellen" && $("#who") && state.form) {
      if (!s.names.includes(state.form.orderer)) state.form.orderer = s.names[0];
      $("#who").innerHTML = whoHTML();
    }
    if (state.tab === "einstellungen") updateSettings($("#view"));
  });
  backend.onTips((t) => applyTip(t));
  backend.onTable((table, p) => { if (!V8.onTable(table) && !V4.onTable(table, p)) V3.onTable(table, p); });
  backend.onProfiles(() => backend.listProfiles().then((p) => { state.profiles = p; if (state.tab === "einstellungen") updateSettings($("#view")); }).catch(() => {}));
  backend.onNotify(async (type, o) => {
    // Demo-Modus: Benachrichtigung zeigen, wenn diese Rolle gemeint ist
    if (TARGET[type] !== state.role) return;
    const m = buildMessage(type, o);
    if (document.visibilityState !== "visible") localNotify(m.title, m.body, `order-${o.id}`);
  });

  try {
    await backend.init();
    // zuerst das Geraet melden: verbindet die unsichtbare Anmeldung mit dem Profil (ohne Zutun)
    await helloSession();
    state.settings = await backend.getSettings();
    if (serverMode()) state.profiles = await backend.listProfiles().catch(() => []);
  } catch (e) {
    console.error(e);
    toast("Verbindung fehlgeschlagen", e.message, { tone: "red", icon: "📡", timeout: 9000 });
  }

  const splash = $("#splash");
  splash.classList.add("done");
  setTimeout(() => splash.remove(), 700);

  const params = new URLSearchParams(location.search);
  const linkCode = (params.get("link") || "").replace(/\D/g, "").slice(0, 6);
  const joinCode = (params.get("join") || "").replace(/\D/g, "").slice(0, 6);
  if (linkCode || joinCode) history.replaceState(null, "", location.pathname);
  if (serverMode() && !state.session) {
    // Neu: jedes Geraet gehoert zu einem Profil in einer Familie
    renderShell();
    $("#view").innerHTML = "";
    showAccountSetup({ step: linkCode ? "connect" : joinCode ? "join" : "welcome", code: linkCode || joinCode });
  } else if (state.role) {
    state.tab = params.get("tab") || LS.get("tab." + state.role) || tabsFor(state.role)[0].id;
    if (!tabsFor(state.role).some((t) => t.id === state.tab)) state.tab = tabsFor(state.role)[0].id;
    renderShell();
    mountView();
    refreshPush(backend, state.role, state.device);
    if (joinCode) toast("Du bist schon in einer Familie", `Dieses Gerät gehört zu „${esc(state.session?.family?.name || "")}“. Zum Wechseln: Mehr → Familie verlassen.`, { icon: "🏡", timeout: 9000 });
    if (linkCode) toast("Schon verknüpft", `Dieses Gerät gehört bereits zu „${myProfile()?.name || ""}“. Zum Wechseln: Mehr → Abmelden.`, { icon: "🔗" });
  } else {
    renderShell();
    $("#view").innerHTML = "";
    showOnboarding();
  }
  await reloadAll();
  await V3.loadAll();
  await V4.loadAll();
  await V8.loadAll();
  if (state.session && params.get("bestellen")) V8.handleOrderLink(params.get("bestellen"));
  if (state.session && params.get("open") === "pinnwand") { V8.openPage("pinnwand"); history.replaceState(null, "", location.pathname); }
  if (serverMode()) V4.startTyping();
  { const gift = new URLSearchParams(location.search).get("gift"); if (serverMode()) setTimeout(() => V5.showPendingGift(gift), 900); }
  { const th = new URLSearchParams(location.search).get("thread"); if (th && /^(family|o\d+)$/.test(th)) { state.chatThread = th; if (state.tab === "chat") mountView(); } }
  updateView();
  V3.refreshTheme();
  {
    const ps = new URLSearchParams(location.search);
    const acc = Number(ps.get("accept"));
    if (acc) V3.acceptFromPush(acc);
    const rep = Number(ps.get("report"));
    if (rep) setTimeout(() => V3.openReport(rep), 400);
    if (ps.get("seg")) { state.rewardSeg = ps.get("seg"); if (state.tab === "trinkgeld") mountView(); }
    if (acc || rep || ps.get("seg") || ps.get("tab")) history.replaceState(null, "", location.pathname);
  }

  const q = new URLSearchParams(location.search).get("order");
  if (q) setTimeout(() => highlight(Number(q)), 400);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      backend.reconnect?.();
      if (backend.mode === "demo") reloadAll();
      if (state.session) helloSession().then((r) => { if (r === "removed") localLogout(); });
      if (state.role !== "lieferant") navigator.clearAppBadge?.().catch(() => {});
    }
  });
}

function highlight(id) {
  const card = $(`.order-card[data-id="${id}"]`);
  if (card) { card.scrollIntoView({ behavior: "smooth", block: "center" }); card.classList.add("spot"); setTimeout(() => card.classList.remove("spot"), 2500); }
  else if (state.orders.has(id)) showOrderModal(id);
}

init();
