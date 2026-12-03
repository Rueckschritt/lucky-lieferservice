// Lucky Industries – Benachrichtigungs-Einstellungen & Bestell-Bottom-Sheet
import { CAT, ICONS, UI, summarize, titleFor, GROUP_OF, PRIORITIES } from "./catalog.js";
import { play, sparkle, vibrate } from "./effects.js";

let C;
export function initV6(ctx) { C = ctx; }

// ================================================================== Benachrichtigungen
export const DEFAULT_EVENTS = {
  auftraggeber: { delivered: true },
  lieferant: { new: true, reminder: true, snooze: true, tip: true, voucher_gift: true },
};
const EVENTS = {
  auftraggeber: [
    ["delivered", "✅ Abgeliefert – jetzt bewerten"],
    ["accepted", "✋ Auftrag angenommen"],
    ["enroute", "🛵 Unterwegs"],
    ["overdue", "🔴 Frist überfällig"],
    ["voucher_request", "🎟️ Lieferant möchte Gutschein einlösen"],
    ["voucher_gift", "🎁 Gutschein geschenkt bekommen"],
    ["chat", "💬 Chat-Nachrichten"],
    ["note", "📝 Neue Notiz an der Familien-Pinnwand"],
    ["report", "📊 Wochenbericht (So 18 Uhr)"],
  ],
  lieferant: [
    ["new", "🛎️ Neuer Auftrag"],
    ["reminder", "⏰ Frist läuft bald ab (letzte Erinnerung)"],
    ["reminder_extra", "⏰ Frühere Frist-Erinnerungen (z. B. 1 Tag vorher)"],
    ["snooze", "⏰ „Später erinnern“"],
    ["overdue", "🔴 Frist überfällig"],
    ["tip", "💰 Trinkgeld erhalten"],
    ["voucher_gift", "🎁 Gutschein bekommen"],
    ["voucher_decision", "🎟️ Gutschein bestätigt / abgelehnt"],
    ["rated", "⭐ Bewertung erhalten"],
    ["cancelled", "❌ Auftrag storniert"],
    ["chat", "💬 Chat-Nachrichten"],
    ["note", "📝 Neue Notiz an der Familien-Pinnwand"],
  ],
};
let prefs = { mode: "wichtig", events: {} };
const wants = (ev) => (typeof prefs.events?.[ev] === "boolean" ? prefs.events[ev] : prefs.mode === "alles" ? true : !!DEFAULT_EVENTS[C.state.role]?.[ev]);

export function notifyCardHTML() {
  if (!C.serverMode() || !C.state.session) return "";
  const list = EVENTS[C.state.role] || [];
  return `<div class="card set-card notify-card" id="notify-card">
    <h3 class="card-title">${UI.bell} Was soll eine Push-Nachricht schicken?</h3>
    <div class="nf-mode">${[["wichtig", "🔕 Nur das Wichtigste", "Standard"], ["alles", "🔔 Alles", ""]].map(([id, l, s]) => `<button class="nf-btn ${prefs.mode === id ? "on" : ""}" data-action="nf-mode" data-value="${id}"><b>${l}</b>${s ? `<small>${s}</small>` : ""}</button>`).join("")}</div>
    <ul class="nf-list">${list.map(([ev, l]) => `<li><label class="set-row"><div><b>${l}</b>${DEFAULT_EVENTS[C.state.role]?.[ev] ? `<small>wichtig</small>` : ""}</div><input type="checkbox" class="switch" data-nf="${ev}" ${wants(ev) ? "checked" : ""}></label></li>`).join("")}</ul>
    <p class="muted tiny">In der App siehst du trotzdem alles live – nur ohne Push. Mehrere Nachrichten kurz hintereinander werden zusammengefasst (z. B. „3 neue Aufträge“). Gilt für dieses Gerät.</p>
  </div>`;
}
export async function loadPrefs() {
  if (!C.state.session) return;
  try {
    const p = await C.backend.rpc("device_get_notify_prefs", { p_token: C.state.session.token });
    prefs = { mode: p?.mode || "wichtig", events: p?.events || {} };
    const card = C.$("#notify-card");
    if (card) card.outerHTML = notifyCardHTML();
  } catch {}
}
async function savePrefs(msg) {
  try {
    prefs = await C.backend.rpc("device_set_notify_prefs", { p_token: C.state.session.token, p_prefs: prefs });
    const card = C.$("#notify-card");
    if (card) card.outerHTML = notifyCardHTML();
    if (msg) C.toast(msg, "", { icon: "🔔", timeout: 2200 });
  } catch (e) { C.toast("Nicht gespeichert", e.message, { tone: "red" }); }
}
export function onChange(t) {
  if (!t.dataset.nf) return false;
  prefs.events = { ...prefs.events, [t.dataset.nf]: t.checked };
  savePrefs(t.checked ? "Push an" : "Push aus");
  return true;
}

// ================================================================== Bottom-Sheet
// Die EINE wichtigste Einstellung je Auftragsart
const PRIMARY = {
  kaffee: { field: "staerke" }, tee: { field: "sorte" }, wasser: { field: "art" }, snack: { field: "art" },
  aufraeumen: { special: "limit" }, muell: { field: "tonnen" }, einkaufen: { field: "liste" },
  lernen: { special: "study" }, hund: { field: "aufgabe" },
};
const CUSTOM_PRIMARY = { Zeitlimit: "limit", "Priorität": "prio", Notiz: "note" };
const LIMITS = [[600, "10 Min."], [900, "15 Min."], [1800, "30 Min."], [3600, "1 Std."], ["frist", "Bis heute Abend"], ["kein", "∞ Kein Timer"]];
const mode = (arr) => {
  const m = new Map();
  for (const x of arr) if (x !== undefined && x !== null && x !== "") m.set(JSON.stringify(x), (m.get(JSON.stringify(x)) || 0) + 1);
  const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? JSON.parse(best[0]) : undefined;
};

let S = null; // aktueller Sheet-Zustand

function primaryOf(t) {
  if (t.category === "sonstiges") return { special: CUSTOM_PRIMARY[t.details?.__primary] || "limit" };
  const p = PRIMARY[t.category] || { special: "limit" }, fixed = t.details?.__fixed || [];
  if (!p.field || !fixed.includes(p.field)) return p;
  const other = CAT[t.category].fields.find((f) => ["slider", "choice"].includes(f.type) && !fixed.includes(f.key));
  return other ? { field: other.key } : { special: "limit" };
}

export function openSheet(tile, orderer) {
  const mine = C.ordersArr().filter((o) => o.orderer === orderer && o.category === tile.category && o.status !== "storniert" && (tile.category !== "sonstiges" || o.title === tile.title) && (o.details?.__item ?? null) === (tile.details?.__item ?? null));
  const last = mine[0];
  const details = structuredClone(tile.details || {});
  const prim = primaryOf(tile);
  // Vorauswahl: was diese Person am haeufigsten nimmt
  if (prim.field) { const m = mode(mine.map((o) => o.details?.[prim.field])); if (m !== undefined) details[prim.field] = m; }
  const kindMode = mode(mine.map((o) => o.timer_kind)) || tile.timer_kind || (tile.category === "lernen" ? "kein" : "minuten");
  S = {
    tile, orderer, details, prim,
    timerKind: kindMode,
    limit: mode(mine.filter((o) => o.timer_kind === "minuten").map((o) => o.time_limit_sec)) || tile.time_limit_sec || 600,
    study: mode(mine.map((o) => o.study_minutes)) || tile.study_minutes || (tile.category === "lernen" ? 45 : null),
    prio: "normal", photo: !!tile.photo_required, note: "", startMode: "jetzt", startTime: "18:00", open: false,
    lastText: last ? `Zuletzt: ${last.summary || last.title} · ${new Date(last.created_at).toLocaleDateString("de-DE", { day: "numeric", month: "short" })}` : "Noch nie bestellt – leg los!",
  };
  const root = document.createElement("div");
  root.className = "sheet-backdrop";
  root.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${C.esc(tile.title)} bestellen">
    <div class="sheet-grip" aria-hidden="true"><i></i></div>
    <div class="sheet-scroll" id="sheet-scroll"></div>
    <div class="sheet-foot"><button class="btn btn-gold btn-xl btn-shine sheet-order" data-action="sheet-order"><span>Bestellen</span><span class="so-icon">${UI.box}</span></button></div>
  </div>`;
  document.body.appendChild(root);
  document.body.classList.add("sheet-open");
  requestAnimationFrame(() => root.classList.add("open"));
  root.addEventListener("click", (e) => { if (e.target === root) closeSheet(); });
  enableSwipe(root);
  renderSheet();
}

export function closeSheet(instant = false) {
  const root = C.$(".sheet-backdrop");
  if (!root) return;
  root.classList.remove("open");
  root.classList.add("closing");
  document.body.classList.remove("sheet-open");
  setTimeout(() => root.remove(), instant ? 0 : 320);
  S = null;
}

function bigChoice(key, options, value, multi = false) {
  return `<div class="sh-choices ${options.length > 4 ? "many" : ""}">${options.map((o) => {
    const on = multi ? (value || []).includes(o) : String(value) === String(o);
    return `<button class="sh-choice ${on ? "on" : ""}" data-action="sheet-pick" data-key="${C.esc(key)}" data-value="${C.esc(o)}">${C.esc(o)}</button>`;
  }).join("")}</div>`;
}

function primaryHTML() {
  const { prim, details, tile } = S;
  const cat = CAT[tile.category];
  if (prim.field) {
    const f = cat.fields.find((x) => x.key === prim.field);
    const v = details[f.key];
    if (f.type === "slider") {
      return `<p class="sh-label">${f.label} <b>${v} · ${f.labels[v - 1]}</b></p>
        <div class="sh-steps">${[...Array(f.max - f.min + 1)].map((_, i) => { const n = f.min + i; return `<button class="sh-step ${n <= v ? "fill" : ""} ${n === Number(v) ? "on" : ""}" data-action="sheet-pick" data-key="${f.key}" data-value="${n}" aria-label="${f.label} ${n}">${n}</button>`; }).join("")}</div>`;
    }
    if (f.type === "choice") return `<p class="sh-label">${f.label}</p>${bigChoice(f.key, f.options, v)}`;
    if (f.type === "multi") return `<p class="sh-label">${f.label}</p>${bigChoice(f.key, f.options, v, true)}`;
    if (f.type === "textarea") return `<p class="sh-label">${f.label}</p><textarea class="input sh-text" rows="4" data-sheet="${f.key}" placeholder="${C.esc(f.placeholder || "")}">${C.esc(v || "")}</textarea>`;
    return `<p class="sh-label">${f.label}</p><input class="input sh-text" data-sheet="${f.key}" value="${C.esc(v || "")}" placeholder="${C.esc(f.placeholder || "")}">`;
  }
  if (prim.special === "study") return `<p class="sh-label">📚 Lernzeit</p>${bigChoice("__study", ["25 Min.", "45 Min.", "60 Min.", "90 Min."], `${S.study} Min.`)}`;
  if (prim.special === "prio") return `<p class="sh-label">Priorität</p>${prioHTML()}`;
  if (prim.special === "note") return `<p class="sh-label">Notiz</p><textarea class="input sh-text" rows="3" data-sheet="__note" placeholder="Was genau?">${C.esc(S.note)}</textarea>`;
  return `<p class="sh-label">⏱ Zeitlimit</p>${limitHTML()}`;
}
const limitValue = () => (S.timerKind === "kein" ? "kein" : S.timerKind === "frist" ? "frist" : S.limit);
const limitHTML = () => `<div class="sh-choices many">${LIMITS.map(([v, l]) => `<button class="sh-choice ${String(limitValue()) === String(v) ? "on" : ""}" data-action="sheet-limit" data-value="${v}">${l}</button>`).join("")}</div>`;
const prioHTML = () => `<div class="sh-choices">${PRIORITIES.map((p) => `<button class="sh-choice p-${p.id} ${S.prio === p.id ? "on" : ""}" data-action="sheet-prio" data-value="${p.id}">${p.emoji} ${p.label}</button>`).join("")}</div>`;

function renderSheet() {
  const box = C.$("#sheet-scroll");
  if (!box || !S) return;
  const t = S.tile;
  const summary = summarize(t.category, S.details);
  box.innerHTML = `
    <div class="sh-hero cat-${t.category}">
      <span class="sh-icon">${ICONS[t.category] || ICONS.sonstiges}</span>
      <div><h2>${C.esc(t.title)}</h2><p>${C.esc(S.lastText)}</p>${summary ? `<small>${C.esc(summary)}</small>` : ""}</div>
    </div>
    <div class="sh-primary">${primaryHTML()}</div>
    <button class="sh-more ${S.open ? "open" : ""}" data-action="sheet-more" aria-expanded="${S.open}">⚙️ Einstellungen <span>${S.open ? "▲" : "▼"}</span></button>
    <div class="sh-settings" ${S.open ? "" : "hidden"}>
      ${S.prim.special !== "limit" ? `<p class="sh-label">⏱ Zeit</p>${limitHTML()}` : ""}
      ${S.prim.special !== "prio" ? `<p class="sh-label">Priorität</p>${prioHTML()}` : ""}
      <p class="sh-label">📅 Start</p>
      <div class="sh-choices">${[["jetzt", "Jetzt"], ["heute", "Heute später"], ["morgen", "Morgen"]].map(([id, l]) => `<button class="sh-choice ${S.startMode === id ? "on" : ""}" data-action="sheet-start" data-value="${id}">${l}</button>`).join("")}</div>
      ${S.startMode !== "jetzt" ? `<label class="field toggle-row sh-row"><span class="f-label">Uhrzeit</span><input class="input input-sm" type="time" data-sheet="__time" value="${S.startTime}"></label>` : ""}
      <label class="field toggle-row sh-row"><span class="f-label">📸 Foto beim Abliefern verlangen</span><input type="checkbox" class="switch" data-sheet="__photo" ${S.photo ? "checked" : ""}></label>
      ${S.prim.special !== "note" ? `<p class="sh-label">Notiz</p><textarea class="input" rows="2" data-sheet="__note" placeholder="z. B. in die blaue Tasse 💙">${C.esc(S.note)}</textarea>` : ""}
      <button class="link-btn sh-all" data-action="sheet-all">Alle Optionen (Details, Checkliste, Anhänge, Wiederholen …) →</button>
    </div>`;
}

function enableSwipe(root) {
  const sheet = C.$(".sheet", root);
  let y0 = null, dy = 0, t0 = 0;
  const scroller = () => C.$("#sheet-scroll", root);
  sheet.addEventListener("touchstart", (e) => {
    const inGrip = e.target.closest(".sheet-grip");
    if (!inGrip && scroller().scrollTop > 0) return;
    if (e.target.closest("textarea,input")) return;
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now();
    sheet.style.transition = "none";
  }, { passive: true });
  sheet.addEventListener("touchmove", (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (dy > 0) sheet.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  sheet.addEventListener("touchend", () => {
    if (y0 == null) return;
    const v = dy / Math.max(1, Date.now() - t0);
    sheet.style.transition = "";
    if (dy > 110 || (dy > 30 && v > 0.6)) { sheet.style.transform = `translateY(100%)`; closeSheet(); }
    else sheet.style.transform = "";
    y0 = null;
  });
}

function buildOrder() {
  const t = S.tile;
  const f = {
    startMode: S.startMode, startTime: S.startTime, startDate: null, timerKind: S.timerKind, fristMode: "heute", fristDate: null, fristTime: "20:00",
    group: t.group_id || GROUP_OF[t.category] || "sonstiges", checklist: (t.checklist || []).map((c) => ({ t: c.t, done: false })),
    cat: t.category, studyMinutes: t.category === "lernen" ? S.study : null, attachments: [],
  };
  const err = C.V4.validate(f, S.limit);
  if (err) { C.toast("Bitte prüfen", err, { tone: "red", icon: "📅" }); return null; }
  return {
    category: t.category, title: t.category === "sonstiges" ? t.title : titleFor(t.category, S.details), icon: t.icon || CAT[t.category]?.emoji || "📦",
    orderer: S.orderer, details: S.details, summary: summarize(t.category, S.details) || t.summary || "",
    note: S.note.trim() || null, priority: S.prio, photo_required: S.photo,
    ...C.V4.orderExtras(f, S.limit),
  };
}

export const CLICK = {
  "nf-mode": (el) => {
    prefs = { mode: el.dataset.value, events: {} };
    savePrefs(el.dataset.value === "alles" ? "Alle Push-Nachrichten an" : "Nur noch das Wichtigste 🔕");
  },
  "sheet-open": (el) => { const t = C.tileByKey(el.dataset.key); if (t) { play("klick", C.state.sound); openSheet(t, C.ordererName()); } },
  "sheet-pick": (el) => {
    const k = el.dataset.key, v = el.dataset.value;
    if (k === "__study") S.study = parseInt(v, 10);
    else {
      const f = CAT[S.tile.category].fields.find((x) => x.key === k);
      if (f?.type === "multi") { const a = S.details[k] || []; S.details[k] = a.includes(v) ? a.filter((x) => x !== v) : [...a, v]; }
      else S.details[k] = f?.type === "slider" ? Number(v) : v;
    }
    vibrate(8);
    renderSheet();
  },
  "sheet-limit": (el) => {
    const v = el.dataset.value;
    if (v === "kein" || v === "frist") S.timerKind = v; else { S.timerKind = "minuten"; S.limit = Number(v); }
    renderSheet();
  },
  "sheet-prio": (el) => { S.prio = el.dataset.value; if (S.prio === "sofort") vibrate(30); renderSheet(); },
  "sheet-start": (el) => {
    S.startMode = el.dataset.value;
    if (S.startMode === "heute") { const d = new Date(Date.now() + 3600e3); S.startTime = `${String(d.getHours()).padStart(2, "0")}:00`; }
    if (S.startMode === "morgen") S.startTime = "08:00";
    renderSheet();
  },
  "sheet-more": () => { S.open = !S.open; renderSheet(); if (S.open) setTimeout(() => C.$(".sh-settings")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); },
  "sheet-all": () => {
    const t = S.tile;
    const prefill = { ...t, details: S.details, priority: S.prio, photo_required: S.photo, note: S.note, timer_kind: S.timerKind, time_limit_sec: S.limit, study_minutes: S.study, orderer: S.orderer };
    closeSheet(true);
    C.openOrderModal(prefill);
  },
  "sheet-order": (el) => {
    const order = buildOrder();
    if (!order) return;
    el.classList.add("sent");
    sparkle(el, 14);
    vibrate(25);
    setTimeout(() => { closeSheet(); C.queueOrder(order); }, 380);
  },
};

export function onInput(t) {
  if (!S || !t.dataset.sheet) return false;
  const k = t.dataset.sheet;
  if (k === "__note") S.note = t.value;
  else if (k === "__time") S.startTime = t.value;
  else if (k === "__photo") S.photo = t.checked;
  else S.details[k] = t.value;
  return true;
}
