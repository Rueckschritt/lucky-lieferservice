// Lucky Industries – Version 3: Schnellbestellung, Wiederholungen, Fotos, Rekorde, Punkte, Shop,
// Gutscheine, Wochenbericht, Saison-Themes, Sound-Einstellungen.
// Wird von app.js mit einem Kontext-Objekt (Helfer & Zustand) initialisiert.
import { CAT, CATEGORIES, ICONS, UI, summarize, titleFor, GROUP_OF } from "./catalog.js";
import { favorites, records, isNewRecord, scheduleText, voucherStatus, VOUCHER_LABEL, POINT_RULES, WD } from "./logic.js";
import { play, playOrderSound, setVolume, SOUND_CHOICES, DEFAULT_SOUNDS, unlockAudio, confetti, coins, sparkle, vibrate } from "./effects.js";
import { THEMES, detectTheme, applyTheme } from "./themes.js";
import { euro } from "./tips.js";
import * as V5 from "./v5.js";

let C; // Kontext aus app.js
export function initV3(ctx) {
  C = ctx;
  setVolume(soundPrefs().volume);
  addEventListener("pagehide", flushPending);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushPending(); });
}

// ================================================================== Einstellungen (pro Geraet)
export function soundPrefs() {
  let p = {};
  try { p = JSON.parse(localStorage.getItem("lucky.soundPrefs")) || {}; } catch {}
  return { on: p.on ?? localStorage.getItem("lucky.sound") !== "off", volume: p.volume ?? 0.8, sounds: { ...DEFAULT_SOUNDS, ...(p.sounds || {}) } };
}
function saveSoundPrefs(p) {
  localStorage.setItem("lucky.soundPrefs", JSON.stringify(p));
  localStorage.setItem("lucky.sound", p.on ? "on" : "off");
  C.state.sound = p.on;
  setVolume(p.volume);
}
export function orderSound(priority) { playOrderSound(priority, soundPrefs()); }

const themeMode = () => localStorage.getItem("lucky.themeMode") || "auto";
export function currentTheme() {
  const m = themeMode();
  if (m === "off") return null;
  if (m === "auto") return detectTheme(new Date(), C.state.profiles);
  return { id: m, names: [C.myProfile()?.name || "dich"] };
}
export function refreshTheme() {
  const t = currentTheme();
  applyTheme(t);
  if (!t) return;
  const key = `lucky.themeHello.${t.id}.${new Date().toDateString()}`;
  if (localStorage.getItem(key)) return;
  localStorage.setItem(key, "1");
  setTimeout(() => {
    if (t.id === "geburtstag") {
      confetti({ count: 160 });
      C.toast(`🎂 Alles Gute zum Geburtstag, ${t.names.join(" & ")}!`, "Lucky Industries wünscht einen glücklichen Tag 🍀", { icon: "🎉", timeout: 9000 });
    } else C.toast(THEMES[t.id].label, THEMES[t.id].banner, { icon: "✨", timeout: 7000 });
  }, 1500);
}

// ================================================================== Schnellbestellung
let pending = null;

export function ordererName() {
  const s = C.state;
  // Server: immer das eigene Profil – keine Auswahl mehr
  if (C.serverMode()) return C.myProfile()?.name || "";
  if (!s.quickWho || !s.settings.names.includes(s.quickWho)) s.quickWho = C.myProfile()?.role === "auftraggeber" ? C.myProfile().name : s.settings.names[0];
  return s.quickWho || "Mama";
}

// Angeheftete Kacheln (📌) pro Geraet und Person
const pinKey = () => "lucky.pins." + ordererName();
function pins() { try { return JSON.parse(localStorage.getItem(pinKey())) || []; } catch { return []; } }
function setPins(p) { localStorage.setItem(pinKey(), JSON.stringify(p)); }

export function quickTiles() {
  const all = favorites(C.ordersArr(), ordererName(), 30);
  const p = pins();
  const pinned = p.map((k) => all.find((t) => t.key === k)).filter(Boolean).map((t) => ({ ...t, pinned: true }));
  const rest = all.filter((t) => !p.includes(t.key));
  return [...pinned, ...rest].slice(0, Math.max(8, pinned.length));
}

export function mountQuick(view) {
  const who = ordererName();
  const names = C.state.settings.names;
  view.innerHTML = `<section class="page quick-page">
    <div class="page-head"><div><p class="eyebrow">Schnellbestellung</p><h1>Was darf's sein, ${C.esc(who)}?</h1></div>
      ${!C.serverMode() && names.length > 1 ? `<div class="who-switch">${names.map((n) => `<button class="chip chip-sm ${n === who ? "on" : ""}" data-action="quick-who" data-value="${C.esc(n)}">${C.esc(n)}</button>`).join("")}</div>` : ""}</div>
    ${C.hubHTML()}
    <div class="quick-grid" id="quick-grid"></div>
    <button class="quick-new" data-action="quick-new"><span>${UI.plus}</span><div><b>Eigener Auftrag</b><small>Alle Optionen: Details, Zeitlimit, Priorität, Foto, Wiederholen</small></div></button>
    <section class="recurring-box">
      <div class="rb-head"><h3>🔁 Wiederkehrende Aufträge</h3><button class="btn btn-ghost btn-sm" data-action="rec-new">＋ Neu</button></div>
      <div id="rec-list"></div>
    </section>
  </section>`;
  C.$("#quick-grid").classList.add("anim");
  updateQuick();
  setTimeout(() => C.$("#quick-grid")?.classList.remove("anim"), 900);
}

export function updateQuick() {
  const grid = C.$("#quick-grid");
  if (!grid) return;
  const tiles = quickTiles();
  const unpinned = tiles.filter((t) => !t.pinned);
  // die meistbestellte Kachel ist gross – aber nur, wenn sie wirklich vorne liegt (kein Gleichstand)
  const topKey = unpinned[0]?.fav && unpinned[0].count > (unpinned[1]?.count || 0) && unpinned[0].count >= 2 ? unpinned[0].key : null;
  const html = tiles.map((t, i) => `<div class="qtile ${t.key === topKey ? "top" : ""} ${t.pinned ? "pinned" : ""}" style="animation-delay:${i * 45}ms">
      <button class="qt-main" data-action="sheet-open" data-key="${C.esc(t.key)}" aria-label="${C.esc(t.title)} bestellen">
        ${t.fav ? `<span class="qt-fav">${t.key === topKey ? "👑" : "⭐"} ${t.count}×</span>` : ""}
        <span class="qt-icon cat-${t.category}">${ICONS[t.category] || ICONS.sonstiges}</span>
        <b>${C.esc(t.title)}</b>
      </button>
      <button class="qt-pin ${t.pinned ? "on" : ""}" data-action="quick-pin" data-key="${C.esc(t.key)}" aria-label="${t.pinned ? "Lösen" : "Oben anheften"}" aria-pressed="${!!t.pinned}">📌</button>
    </div>`).join("");
  if (grid.dataset.html !== html) { grid.innerHTML = html; grid.dataset.html = html; }
  updateRecurringList();
}

export function tileByKey(key) { return quickTiles().find((t) => t.key === key); }

export function orderFromTile(t) {
  return {
    category: t.category, title: t.title, icon: t.icon || CAT[t.category]?.emoji || "📦", orderer: ordererName(),
    details: t.details, summary: t.summary || summarize(t.category, t.details), note: t.note || null,
    time_limit_sec: t.time_limit_sec || 600, priority: t.priority || "normal", photo_required: !!t.photo_required,
    timer_kind: t.timer_kind || (t.category === "lernen" ? "kein" : "minuten"), group_id: t.group_id || GROUP_OF[t.category] || "sonstiges",
    checklist: t.checklist || [], study_minutes: t.study_minutes || (t.category === "lernen" ? 45 : null),
  };
}

function quickOrder(el) {
  const t = tileByKey(el.dataset.key);
  if (!t) return;
  el.closest(".qtile")?.classList.remove("ordered"); void el.offsetWidth; el.closest(".qtile")?.classList.add("ordered");
  sparkle(el, 10);
  play("klick", C.state.sound);
  vibrate(25);
  queueOrder(orderFromTile(t));
}

/** Bestellung mit 5 Sekunden "Rueckgaengig" abschicken */
export function queueOrder(order) {
  flushPending();
  const toastEl = C.toast(`${order.icon} ${order.title} bestellt`, "Wird in 5 Sekunden gesendet …", {
    icon: "🛎️", timeout: 5000, action: { label: "Rückgängig", fn: () => undo() },
  });
  pending = { order, toastEl, timer: setTimeout(() => flushPending(), 5000) };
}

function undo() {
  if (!pending) return;
  clearTimeout(pending.timer);
  pending = null;
  C.toast("Rückgängig gemacht", "Es wurde nichts bestellt.", { icon: "↩️", timeout: 2500 });
}

async function flushPending() {
  if (!pending) return;
  const { order, timer, toastEl } = pending;
  pending = null;
  clearTimeout(timer);
  toastEl?.remove();
  try {
    const saved = await C.backend.createOrder(order);
    C.state.orders.set(saved.id, saved);
    C.backend.notify("new", saved);
    play("neu", C.state.sound);
    C.toast(`${C.orderNo(saved.id)} ist raus!`, `${saved.icon} ${saved.title} für ${saved.orderer} – der Lieferant wird benachrichtigt.`, { icon: "🚀", tone: "gold", action: { label: "Live ansehen", fn: () => C.setTab("aktiv") } });
    C.updateView();
  } catch (e) {
    C.toast("Bestellung fehlgeschlagen", e.message, { tone: "red", icon: "⚠️" });
  }
}

// Detail-Menue (volles Formular im Modal)
export function openOrderModal(prefill = {}) {
  const f = C.newForm();
  Object.assign(f, {
    cat: prefill.category || f.cat,
    details: prefill.details ? structuredClone(prefill.details) : f.details,
    limit: prefill.time_limit_sec || f.limit,
    prio: prefill.priority || "normal",
    timerKind: prefill.timer_kind || undefined,
    group: prefill.group_id || undefined,
    checklist: prefill.checklist ? prefill.checklist.map((c) => ({ t: c.t, done: false })) : undefined,
    studyMinutes: prefill.study_minutes ?? undefined,
    attachments: prefill.attachments ? [...prefill.attachments] : undefined,
    photo: !!prefill.photo_required,
    note: prefill.note || "",
    orderer: prefill.orderer || ordererName(),
    repeat: prefill.repeat || { kind: "aus", days: [1, 2, 3, 4, 5], time: "07:00", now: false },
    recurringId: prefill.recurringId || null,
  });
  if (![300, 600, 900, 1800].includes(f.limit)) { f.custom = true; f.customMin = String(Math.round(f.limit / 60)); }
  C.state.form = f;
  const m = C.openModal(`<div id="order-modal-body"></div>`, { cls: "order-modal-wrap" });
  C.mountOrderForm(C.$("#order-modal-body", m));
  C.$("#order-modal-body .page-head h1", m).textContent = f.recurringId ? "Wiederholung bearbeiten" : "Auftrag anpassen";
  refreshRepeatUI();
}
export function closeOrderModal() {
  const m = C.$("#order-modal-body")?.closest(".modal-backdrop");
  if (m) C.closeModal(m);
}

/** Zusatz-Schritte im Formular: Foto + Wiederholen */
export function extraStepsHTML() {
  const f = C.state.form;
  const r = f.repeat || { kind: "aus", days: [1, 2, 3, 4, 5], time: "07:00", now: false };
  f.repeat = r;
  return `<div class="step"><h3><span class="num">5</span>Foto beim Abliefern</h3>
      <label class="field toggle-row"><span class="f-label">📸 Foto beim Abliefern verlangen</span><input type="checkbox" class="switch" id="photo-req" ${f.photo ? "checked" : ""}></label>
      <p class="muted tiny">Der Lieferant muss dann ein Foto machen oder hochladen. Nur die Familie kann es sehen.</p></div>
    <div class="step"><h3><span class="num">6</span>Wiederholen 🔁</h3>
      <div class="seg-chips" id="rep-kinds">${[["aus", "Einmalig"], ["taeglich", "Täglich"], ["wochentage", "An Wochentagen"], ["woechentlich", "Wöchentlich"]].map(([id, l]) => `<button type="button" class="chip ${r.kind === id ? "on" : ""}" data-action="rep-kind" data-value="${id}">${l}</button>`).join("")}</div>
      <div class="rep-opts" id="rep-opts">
        <div class="seg-chips rep-days" id="rep-days">${WD.map((d, i) => `<button type="button" class="chip chip-sm ${r.days.includes(i + 1) ? "on" : ""}" data-action="rep-day" data-value="${i + 1}">${d}</button>`).join("")}</div>
        <label class="field toggle-row"><span class="f-label">Uhrzeit</span><input class="input input-sm" type="time" id="rep-time" value="${r.time}"></label>
        ${f.recurringId ? "" : `<label class="field toggle-row"><span class="f-label">Außerdem jetzt sofort bestellen</span><input type="checkbox" class="switch" id="rep-now" ${r.now ? "checked" : ""}></label>`}
        <p class="rep-preview" id="rep-preview"></p>
      </div></div>`;
}

function refreshRepeatUI() {
  const f = C.state.form;
  if (!f?.repeat || !C.$("#rep-opts")) return;
  const r = f.repeat;
  C.$("#rep-opts").hidden = r.kind === "aus";
  C.$("#rep-days").hidden = r.kind === "taeglich";
  C.$$("#rep-kinds .chip").forEach((b) => b.classList.toggle("on", b.dataset.value === r.kind));
  C.$$("#rep-days .chip").forEach((b) => b.classList.toggle("on", r.days.includes(Number(b.dataset.value))));
  const days = r.kind === "taeglich" ? [1, 2, 3, 4, 5, 6, 7] : r.days;
  C.$("#rep-preview").textContent = r.kind === "aus" ? "" : days.length ? `🔁 ${scheduleText({ kind: r.kind, weekdays: days, time_of_day: r.time })} – automatisch, auch wenn niemand die App offen hat.` : "Bitte mindestens einen Tag wählen.";
  const btn = C.$("#send-btn .sb-label");
  if (btn) btn.textContent = f.recurringId ? "Änderungen speichern" : r.kind === "aus" ? "Auftrag senden" : r.now ? "Speichern & jetzt senden" : "🔁 Wiederholung speichern";
}

/** Vor dem Senden: Wiederholung speichern. false = kein Sofort-Auftrag */
export async function beforeSend(order, f, btn) {
  order.photo_required = !!f.photo;
  const r = f.repeat;
  if (!r || r.kind === "aus") return true;
  const days = r.kind === "taeglich" ? [1, 2, 3, 4, 5, 6, 7] : [...r.days].sort();
  if (!days.length) { C.toast("Tag fehlt", "Bitte mindestens einen Wochentag wählen.", { tone: "red", icon: "📅" }); return false; }
  if (r.kind === "woechentlich" && days.length !== 1) { C.toast("Wöchentlich", "Bitte genau einen Wochentag wählen.", { tone: "red", icon: "📅" }); return false; }
  const template = { category: order.category, title: order.title, icon: order.icon, details: order.details, summary: order.summary, note: order.note, time_limit_sec: order.time_limit_sec, priority: order.priority, photo_required: order.photo_required,
    timer_kind: order.timer_kind, group_id: order.group_id, checklist: order.checklist, study_minutes: order.study_minutes, attachments: order.attachments };
  if (order.starts_at) { C.toast("Hinweis", "Bei Wiederholungen bestimmt die Uhrzeit der Wiederholung den Start.", { icon: "🔁" }); }
  btn.disabled = true;
  try {
    const rec = await C.backend.rpc("recurring_save", { p_token: C.state.session.token, p_id: f.recurringId, p_orderer: order.orderer, p_template: template, p_kind: r.kind, p_weekdays: days, p_time: r.time });
    C.state.recurring.set(rec.id, rec);
    C.toast(f.recurringId ? "Wiederholung gespeichert" : "Wiederholung angelegt 🔁", `${order.icon} ${order.title} · ${scheduleText(rec)} · nächster Termin ${fmtNext(rec)}`, { icon: "🔁", tone: "green", timeout: 7000 });
    play("status", C.state.sound);
  } catch (e) {
    btn.disabled = false;
    C.toast("Nicht gespeichert", e.message, { tone: "red", icon: "⚠️" });
    return false;
  }
  btn.disabled = false;
  if (r.now && !f.recurringId) return true;
  closeOrderModal();
  C.state.form = null;
  C.updateView();
  return false;
}

function fmtNext(r) {
  if (!r.next_run_at) return "–";
  const d = new Date(r.next_run_at);
  const today = new Date(); const tom = new Date(); tom.setDate(today.getDate() + 1);
  const day = d.toDateString() === today.toDateString() ? "heute" : d.toDateString() === tom.toDateString() ? "morgen" : d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
  return `${day}, ${d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
}

function updateRecurringList() {
  const box = C.$("#rec-list");
  if (!box) return;
  const list = [...C.state.recurring.values()].sort((a, b) => String(a.time_of_day).localeCompare(String(b.time_of_day)));
  box.innerHTML = list.length ? `<ul class="rec-list">${list.map((r) => `<li class="rec-row ${r.paused ? "paused" : ""}">
      <span class="h-icon cat-${C.esc(r.template.category)}">${ICONS[r.template.category] || ICONS.sonstiges}</span>
      <div class="rec-main"><b>${C.esc(r.template.title)} <small>für ${C.esc(r.orderer)}</small></b>
        <small>🔁 ${scheduleText(r)}${r.paused ? " · ⏸ pausiert" : ` · nächster: ${fmtNext(r)}`}</small></div>
      ${String(r.orderer).toLowerCase() !== String(C.myProfile()?.name || "").toLowerCase() ? "" : `<div class="rec-btns">
        <button class="icon-btn" data-action="rec-pause" data-id="${r.id}" aria-label="${r.paused ? "Fortsetzen" : "Pausieren"}">${r.paused ? "▶" : "⏸"}</button>
        <button class="icon-btn" data-action="rec-edit" data-id="${r.id}" aria-label="Bearbeiten">✎</button>
        <button class="icon-btn danger" data-action="rec-del" data-id="${r.id}" aria-label="Löschen">${UI.x}</button>
      </div>`}</li>`).join("")}</ul>`
    : `<p class="muted rec-empty">Noch keine. Z. B. „Mo–Fr um 7:00 Kaffee“ – über <b>⚙️ Anpassen</b> → <b>Wiederholen</b>.</p>`;
}

// ================================================================== Foto beim Abliefern
async function compress(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch {
    src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  }
  const w = src.width, h = src.height, max = 1280;
  const k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, "image/jpeg", 0.78));
}

export function photoDeliver(o, btn) {
  const m = C.openModal(`<div class="photo-deliver">
    <div class="ps-bell">📸</div>
    <h2>Foto zum Abliefern</h2>
    <p class="muted">${C.esc(o.orderer)} möchte bei ${C.orderNo(o.id)} (${o.icon} ${C.esc(o.title)}) ein Foto sehen.</p>
    <div class="pd-btns">
      <label class="btn btn-ghost pd-pick">📷 Foto aufnehmen<input type="file" accept="image/*" capture="environment" hidden></label>
      <label class="btn btn-ghost pd-pick">🖼️ Bild auswählen<input type="file" accept="image/*" hidden></label>
    </div>
    <div class="pd-preview" hidden><img alt="Vorschau"><small></small></div>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="pd-go" disabled>Abliefern mit Foto ✅</button></div>
  </div>`, { cls: "small" });
  let blob = null;
  C.$$("input[type=file]", m).forEach((inp) => (inp.onchange = async () => {
    const file = inp.files?.[0];
    if (!file) return;
    try {
      blob = await compress(file);
      const prev = C.$(".pd-preview", m);
      prev.hidden = false;
      C.$("img", prev).src = URL.createObjectURL(blob);
      C.$("small", prev).textContent = `verkleinert auf ${Math.round(blob.size / 1024)} KB`;
      C.$("#pd-go", m).disabled = false;
    } catch { C.toast("Bild nicht lesbar", "Bitte ein anderes Foto wählen.", { tone: "red", icon: "🖼️" }); }
  }));
  C.$("#pd-go", m).onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true; b.classList.add("loading");
    try {
      const up = await C.backend.photo({ action: "upload", orderId: o.id });
      await C.backend.uploadPhoto(up.path, up.signedToken, blob);
      C.closeModal(m);
      await C.changeStatus(btn, o.id, "abgeliefert", { photo_path: up.path });
    } catch (err) {
      b.disabled = false; b.classList.remove("loading");
      C.toast("Foto-Upload fehlgeschlagen", err.message, { tone: "red", icon: "⚠️", timeout: 8000 });
    }
  };
}

const photoCache = new Map(); // orderId -> { url, until }
let photoLoading = false;
export async function fillPhotos() {
  const imgs = C.$$("img[data-photo]");
  if (!imgs.length || !C.state.session) return;
  const missing = [];
  for (const img of imgs) {
    const id = Number(img.dataset.photo);
    const hit = photoCache.get(id);
    if (hit && hit.until > Date.now()) { if (img.src !== hit.url) img.src = hit.url; }
    else if (!missing.includes(id)) missing.push(id);
  }
  if (!missing.length || photoLoading) return;
  photoLoading = true;
  try {
    const { urls } = await C.backend.photo({ action: "view", orderIds: missing });
    for (const [id, url] of Object.entries(urls || {})) photoCache.set(Number(id), { url, until: Date.now() + 50 * 60e3 });
    for (const img of C.$$("img[data-photo]")) { const hit = photoCache.get(Number(img.dataset.photo)); if (hit) img.src = hit.url; }
  } catch (e) { console.warn("Fotos", e); }
  photoLoading = false;
}

function showPhoto(id) {
  const hit = photoCache.get(Number(id));
  if (!hit) return;
  C.openModal(`<img class="lightbox-img" src="${hit.url}" alt="Foto der Lieferung ${C.orderNo(id)}"><p class="muted tiny lb-cap">📸 ${C.orderNo(id)} · nur für die Familie sichtbar</p>`, { cls: "lightbox" });
}

// ================================================================== Rekorde
export function recordCheck(saved) {
  const rec = isNewRecord(C.ordersArr(), saved);
  if (!rec) return;
  setTimeout(() => {
    const el = document.createElement("div");
    el.className = "record-burst";
    el.innerHTML = `<span class="rb-trophy">🏆</span><b>NEUER REKORD!</b><small>${saved.icon} ${C.esc(saved.title)} in ${C.mmss(rec.sec)} Min. <s>${C.mmss(rec.prev)}</s></small>`;
    document.body.appendChild(el);
    play("rekord", C.state.sound);
    confetti({ count: 120 });
    setTimeout(() => el.remove(), 3600);
  }, 900);
}

export function recordsCardHTML() {
  const list = records(C.ordersArr());
  if (!list.length) return "";
  const best = list[0];
  return `<details class="card records-card">
    <summary><span class="rc-trophy">🏆</span><div><small>Speed-Rekorde</small><b>Schnellster ${C.esc(best.title)}: ${C.mmss(best.sec)} Min.</b></div><span class="rc-more">${list.length > 1 ? `alle ${list.length}` : "Details"} ▾</span></summary>
    <ul class="rec-records">${list.map((r) => `<li><span>${r.emoji}</span><b>${C.esc(r.title)}</b><span class="mono">${C.mmss(r.sec)}</span><small>${C.fmtDate(r.order.delivered_at)} · ${C.orderNo(r.order.id)}</small></li>`).join("")}</ul>
  </details>`;
}

// ================================================================== Punkte
export function myPoints() {
  const id = C.myProfile()?.id;
  if (!id) return 0;
  return C.state.points.filter((p) => p.profile_id === id).reduce((a, p) => a + p.delta, 0);
}
function courierProfile() { return C.state.profiles.find((p) => p.role === "lieferant"); }
function courierPoints() {
  const c = courierProfile();
  return c ? C.state.points.filter((p) => p.profile_id === c.id).reduce((a, p) => a + p.delta, 0) : 0;
}

export function pointsPillHTML() {
  if (!C.serverMode() || C.myProfile()?.role !== "lieferant") return "";
  return `<button class="mini-kpi points-pill" data-action="tab" data-tab="trinkgeld" data-seg="shop"><b id="points-num">${myPoints()}</b><small>⭐ Punkte</small></button>`;
}

function pointsGain(row) {
  const pill = C.$("#points-num");
  play("punkte", C.state.sound);
  if (!pill) return C.toast(`+${row.delta} Punkte`, row.reason, { icon: "⭐", timeout: 3500 });
  const r = pill.getBoundingClientRect();
  const f = document.createElement("span");
  f.className = "points-float";
  f.textContent = `+${row.delta} ${row.reason}`;
  f.style.left = r.left + r.width / 2 + "px";
  f.style.top = r.top + "px";
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 1800);
  const from = Number(pill.textContent) || 0, to = myPoints(), t0 = performance.now();
  const step = (t) => { const p = Math.min(1, (t - t0) / 700); pill.textContent = Math.round(from + (to - from) * p); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
  pill.parentElement.classList.remove("bump"); void pill.offsetWidth; pill.parentElement.classList.add("bump");
}

// ================================================================== Belohnungen (Trinkgeld | Shop | Gutscheine)
export function mountReward(view) {
  const seg = C.state.rewardSeg || "trinkgeld";
  const isL = C.state.role === "lieferant";
  const req = vouchersArr().filter((v) => v.status === "angefragt").length;
  view.innerHTML = `<section class="page reward-page">
    <div class="reward-seg">${[["trinkgeld", "💰 Trinkgeld"], ["shop", "🛍️ Shop"], ["gutscheine", `🎟️ Gutscheine${!isL && req ? ` <b class="seg-badge">${req}</b>` : ""}`]].map(([id, l]) => `<button class="rs-btn ${seg === id ? "on" : ""}" data-action="reward-seg" data-value="${id}">${l}</button>`).join("")}</div>
    <div id="reward-body"></div>
  </section>`;
  const body = C.$("#reward-body");
  if (seg === "trinkgeld") C.mountTips(body);
  else if (seg === "shop") { body.innerHTML = shopHTML(); }
  else { body.innerHTML = vouchersHTML(); }
}
export function updateReward(view) {
  const seg = C.state.rewardSeg || "trinkgeld";
  if (seg === "trinkgeld") { C.updateTips(); updateSegBadge(); return; }
  const body = C.$("#reward-body");
  if (!body || body.contains(document.activeElement) && document.activeElement.matches("input,select,textarea")) return;
  body.innerHTML = seg === "shop" ? shopHTML() : vouchersHTML();
  updateSegBadge();
}
function updateSegBadge() {
  if (C.state.role === "lieferant") return;
  const b = C.$('.rs-btn[data-value="gutscheine"]');
  const req = vouchersArr().filter((v) => v.status === "angefragt").length;
  if (b) b.innerHTML = `🎟️ Gutscheine${req ? ` <b class="seg-badge">${req}</b>` : ""}`;
}

const rewardsArr = () => [...C.state.rewards.values()].sort((a, b) => a.price - b.price);
export const vouchersArr = () => {
  const order = { angefragt: 0, aktiv: 1, abgelaufen: 2, eingeloest: 3, abgelehnt: 4 };
  let list = [...C.state.vouchers.values()].filter((v) => (v.direction || "an_lieferant") === "an_lieferant");
  if (C.state.role === "lieferant" && C.myProfile()) list = list.filter((v) => v.profile_id === C.myProfile().id);
  return list.sort((a, b) => order[voucherStatus(a)] - order[voucherStatus(b)] || new Date(b.created_at) - new Date(a.created_at));
};

function shopHTML() {
  const isL = C.state.role === "lieferant";
  const pts = isL ? myPoints() : courierPoints();
  const c = courierProfile();
  const rewards = rewardsArr().filter((r) => isL ? r.active : true);
  const mine = isL ? C.state.points.filter((p) => p.profile_id === C.myProfile()?.id).slice(-15).reverse() : [];
  return `<div class="shop-hero card">
      <div class="sh-num"><small>${isL ? "Dein Punktestand" : `Punktestand von ${C.esc(c?.name || "Lieferant")}`}</small><b>${pts}</b><span>⭐ Punkte</span></div>
      <div class="sh-rules"><small>So gibt's Punkte</small><div>${POINT_RULES.map(([e, l, n]) => `<span class="rule">${e} ${l} <b>+${n}</b></span>`).join("")}</div></div>
      ${isL ? "" : `<div class="sh-actions"><button class="btn btn-gold" data-action="reward-new">＋ Belohnung anlegen</button><button class="btn btn-ghost" data-action="voucher-gift">🎁 Gutschein verschenken</button></div>`}
    </div>
    ${rewards.length ? `<div class="shop-grid">${rewards.map((r, i) => {
      const soldOut = r.stock != null && r.stock <= 0;
      const missing = Math.max(0, r.price - pts);
      return `<div class="reward ${!r.active ? "inactive" : ""} ${soldOut ? "soldout" : ""}" style="animation-delay:${i * 50}ms">
        <span class="rw-emoji">${C.esc(r.emoji)}</span><b class="rw-name">${C.esc(r.name)}</b>
        <span class="rw-price">⭐ ${r.price}</span>
        <small class="rw-stock">${!r.active ? "pausiert" : soldOut ? "ausverkauft" : r.stock != null ? `noch ${r.stock}` : "unbegrenzt"}</small>
        ${isL ? (soldOut ? "" : missing ? `<div class="rw-prog"><i style="--w:${Math.min(100, (pts / r.price) * 100)}%"></i></div><small class="rw-miss">noch ${missing} Punkte</small>` : `<button class="btn btn-gold btn-sm" data-action="reward-buy" data-id="${r.id}">Kaufen</button>`)
          : `<div class="rw-admin"><button class="icon-btn" data-action="reward-edit" data-id="${r.id}" aria-label="Bearbeiten">✎</button><button class="icon-btn danger" data-action="reward-del" data-id="${r.id}" aria-label="Löschen">${UI.x}</button></div>`}
      </div>`;
    }).join("")}</div>` : `<div class="empty"><div class="empty-art">🛍️</div><h2>Der Shop ist noch leer</h2><p>${isL ? "Die Eltern legen hier Belohnungen an – frag mal nach!" : "Leg die erste Belohnung an, z. B. „30 Min länger zocken – 100 Punkte“."}</p></div>`}
    ${mine.length ? `<div class="card points-log"><h3 class="card-title">⭐ Punkte-Verlauf</h3><ul>${mine.map((p) => `<li><span class="${p.delta > 0 ? "plus" : "minus"}">${p.delta > 0 ? "+" : ""}${p.delta}</span><b>${C.esc(p.reason)}</b><small>${p.order_id ? C.orderNo(p.order_id) + " · " : ""}${C.rel(p.created_at)}</small></li>`).join("")}</ul></div>` : ""}`;
}

function voucherHTML(v, actions = true) {
  const st = voucherStatus(v);
  const isL = C.state.role === "lieferant";
  let btns = "";
  if (actions) {
    if (isL && st === "aktiv") btns = `<button class="btn btn-gold btn-sm" data-action="voucher-request" data-id="${v.id}">Einlösen</button>`;
    if (isL && st === "angefragt") btns = `<small class="v-wait"><span class="dots"><i></i><i></i><i></i></span> wartet auf Bestätigung</small>`;
    if (!isL && st === "angefragt") btns = `<button class="btn btn-primary btn-sm" data-action="voucher-ok" data-id="${v.id}">Eingelöst ✅</button><button class="btn btn-ghost btn-sm" data-action="voucher-no" data-id="${v.id}">Ablehnen</button>`;
  }
  return `<article class="voucher vs-${st}">
    <div class="v-stub"><img src="icons/logo.svg" alt=""><span>LUCKY<br>INDUSTRIES</span><em>GUTSCHEIN</em></div>
    <div class="v-main">
      <div class="v-top"><span class="v-emoji">${C.esc(v.emoji)}</span><div><h3>${C.esc(v.title)}</h3>${v.note ? `<p class="v-note">„${C.esc(v.note)}“</p>` : ""}</div></div>
      <div class="v-meta">
        <span>Code <b class="mono">${C.esc(v.code)}</b></span>
        <span>ausgestellt ${new Date(v.created_at).toLocaleDateString("de-DE")}</span>
        ${v.expires_at ? `<span>gültig bis ${new Date(new Date(v.expires_at) - 1).toLocaleDateString("de-DE")}</span>` : ""}
        <span>für ${C.esc(v.owner_name)} · ${v.source === "shop" ? `⭐ ${v.price_paid} Punkte` : `🎁 von ${C.esc(v.given_by || "")}`}</span>
      </div>
      <div class="v-actions">${btns}</div>
    </div>
    <span class="v-stamp">${VOUCHER_LABEL[st]}</span>
  </article>`;
}

function vouchersHTML() {
  const isL = C.state.role === "lieferant";
  const f = C.state.voucherFilter || "alle";
  let list = vouchersArr();
  if (f !== "alle") list = list.filter((v) => voucherStatus(v) === f);
  return `${V5.sectionHTML()}<div class="filters"><div class="seg-chips">${[["alle", "Alle"], ["aktiv", "Aktiv"], ["angefragt", "Angefragt"], ["eingeloest", "Eingelöst"], ["abgelaufen", "Abgelaufen"]].map(([id, l]) => `<button class="chip chip-sm ${f === id ? "on" : ""}" data-action="voucher-filter" data-value="${id}">${l}</button>`).join("")}</div>
      ${isL ? "" : `<button class="btn btn-gold btn-sm" data-action="voucher-gift">🎁 Gutschein verschenken</button>`}</div>
    ${list.length ? `<div class="voucher-list">${list.map((v) => voucherHTML(v)).join("")}</div>`
      : `<div class="empty"><div class="empty-art">🎟️</div><h2>${isL ? "Noch keine Gutscheine" : "Keine Gutscheine"}</h2><p>${isL ? "Sammle Punkte und kauf dir im Shop etwas Schönes." : "Verschenke einen Gutschein oder warte, bis der Lieferant im Shop einkauft."}</p></div>`}`;
}

const EMOJIS = ["🎮", "🍕", "🍦", "🎬", "📱", "🛌", "🍫", "🎁", "🏊", "🚲", "🧁", "🎟️", "💤", "🍔", "⚽"];
function rewardModal(r = null) {
  const m = C.openModal(`<div class="reward-form">
    <h2>${r ? "Belohnung bearbeiten" : "Neue Belohnung"}</h2>
    <label class="field"><span class="f-label">Name</span><input class="input" id="rf-name" maxlength="60" placeholder="z. B. 30 Min länger zocken" value="${C.esc(r?.name || "")}"></label>
    <div class="field"><span class="f-label">Emoji</span><div class="emoji-pick">${EMOJIS.map((e) => `<button type="button" class="ep ${e === (r?.emoji || "🎁") ? "on" : ""}" data-e="${e}">${e}</button>`).join("")}<input class="input ep-custom" id="rf-emoji" maxlength="8" value="${C.esc(r?.emoji || "🎁")}" aria-label="Eigenes Emoji"></div></div>
    <label class="field"><span class="f-label">Preis in Punkten</span><input class="input" id="rf-price" type="number" min="1" max="100000" inputmode="numeric" value="${r?.price || 100}"></label>
    <label class="field toggle-row"><span class="f-label">Begrenzte Anzahl</span><input type="checkbox" class="switch" id="rf-lim" ${r?.stock != null ? "checked" : ""}></label>
    <label class="field" id="rf-stock-wrap" ${r?.stock != null ? "" : "hidden"}><span class="f-label">Wie oft noch?</span><input class="input" id="rf-stock" type="number" min="0" inputmode="numeric" value="${r?.stock ?? 1}"></label>
    <label class="field toggle-row"><span class="f-label">Im Shop sichtbar</span><input type="checkbox" class="switch" id="rf-active" ${r?.active === false ? "" : "checked"}></label>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="rf-go">Speichern</button></div>
  </div>`, { cls: "small" });
  C.$$(".ep", m).forEach((b) => (b.onclick = () => { C.$$(".ep", m).forEach((x) => x.classList.toggle("on", x === b)); C.$("#rf-emoji", m).value = b.dataset.e; }));
  C.$("#rf-lim", m).onchange = (e) => { C.$("#rf-stock-wrap", m).hidden = !e.target.checked; };
  C.$("#rf-go", m).onclick = async (e) => {
    const name = C.$("#rf-name", m).value.trim();
    const price = Number(C.$("#rf-price", m).value);
    if (!name) return C.toast("Name fehlt", "", { tone: "red", icon: "✍️" });
    if (!(price >= 1)) return C.toast("Preis prüfen", "Mindestens 1 Punkt.", { tone: "red", icon: "⭐" });
    e.currentTarget.disabled = true;
    try {
      const saved = await C.backend.rpc("reward_save", { p_token: C.state.session.token, p_id: r?.id || null, p_name: name, p_emoji: C.$("#rf-emoji", m).value, p_price: price, p_stock: C.$("#rf-lim", m).checked ? Math.max(0, Number(C.$("#rf-stock", m).value) || 0) : null, p_active: C.$("#rf-active", m).checked });
      C.state.rewards.set(saved.id, saved);
      C.closeModal(m);
      C.toast(r ? "Gespeichert" : "Belohnung angelegt", `${saved.emoji} ${saved.name} – ⭐ ${saved.price}`, { icon: "🛍️", tone: "green" });
      C.updateView();
    } catch (err) { e.currentTarget.disabled = false; C.toast("Fehler", err.message, { tone: "red", icon: "⚠️" }); }
  };
}

function giftModal() {
  const m = C.openModal(`<div class="reward-form">
    <div class="td-coin">🎁</div>
    <h2>Gutschein verschenken</h2>
    <p class="muted">Ohne Punkte – einfach so, als Belohnung oder zum Geburtstag.</p>
    <label class="field"><span class="f-label">Was gibt's?</span><input class="input" id="gf-title" maxlength="60" placeholder="z. B. Kinoabend mit Popcorn"></label>
    <div class="field"><span class="f-label">Emoji</span><div class="emoji-pick">${EMOJIS.map((e, i) => `<button type="button" class="ep ${i === 7 ? "on" : ""}" data-e="${e}">${e}</button>`).join("")}<input class="input ep-custom" id="gf-emoji" maxlength="8" value="🎁" aria-label="Eigenes Emoji"></div></div>
    <label class="field"><span class="f-label">Nachricht (optional)</span><input class="input" id="gf-note" maxlength="140" placeholder="z. B. Danke fürs Helfen diese Woche!"></label>
    <label class="field"><span class="f-label">Gültig bis (optional)</span><input class="input" id="gf-exp" type="date"></label>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="gf-go">🎁 Verschenken</button></div>
  </div>`, { cls: "small" });
  C.$$(".ep", m).forEach((b) => (b.onclick = () => { C.$$(".ep", m).forEach((x) => x.classList.toggle("on", x === b)); C.$("#gf-emoji", m).value = b.dataset.e; }));
  C.$("#gf-go", m).onclick = async (e) => {
    const title = C.$("#gf-title", m).value.trim();
    if (!title) return C.toast("Was gibt's?", "Bitte einen Titel eingeben.", { tone: "red", icon: "✍️" });
    e.currentTarget.disabled = true;
    try {
      const v = await C.backend.rpc("voucher_gift", { p_token: C.state.session.token, p_title: title, p_emoji: C.$("#gf-emoji", m).value, p_note: C.$("#gf-note", m).value, p_expires: C.$("#gf-exp", m).value || null, p_to: null });
      C.state.vouchers.set(v.id, v);
      C.backend.notifyRaw({ type: "voucher", voucherId: v.id, event: "gift" });
      C.closeModal(m);
      confetti({ count: 100 });
      C.toast("Gutschein verschenkt 🎁", `${v.emoji} ${v.title} an ${v.owner_name}`, { icon: "🎟️", tone: "green" });
      C.updateView();
    } catch (err) { e.currentTarget.disabled = false; C.toast("Fehler", err.message, { tone: "red", icon: "⚠️" }); }
  };
}

function revealVoucher(v) {
  C.openModal(`<div class="voucher-reveal"><p class="eyebrow">Gekauft!</p>${voucherHTML(v, false)}<p class="muted">Liegt jetzt unter „Gutscheine“. Zum Einlösen dort auf „Einlösen“ tippen.</p><div class="modal-actions"><button class="btn btn-gold" data-action="close-modal">Super!</button></div></div>`, { cls: "voucher-modal" });
  confetti({ count: 140 });
  coins({ count: 16 });
  play("geliefert", C.state.sound);
}

// ================================================================== Wochenbericht
const arrow = (cur, prev, higherBetter = true) => {
  if (cur == null || prev == null || Number(cur) === Number(prev)) return `<i class="cmp same">→</i>`;
  const up = Number(cur) > Number(prev);
  return `<i class="cmp ${up === higherBetter ? "good" : "bad"}">${up ? "↑" : "↓"}</i>`;
};
function weekLabel(r) {
  const s = new Date(r.week_start + "T00:00:00");
  const e = new Date(s); e.setDate(s.getDate() + 6);
  return `${s.toLocaleDateString("de-DE", { day: "numeric", month: "short" })} – ${e.toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" })}`;
}

export function reportsCardHTML() {
  if (C.state.role !== "auftraggeber" || !C.serverMode()) return "";
  const list = C.state.reports;
  if (!list.length) return `<div class="card report-card empty-rep"><span class="rp-icon">📊</span><div><b>Wochenbericht</b><small>Kommt jeden Sonntag um 18 Uhr – mit Push-Nachricht.</small></div></div>`;
  const r = list[0], w = r.data.week || {};
  return `<div class="card report-card">
    <span class="rp-icon">📊</span>
    <div class="rp-main"><small>Wochenbericht · ${weekLabel(r)}</small><b>${w.delivered || 0} Lieferungen · ${w.avg_rating != null ? `Ø ${String(w.avg_rating).replace(".", ",")} ⭐` : "noch keine Bewertung"}</b></div>
    <button class="btn btn-gold btn-sm" data-action="report-open" data-id="${r.id}">Öffnen</button>
    ${list.length > 1 ? `<details class="rp-older"><summary>Ältere Berichte (${list.length - 1})</summary><ul>${list.slice(1).map((x) => `<li><button class="link-btn" data-action="report-open" data-id="${x.id}">${weekLabel(x)}</button><small>${x.data.week?.delivered || 0} Lieferungen</small></li>`).join("")}</ul></details>` : ""}
  </div>`;
}

export function openReport(id) {
  const r = C.state.reports.find((x) => x.id === Number(id));
  if (!r) return;
  const w = r.data.week || {}, p = r.data.prev || {};
  const pct = (x) => (x.delivered ? Math.round((x.on_time / x.delivered) * 100) : null);
  const tile = (label, val, cmp, sub = "") => `<div class="rp-tile"><small>${label}</small><b>${val}${cmp}</b>${sub ? `<span>${sub}</span>` : ""}</div>`;
  C.openModal(`<div class="report">
    <p class="eyebrow">Lucky Industries · Wochenbericht</p>
    <h2>${weekLabel(r)}</h2>
    <div class="rp-grid">
      ${tile("Lieferungen", w.delivered || 0, arrow(w.delivered, p.delivered), `Vorwoche ${p.delivered || 0}`)}
      ${tile("Ø Bewertung", w.avg_rating != null ? String(w.avg_rating).replace(".", ",") + " ⭐" : "–", arrow(w.avg_rating, p.avg_rating), p.avg_rating != null ? `Vorwoche ${String(p.avg_rating).replace(".", ",")}` : "")}
      ${tile("Pünktlich", pct(w) != null ? pct(w) + " %" : "–", arrow(pct(w), pct(p)), `${w.on_time || 0} pünktlich · ${w.late || 0} zu spät`)}
      ${tile("Ø Lieferzeit", w.avg_sec ? C.mmss(w.avg_sec) + " Min." : "–", arrow(w.avg_sec, p.avg_sec, false), p.avg_sec ? `Vorwoche ${C.mmss(p.avg_sec)}` : "")}
      ${tile("Schnellste Lieferung", w.fastest ? C.mmss(w.fastest.sec) + " Min." : "–", "", w.fastest ? `${w.fastest.icon} ${C.esc(w.fastest.title)}` : "")}
      ${tile("Meistbestellt", w.top ? `${w.top.icon} ${C.esc(w.top.title)}` : "–", "", w.top ? `${w.top.n}×` : "")}
      ${tile("Trinkgeld", euro(w.tips_cents || 0), arrow(w.tips_cents, p.tips_cents), `Vorwoche ${euro(p.tips_cents || 0)}`)}
      ${tile("Punkte verdient", `⭐ ${w.points || 0}`, arrow(w.points, p.points), "")}
    </div>
    <p class="muted tiny">${w.orders || 0} Aufträge, davon ${w.cancelled || 0} storniert. ↑/↓ = Vergleich zur Vorwoche (grün = besser).</p>
    <div class="modal-actions"><button class="btn btn-gold" data-action="close-modal">Schließen</button></div>
  </div>`, { cls: "report-modal" });
}

// ================================================================== Einstellungen
export function soundCardHTML() {
  const p = soundPrefs();
  return `<div class="card set-card">
    <h3 class="card-title">${UI.sound} Sounds</h3>
    <label class="set-row"><div><b>Sounds an</b><small>Neue Aufträge, Abliefern, Bewertungen, Münzen</small></div><input type="checkbox" class="switch" id="snd-on" ${p.on ? "checked" : ""}></label>
    <label class="set-row"><div><b>Lautstärke</b><small id="snd-vol-l">${Math.round(p.volume * 100)} %</small></div><input type="range" class="range vol" id="snd-vol" min="0" max="1" step="0.05" value="${p.volume}" style="--fill:${p.volume * 100}%"></label>
    ${[["normal", "🟢 Normal"], ["dringend", "⚡ Dringend"], ["sofort", "🚨 SOFORT!"]].map(([k, l]) => `<div class="set-row"><div><b>${l}</b><small>Sound bei neuem Auftrag</small></div>
      <div class="btn-row"><select class="input select" data-snd="${k}">${Object.entries(SOUND_CHOICES).map(([id, n]) => `<option value="${id}" ${p.sounds[k] === id ? "selected" : ""}>${n}</option>`).join("")}</select><button class="icon-btn" data-action="snd-test" data-k="${k}" aria-label="Probehören">▶</button></div></div>`).join("")}
  </div>`;
}

export function themeCardHTML() {
  const mode = themeMode();
  const auto = detectTheme(new Date(), C.state.profiles);
  return `<div class="card set-card">
    <h3 class="card-title">✨ Darstellung</h3>
    <label class="set-row"><div><b>Saison-Themes</b><small>${auto ? `Heute: ${THEMES[auto.id].label}${auto.names ? ` (${C.esc(auto.names.join(", "))})` : ""}` : "Gerade kein Saison-Theme aktiv"}</small></div><input type="checkbox" class="switch" id="theme-on" ${mode !== "off" ? "checked" : ""}></label>
    <div class="set-row"><div><b>Theme erzwingen</b><small>Zum Ausprobieren oder für Partys</small></div>
      <select class="input select" id="theme-mode" ${mode === "off" ? "disabled" : ""}><option value="auto" ${mode === "auto" ? "selected" : ""}>Automatisch</option>${Object.entries(THEMES).map(([id, t]) => `<option value="${id}" ${mode === id ? "selected" : ""}>${t.label}</option>`).join("")}</select></div>
  </div>`;
}

export function profileExtraHTML() {
  const p = C.state.profiles.find((x) => x.id === C.myProfile()?.id);
  return `<label class="set-row"><div><b>🎂 Geburtstag</b><small>Am Geburtstag gibt's ein Party-Theme für alle</small></div><input class="input input-sm" type="date" id="bday" value="${p?.birthday || ""}"></label>`;
}

export function reportPushRowHTML() {
  if (C.state.role !== "auftraggeber" || !C.serverMode()) return "";
  return `<label class="set-row"><div><b>📊 Wochenbericht-Push</b><small>Sonntags um 18 Uhr auf diesem Gerät</small></div><input type="checkbox" class="switch" id="report-push" checked disabled></label>`;
}
export async function loadReportPush() {
  const cb = C.$("#report-push");
  if (!cb || !C.state.session) return;
  try {
    const list = await C.backend.rpc("my_devices", { p_token: C.state.session.token });
    const me = list.find((d) => d.is_me);
    cb.checked = me ? me.report_push : true;
    cb.disabled = false;
  } catch {}
}

export function onChange(t) {
  if (t.id === "snd-on" || t.id === "snd-vol" || t.dataset.snd) {
    const p = soundPrefs();
    if (t.id === "snd-on") p.on = t.checked;
    if (t.id === "snd-vol") { p.volume = Number(t.value); }
    if (t.dataset.snd) { p.sounds[t.dataset.snd] = t.value; }
    saveSoundPrefs(p);
    if (t.dataset.snd) { unlockAudio(); setTimeout(() => play(t.value, true), 40); }
    if (t.id === "snd-on" && t.checked) play("status", true);
    return true;
  }
  if (t.id === "theme-on" || t.id === "theme-mode") {
    const on = C.$("#theme-on").checked;
    localStorage.setItem("lucky.themeMode", on ? C.$("#theme-mode").value : "off");
    C.$("#theme-mode").disabled = !on;
    refreshTheme();
    return true;
  }
  if (t.id === "bday") {
    C.backend.rpc("profile_set_birthday", { p_token: C.state.session.token, p_birthday: t.value || null })
      .then(() => { const p = C.state.profiles.find((x) => x.id === C.myProfile().id); if (p) p.birthday = t.value || null; C.toast("Geburtstag gespeichert", t.value ? new Date(t.value).toLocaleDateString("de-DE", { day: "numeric", month: "long" }) : "entfernt", { icon: "🎂" }); refreshTheme(); })
      .catch((e) => C.toast("Fehler", e.message, { tone: "red" }));
    return true;
  }
  if (t.id === "report-push") {
    C.backend.rpc("device_set_report_push", { p_token: C.state.session.token, p_on: t.checked })
      .then(() => C.toast(t.checked ? "Wochenbericht-Push an" : "Wochenbericht-Push aus", "", { icon: "📊" }))
      .catch((e) => C.toast("Fehler", e.message, { tone: "red" }));
    return true;
  }
  return false;
}

export function onInput(t) {
  if (t.id === "rep-time" && C.state.form?.repeat) { C.state.form.repeat.time = t.value || "07:00"; refreshRepeatUI(); return true; }
  if (t.id === "snd-vol") { t.style.setProperty("--fill", t.value * 100 + "%"); C.$("#snd-vol-l").textContent = Math.round(t.value * 100) + " %"; setVolume(t.value); return true; }
  return false;
}
export function onFormChange(t) {
  if (t.id === "photo-req" && C.state.form) { C.state.form.photo = t.checked; return true; }
  if (t.id === "rep-now" && C.state.form?.repeat) { C.state.form.repeat.now = t.checked; refreshRepeatUI(); return true; }
  return false;
}

// ================================================================== Klick-Aktionen
export const CLICK = {
  "quick-order": (el) => quickOrder(el),
  "quick-adjust": (el) => { const t = tileByKey(el.dataset.key); if (t) openOrderModal({ ...t, orderer: ordererName() }); },
  "quick-new": () => openOrderModal({ orderer: ordererName() }),
  "quick-pin": (el) => {
    const k = el.dataset.key;
    const p = pins();
    const on = p.includes(k);
    setPins(on ? p.filter((x) => x !== k) : [...p, k]);
    C.toast(on ? "Gelöst" : "Oben angeheftet 📌", on ? "Die Kachel sortiert sich wieder nach Häufigkeit." : "Bleibt jetzt immer ganz oben.", { icon: "📌", timeout: 2500 });
    updateQuick();
  },
  "quick-who": (el) => { C.state.quickWho = el.dataset.value; C.mountView(); },
  "rec-new": () => openOrderModal({ orderer: ordererName(), repeat: { kind: "wochentage", days: [1, 2, 3, 4, 5], time: "07:00", now: false } }),
  "rec-edit": (el) => {
    const r = C.state.recurring.get(Number(el.dataset.id));
    if (!r) return;
    openOrderModal({ ...r.template, orderer: r.orderer, recurringId: r.id, repeat: { kind: r.kind, days: [...r.weekdays], time: String(r.time_of_day).slice(0, 5), now: false } });
  },
  "rec-pause": async (el) => {
    const r = C.state.recurring.get(Number(el.dataset.id));
    try {
      await C.backend.rpc("recurring_set_paused", { p_token: C.state.session.token, p_id: r.id, p_paused: !r.paused });
      await reloadTable("recurring_orders");
      C.toast(r.paused ? "Fortgesetzt ▶" : "Pausiert ⏸", `${r.template.icon} ${r.template.title} · ${scheduleText(r)}`, { icon: "🔁" });
    } catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
  },
  "rec-del": async (el) => {
    const r = C.state.recurring.get(Number(el.dataset.id));
    if (!(await C.confirmDialog("Wiederholung löschen?", `${r.template.icon} ${C.esc(r.template.title)} · ${scheduleText(r)} wird nicht mehr automatisch bestellt.`, "Löschen", true))) return;
    try { await C.backend.rpc("recurring_delete", { p_token: C.state.session.token, p_id: r.id }); C.state.recurring.delete(r.id); C.updateView(); }
    catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
  },
  "rep-kind": (el) => {
    const r = C.state.form.repeat;
    r.kind = el.dataset.value;
    if (r.kind === "woechentlich" && r.days.length !== 1) r.days = [r.days[0] || 1];
    refreshRepeatUI();
  },
  "rep-day": (el) => {
    const r = C.state.form.repeat;
    const d = Number(el.dataset.value);
    if (r.kind === "woechentlich") r.days = [d];
    else r.days = r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d];
    refreshRepeatUI();
  },
  "track-toggle": (el) => { const id = Number(el.dataset.id); C.state.expanded.has(id) ? C.state.expanded.delete(id) : C.state.expanded.add(id); C.updateView(); },
  "photo-view": (el) => showPhoto(el.dataset.id),
  "reward-seg": (el) => { C.state.rewardSeg = el.dataset.value; C.mountView(); },
  "reward-new": () => rewardModal(),
  "reward-edit": (el) => rewardModal(C.state.rewards.get(Number(el.dataset.id))),
  "reward-del": async (el) => {
    const r = C.state.rewards.get(Number(el.dataset.id));
    if (!(await C.confirmDialog("Belohnung löschen?", `${r.emoji} ${C.esc(r.name)} verschwindet aus dem Shop. Gekaufte Gutscheine bleiben gültig.`, "Löschen", true))) return;
    try { await C.backend.rpc("reward_delete", { p_token: C.state.session.token, p_id: r.id }); C.state.rewards.delete(r.id); C.updateView(); }
    catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
  },
  "reward-buy": async (el) => {
    const r = C.state.rewards.get(Number(el.dataset.id));
    if (!(await C.confirmDialog(`${r.emoji} ${C.esc(r.name)} kaufen?`, `Kostet ⭐ ${r.price} Punkte. Du hast danach ${myPoints() - r.price} Punkte.`, "Kaufen"))) return;
    try {
      const v = await C.backend.rpc("reward_buy", { p_token: C.state.session.token, p_reward_id: r.id });
      C.state.vouchers.set(v.id, v);
      await reloadTable("points_ledger");
      await reloadTable("rewards");
      revealVoucher(v);
    } catch (e) { C.toast("Kauf nicht möglich", e.message, { tone: "red", icon: "🛍️" }); }
  },
  "voucher-gift": () => giftModal(),
  "voucher-filter": (el) => { C.state.voucherFilter = el.dataset.value; C.updateView(); },
  "voucher-request": async (el) => {
    const v = C.state.vouchers.get(Number(el.dataset.id));
    if (!(await C.confirmDialog(`${v.emoji} ${C.esc(v.title)} einlösen?`, "Die Eltern bekommen eine Push-Nachricht und bestätigen.", "Einlösen"))) return;
    try {
      const nv = await C.backend.rpc("voucher_request", { p_token: C.state.session.token, p_id: v.id });
      C.state.vouchers.set(nv.id, nv);
      C.backend.notifyRaw({ type: "voucher", voucherId: nv.id, event: "request" });
      sparkle(el, 14);
      C.toast("Angefragt 🎟️", "Warte auf die Bestätigung der Eltern.", { icon: "⏳" });
      C.updateView();
    } catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
  },
  "voucher-ok": (el) => decide(el, true),
  "voucher-no": (el) => decide(el, false),
  "report-open": (el) => openReport(el.dataset.id),
  "snd-test": (el) => { unlockAudio(); setTimeout(() => orderSound(el.dataset.k), 40); },
};

async function decide(el, accept) {
  const v = C.state.vouchers.get(Number(el.dataset.id));
  if (!accept && !(await C.confirmDialog("Gutschein ablehnen?", v.price_paid ? `${v.owner_name} bekommt die ${v.price_paid} Punkte zurück.` : "Der Gutschein wird ungültig.", "Ablehnen", true))) return;
  try {
    const nv = await C.backend.rpc("voucher_decide", { p_token: C.state.session.token, p_id: v.id, p_accept: accept });
    C.state.vouchers.set(nv.id, nv);
    C.backend.notifyRaw({ type: "voucher", voucherId: nv.id, event: accept ? "accepted" : "declined" });
    if (accept) { confetti({ count: 90 }); play("geliefert", C.state.sound); }
    C.toast(accept ? "Eingelöst ✅" : "Abgelehnt", `${nv.emoji} ${nv.title}`, { icon: accept ? "🎟️" : "↩️", tone: accept ? "green" : "gold" });
    if (!accept) await reloadTable("points_ledger");
    C.updateView();
  } catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
}

// ================================================================== Daten laden & Echtzeit
const TABLES = {
  points_ledger: ["points", "id", true, 5000],
  rewards: ["rewards", "price", true, 500],
  vouchers: ["vouchers", "id", false, 1000],
  recurring_orders: ["recurring", "id", true, 200],
  weekly_reports: ["reports", "week_start", false, 104],
};
export async function reloadTable(table) {
  const [key, col, asc, lim] = TABLES[table];
  const rows = await C.backend.list(table, col, asc, lim);
  C.state[key] = key === "points" || key === "reports" ? rows : new Map(rows.map((r) => [r.id, r]));
}
export async function loadAll() {
  if (!C.serverMode()) return;
  await Promise.all(Object.keys(TABLES).map((t) => reloadTable(t).catch((e) => console.warn(t, e))));
}

export async function onTable(table, p) {
  const row = p.new;
  const isL = C.state.role === "lieferant";
  const me = C.myProfile()?.id;
  if (table === "points_ledger" && p.eventType === "INSERT" && row?.id) {
    if (!C.state.points.some((x) => x.id === row.id)) C.state.points.push(row);
    if (isL && row.profile_id === me && row.delta > 0 && C.state.loaded) pointsGain(row);
  } else if (table === "vouchers" && row?.id) {
    const prev = C.state.vouchers.get(row.id);
    C.state.vouchers.set(row.id, row);
    if (V5.onVoucher(row, prev)) { C.updateView(); return; }
    if (C.state.loaded) {
      if (!isL && row.status === "angefragt" && prev?.status !== "angefragt") {
        C.toast(`🎟️ ${row.owner_name} möchte einlösen`, `${row.emoji} ${row.title}`, { icon: "🎟️", timeout: 9000, action: { label: "Ansehen", fn: () => { C.state.rewardSeg = "gutscheine"; C.setTab("trinkgeld"); C.mountView(); } } });
        play("glocke", C.state.sound);
      }
      if (isL && row.profile_id === me && prev && prev.status !== row.status && ["eingeloest", "abgelehnt"].includes(row.status)) {
        C.toast(row.status === "eingeloest" ? "✅ Gutschein eingelöst" : "↩️ Gutschein abgelehnt", `${row.emoji} ${row.title}${row.status === "abgelehnt" && row.price_paid ? ` – ${row.price_paid} Punkte zurück` : ""}`, { icon: "🎟️" });
        if (row.status === "eingeloest") confetti({ count: 80 });
      }
      if (isL && row.profile_id === me && !prev && row.source === "geschenk") {
        confetti({ count: 120 });
        C.toast(`🎁 Geschenk von ${row.given_by}!`, `${row.emoji} ${row.title}`, { icon: "🎟️", timeout: 9000, action: { label: "Ansehen", fn: () => { C.state.rewardSeg = "gutscheine"; C.setTab("trinkgeld"); C.mountView(); } } });
      }
    }
  } else {
    await reloadTable(table).catch(() => {});
  }
  C.updateView();
}

/** Benachrichtigungs-Aktion "Annehmen" */
export async function acceptFromPush(id) {
  const o = C.state.orders.get(id);
  if (!o || C.state.role !== "lieferant") return;
  if (o.status !== "angefordert") return C.toast(`${C.orderNo(id)}`, "Ist schon angenommen.", { icon: "👍" });
  const btn = document.createElement("button");
  await C.changeStatus(btn, id, "angenommen");
  C.toast(`${C.orderNo(id)} angenommen ✋`, `${o.icon} ${o.title} – los geht's!`, { icon: "🛵", tone: "green" });
}

export { voucherHTML };
