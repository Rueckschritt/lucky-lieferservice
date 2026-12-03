// Lucky Industries – Version 4: Planen, Zeit-Arten, Kategorien, Checklisten, Lern-Modus,
// Snooze, Anhaenge, Kalender, Heute-Uebersicht, Chat.
import { CAT, ICONS, UI, GROUPS, GROUP, GROUP_OF, CHECKLIST_PRESETS } from "./catalog.js";
import { play, confetti, sparkle, vibrate, unlockAudio } from "./effects.js";
import { humanLeft, fmtDue } from "./messages.js";
import { scheduleText } from "./logic.js";

let C;
export function initV4(ctx) { C = ctx; }

const OPEN = ["angefordert", "angenommen", "unterwegs"];
const pad = (n) => String(n).padStart(2, "0");
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (dateStr, timeStr) => new Date(`${dateStr}T${timeStr || "00:00"}:00`);
const sameDay = (a, b) => a.toDateString() === b.toDateString();
function dayWord(d) {
  const t = new Date(), m = new Date(); m.setDate(t.getDate() + 1);
  if (sameDay(d, t)) return "Heute";
  if (sameDay(d, m)) return "Morgen";
  return d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
}
const hhmm = (d) => d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

// ================================================================== Einstellungen
export const defaultTimerKind = () => localStorage.getItem("lucky.defaultTimer") || "minuten";
export const reminders = () => (Array.isArray(C.state.settings.reminders) ? C.state.settings.reminders : [1440, 60]);
const REM_OPTIONS = [[10080, "1 Woche"], [4320, "3 Tage"], [1440, "1 Tag"], [180, "3 Std"], [60, "1 Std"], [15, "15 Min"]];

// ================================================================== Formular
export function initForm(f) {
  f.startMode ||= "jetzt";
  f.startTime ||= "18:00";
  f.startDate ||= isoDate(new Date(Date.now() + 86400000));
  f.timerKind ||= f.prefTimerKind || defaultTimerKind();
  f.fristMode ||= "7t";
  f.fristDate ||= isoDate(new Date(Date.now() + 7 * 86400000));
  f.fristTime ||= "18:00";
  f.group ||= GROUP_OF[f.cat] || "sonstiges";
  f.checklist ||= [];
  f.studyMinutes ??= f.cat === "lernen" ? 45 : null;
  f.attachments ||= [];
  return f;
}

function startDate(f) {
  const now = new Date();
  if (f.startMode === "heute") return at(isoDate(now), f.startTime);
  if (f.startMode === "morgen") return at(isoDate(new Date(Date.now() + 86400000)), f.startTime);
  if (f.startMode === "datum") return at(f.startDate, f.startTime);
  return null;
}
function fristDate(f, start) {
  const base = start || new Date();
  const d = new Date(base);
  switch (f.fristMode) {
    case "heute": { const x = at(isoDate(base), "20:00"); return x > base ? x : new Date(base.getTime() + 4 * 3600e3); }
    case "morgen": { const x = new Date(base); x.setDate(x.getDate() + 1); return at(isoDate(x), f.fristTime); }
    case "freitag": { const x = new Date(base); x.setDate(x.getDate() + ((5 - x.getDay() + 7) % 7 || 7)); return at(isoDate(x), f.fristTime); }
    case "3t": d.setDate(d.getDate() + 3); return d;
    case "7t": d.setDate(d.getDate() + 7); return d;
    default: return at(f.fristDate, f.fristTime);
  }
}

export function validate(f, minuteLimitSec) {
  const s = startDate(f);
  if (s && s < new Date(Date.now() - 60000)) return "Die Startzeit liegt in der Vergangenheit.";
  if (f.timerKind === "frist") {
    const due = fristDate(f, s);
    if (!(due > (s || new Date()))) return "Die Frist muss nach dem Start liegen.";
  }
  if (f.cat === "lernen" && f.studyMinutes && (f.studyMinutes < 5 || f.studyMinutes > 600)) return "Lernzeit zwischen 5 und 600 Minuten.";
  return null;
}

/** Zusatzfelder fuer den Auftrag */
export function orderExtras(f, minuteLimitSec) {
  const s = startDate(f);
  const base = s || new Date();
  let limit = minuteLimitSec;
  if (f.timerKind === "frist") limit = Math.max(60, Math.round((fristDate(f, s) - base) / 1000));
  if (f.timerKind === "kein") limit = 600;
  return {
    starts_at: s ? s.toISOString() : null,
    timer_kind: f.timerKind,
    time_limit_sec: limit,
    group_id: f.group,
    checklist: f.checklist.filter((c) => c.t.trim()).map((c) => ({ t: c.t.trim().slice(0, 80), done: false })),
    study_minutes: f.cat === "lernen" && f.studyMinutes ? Number(f.studyMinutes) : null,
    attachments: f.attachments.map(({ type, url, title, path }) => (type === "link" ? { type, url, title } : { type, path })),
  };
}

export function limitLabel(f, minuteLimitSec) {
  if (f.timerKind === "kein") return "Kein Timer";
  if (f.timerKind === "frist") return `bis ${fmtDue(fristDate(f, startDate(f)).toISOString())}`;
  return `${Math.round(minuteLimitSec / 60)} Min.`;
}
export function startLabel(f) {
  const s = startDate(f);
  return s ? `${dayWord(s)}, ${hhmm(s)}` : "Jetzt";
}

export function startStepHTML() {
  const f = C.state.form;
  const modes = [["jetzt", "⚡ Jetzt"], ["heute", "🕓 Heute später"], ["morgen", "🌅 Morgen"], ["datum", "📅 Datum"]];
  return `<div class="step"><h3><span class="num">·</span>Start</h3>
    <div class="seg-chips" id="start-modes">${modes.map(([id, l]) => `<button type="button" class="chip chip-lg ${f.startMode === id ? "on" : ""}" data-action="start-mode" data-value="${id}">${l}</button>`).join("")}</div>
    <div class="start-opts" ${f.startMode === "jetzt" ? "hidden" : ""}>
      <label class="field toggle-row" id="start-date-row" ${f.startMode === "datum" ? "" : "hidden"}><span class="f-label">Datum</span><input class="input input-sm" type="date" id="start-date" value="${f.startDate}" min="${isoDate(new Date())}"></label>
      <label class="field toggle-row"><span class="f-label">Uhrzeit</span><input class="input input-sm" type="time" id="start-time" value="${f.startTime}"></label>
      <p class="muted tiny">📅 Der Auftrag erscheint unter „Geplant“ und startet automatisch (mit Push) – auch wenn niemand die App offen hat.</p>
    </div></div>`;
}

export function timeStepHTML(minuteChipsHTML) {
  const f = C.state.form;
  const kinds = [["minuten", "⏱ Minuten-Timer"], ["frist", "📅 Frist in Tagen"], ["kein", "∞ Kein Timer"]];
  const fr = [["heute", "Heute Abend"], ["morgen", "Morgen"], ["freitag", "Bis Freitag"], ["3t", "3 Tage"], ["7t", "7 Tage"], ["datum", "Datum…"]];
  return `<div class="step"><h3><span class="num">·</span>Zeit</h3>
    <div class="timer-kinds" id="timer-kinds">${kinds.map(([id, l]) => `<button type="button" class="tk-btn ${f.timerKind === id ? "on" : ""}" data-action="timer-kind" data-value="${id}">${l}</button>`).join("")}</div>
    <div class="tk-pane" data-pane="minuten" ${f.timerKind === "minuten" ? "" : "hidden"}>${minuteChipsHTML}</div>
    <div class="tk-pane" data-pane="frist" ${f.timerKind === "frist" ? "" : "hidden"}>
      <div class="seg-chips" id="frist-modes">${fr.map(([id, l]) => `<button type="button" class="chip ${f.fristMode === id ? "on" : ""}" data-action="frist-mode" data-value="${id}">${l}</button>`).join("")}</div>
      <label class="field toggle-row" id="frist-date-row" ${f.fristMode === "datum" ? "" : "hidden"}><span class="f-label">Datum</span><input class="input input-sm" type="date" id="frist-date" value="${f.fristDate}" min="${isoDate(new Date())}"></label>
      <label class="field toggle-row" id="frist-time-row" ${["morgen", "freitag", "datum"].includes(f.fristMode) ? "" : "hidden"}><span class="f-label">Uhrzeit</span><input class="input input-sm" type="time" id="frist-time" value="${f.fristTime}"></label>
      <p class="frist-preview" id="frist-preview"></p>
    </div>
    <div class="tk-pane" data-pane="kein" ${f.timerKind === "kein" ? "" : "hidden"}><p class="muted">Keine Frist – der Auftrag bleibt einfach offen, bis er erledigt ist. Zählt nie als „zu spät“.</p></div>
  </div>`;
}

export function moreStepsHTML() {
  const f = C.state.form;
  return `<div class="step"><h3><span class="num">·</span>Kategorie &amp; Checkliste</h3>
      <div class="group-chips" id="group-chips">${GROUPS.map((g) => `<button type="button" class="chip grp-chip ${f.group === g.id ? "on" : ""}" style="--g:${g.color}" data-action="group-pick" data-value="${g.id}">${g.emoji} ${g.label}</button>`).join("")}</div>
      <div class="study-row" id="study-row" ${f.cat === "lernen" ? "" : "hidden"}>
        <span class="f-label">📚 Lernzeit (Lern-Timer mit Pausen)</span>
        <div class="seg-chips">${[25, 45, 60, 90].map((m) => `<button type="button" class="chip ${Number(f.studyMinutes) === m ? "on" : ""}" data-action="study-min" data-value="${m}">${m} Min.</button>`).join("")}<button type="button" class="chip ${!f.studyMinutes ? "on" : ""}" data-action="study-min" data-value="0">Ohne</button></div>
      </div>
      <div class="cl-edit">
        <span class="f-label">☑️ Teilschritte (optional)</span>
        <ul id="cl-list">${checklistEditHTML()}</ul>
        <div class="cl-add"><input class="input" id="cl-new" maxlength="80" placeholder="Neuer Schritt, z. B. Bett machen"><button type="button" class="btn btn-ghost btn-sm" data-action="cl-add">＋</button></div>
        <span id="cl-preset-wrap">${presetHTML(f.cat)}</span>
      </div>
    </div>
    <div class="step"><h3><span class="num">·</span>Anhänge</h3>
      <div class="att-list" id="att-list">${attachEditHTML()}</div>
      <div class="att-add">
        <label class="btn btn-ghost btn-sm">📎 Foto anhängen<input type="file" accept="image/*" id="att-photo" hidden></label>
        <input class="input" id="att-url" placeholder="Link, z. B. https://…" inputmode="url"><button type="button" class="btn btn-ghost btn-sm" data-action="att-link">🔗 Hinzufügen</button>
      </div>
      <p class="muted tiny">Z. B. Foto der Einkaufsliste oder einer Aufgabe aus dem Schulbuch. Nur für die Familie sichtbar.</p>
    </div>`;
}
const presetHTML = (cat) => ((CHECKLIST_PRESETS[cat] || []).length ? `<button type="button" class="link-btn" data-action="cl-preset">Vorschläge einfügen: ${CHECKLIST_PRESETS[cat].join(", ")}</button>` : "");
const checklistEditHTML = () => C.state.form.checklist.map((c, i) => `<li><span>☐ ${C.esc(c.t)}</span><button type="button" class="icon-btn" data-action="cl-del" data-i="${i}" aria-label="Entfernen">${UI.x}</button></li>`).join("");
const attachEditHTML = () => C.state.form.attachments.map((a, i) => `<span class="att-chip">${a.type === "link" ? `🔗 ${C.esc(a.title)}` : `<img src="${a.localUrl}" alt="">Foto`}<button type="button" data-action="att-del" data-i="${i}" aria-label="Entfernen">×</button></span>`).join("");

export function afterFormMount() {
  const f = C.state.form;
  // Schritte durchnummerieren
  C.$$("#order-form .step .num").forEach((n, i) => (n.textContent = i + 1));
  refreshFrist();
  const ph = C.$("#att-photo");
  if (ph) ph.onchange = async () => {
    const file = ph.files?.[0];
    if (!file) return;
    try {
      const blob = await compressImage(file);
      const up = await C.backend.photo({ action: "attach-upload" });
      await C.backend.uploadPhoto(up.path, up.signedToken, blob);
      f.attachments.push({ type: "photo", path: up.path, localUrl: URL.createObjectURL(blob) });
      C.$("#att-list").innerHTML = attachEditHTML();
      C.toast("Foto angehängt", `${Math.round(blob.size / 1024)} KB`, { icon: "📎" });
    } catch (e) { C.toast("Foto nicht angehängt", e.message, { tone: "red", icon: "⚠️" }); }
    ph.value = "";
  };
  const nw = C.$("#cl-new");
  if (nw) nw.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); CLICK["cl-add"](); } };
}

function refreshFrist() {
  const f = C.state.form;
  const p = C.$("#frist-preview");
  if (p && f.timerKind === "frist") {
    const due = fristDate(f, startDate(f));
    p.textContent = `📅 Fällig: ${fmtDue(due.toISOString())} · ${humanLeft((due - (startDate(f) || new Date())) / 1000).replace("noch ", "")} Zeit · Erinnerung ${reminders().map((m) => REM_OPTIONS.find((o) => o[0] === m)?.[1] || m + " Min").join(" + ")} vorher`;
  }
  C.refreshPreview?.();
}

export function onFormCatChange(cat) {
  const f = C.state.form;
  f.group = GROUP_OF[cat] || f.group;
  if (cat === "lernen" && !f.studyMinutes) f.studyMinutes = 45;
  C.$$("#group-chips .chip").forEach((b) => b.classList.toggle("on", b.dataset.value === f.group));
  const pw = C.$("#cl-preset-wrap");
  if (pw) pw.innerHTML = presetHTML(cat);
  const sr = C.$("#study-row");
  if (sr) {
    sr.hidden = cat !== "lernen";
    C.$$("#study-row .chip").forEach((b) => b.classList.toggle("on", Number(b.dataset.value) === Number(f.studyMinutes || 0)));
  }
  if (cat === "lernen" && f.timerKind === "minuten") selectTimerKind("kein");
}

function selectTimerKind(k) {
  const f = C.state.form;
  f.timerKind = k;
  C.$$("#timer-kinds .tk-btn").forEach((b) => b.classList.toggle("on", b.dataset.value === k));
  C.$$(".tk-pane").forEach((p) => (p.hidden = p.dataset.pane !== k));
  refreshFrist();
}

export function onFormInput(t) {
  const f = C.state.form;
  if (!f) return false;
  if (t.id === "start-time") { f.startTime = t.value; refreshFrist(); return true; }
  if (t.id === "start-date") { f.startDate = t.value; refreshFrist(); return true; }
  if (t.id === "frist-date") { f.fristDate = t.value; refreshFrist(); return true; }
  if (t.id === "frist-time") { f.fristTime = t.value; refreshFrist(); return true; }
  return false;
}

export async function compressImage(file, max = 1280) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch { src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
  const k = Math.min(1, max / Math.max(src.width, src.height));
  const c = document.createElement("canvas");
  c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, "image/jpeg", 0.78));
}

// ================================================================== Signierte Bild-Links (Anhaenge & Chat)
const signed = new Map(); // path -> {url, until}
let signing = false, signAgain = false;
export async function fillSigned() {
  if (!C.state.session) return;
  const imgs = C.$$("img[data-sign]");
  const missing = [];
  for (const img of imgs) {
    const hit = signed.get(img.dataset.sign);
    if (hit && hit.until > Date.now()) { if (img.src !== hit.url) img.src = hit.url; }
    else if (!missing.includes(img.dataset.sign)) missing.push(img.dataset.sign);
  }
  if (!missing.length) return;
  if (signing) { signAgain = true; return; }
  signing = true;
  try {
    const { urls } = await C.backend.photo({ action: "sign", paths: missing });
    for (const [p, url] of Object.entries(urls || {})) signed.set(p, { url, until: Date.now() + 50 * 60e3 });
    for (const img of C.$$("img[data-sign]")) { const hit = signed.get(img.dataset.sign); if (hit) img.src = hit.url; }
  } catch (e) { console.warn(e); }
  signing = false;
  if (signAgain) { signAgain = false; fillSigned(); }
}
function showSigned(path) {
  const hit = signed.get(path);
  if (hit) C.openModal(`<img class="lightbox-img" src="${hit.url}" alt="Bild">`, { cls: "lightbox" });
}

// ================================================================== Auftragskarte: Zusatz-Bausteine
export function groupBadge(o) {
  const g = GROUP[o.group_id] || GROUP.sonstiges;
  return `<span class="badge grp" style="--g:${g.color}">${g.emoji} ${g.label}</span>`;
}

/** Zeit-Anzeige fuer Fristen, ohne Timer und geplante Auftraege (Minuten-Timer bleibt der Ring) */
export function timerAltHTML(o) {
  if (o.status === "geplant") {
    const s = new Date(o.starts_at);
    return `<div class="due-box planned"><b>📅</b><small>startet</small><span>${dayWord(s)}<br>${hhmm(s)}</span></div>`;
  }
  if (!OPEN.includes(o.status)) return null;
  if (o.timer_kind === "kein") return `<div class="due-box nolimit"><b>∞</b><small>kein Timer</small>${o.snooze_until ? `<span>⏰ ${hhmm(new Date(o.snooze_until))}</span>` : ""}</div>`;
  if (o.timer_kind === "frist") return `<div class="due-box" data-due="${o.deadline}" data-start="${o.starts_at || o.created_at}"><b class="due-left">…</b><small>bis ${fmtDue(o.deadline)}</small><i class="due-bar"><i></i></i></div>`;
  return null;
}

export function extrasHTML(o, readonly) {
  const isL = C.state.role === "lieferant";
  const open = OPEN.includes(o.status);
  let h = "";
  // Anhaenge
  if ((o.attachments || []).length) {
    h += `<div class="att-view">${o.attachments.map((a) => a.type === "link"
      ? `<a class="att-chip" href="${C.esc(a.url)}" target="_blank" rel="noopener noreferrer">🔗 ${C.esc(a.title || a.url)}</a>`
      : `<button class="att-thumb" data-action="sign-view" data-path="${C.esc(a.path)}"><img data-sign="${C.esc(a.path)}" alt="Anhang"></button>`).join("")}</div>`;
  }
  // Checkliste
  const cl = o.checklist || [];
  if (cl.length) {
    const done = cl.filter((c) => c.done).length;
    const can = !readonly && isL && open;
    h += `<div class="checklist"><div class="cl-head"><b>☑️ ${done}/${cl.length} erledigt</b><i class="cl-bar"><i style="--w:${(done / cl.length) * 100}%"></i></i></div>
      <ul>${cl.map((c, i) => `<li class="${c.done ? "done" : ""}">${can ? `<button class="cl-box" data-action="cl-toggle" data-id="${o.id}" data-i="${i}" aria-label="${C.esc(c.t)} abhaken">${c.done ? "✓" : ""}</button>` : `<span class="cl-box">${c.done ? "✓" : ""}</span>`}<span>${C.esc(c.t)}</span></li>`).join("")}</ul></div>`;
  }
  // Lern-Modus
  if (o.study_minutes) {
    h += `<div class="study-live" data-study="${o.id}">📚 <span class="st-text">Lernzeit ${o.study_minutes} Min.</span><i class="st-bar"><i></i></i>
      ${!readonly && isL && (open) ? `<button class="btn btn-ghost btn-xs" data-action="study-open" data-id="${o.id}">⏱ Lern-Timer</button>` : ""}</div>`;
  }
  // Aktionen: Chat, Snooze
  const unread = unreadFor("o" + o.id);
  const chatCount = [...C.state.chat.values()].filter((m) => m.order_id === o.id).length;
  const snooze = !readonly && isL && open && o.timer_kind !== "minuten";
  if (C.serverMode()) h += `<div class="oc-mini-actions">
      <button class="btn btn-ghost btn-xs" data-action="chat-open" data-thread="o${o.id}">💬 Chat${chatCount ? ` (${chatCount})` : ""}${unread ? ` <b class="seg-badge">${unread}</b>` : ""}</button>
      ${snooze ? `<button class="btn btn-ghost btn-xs" data-action="snooze" data-id="${o.id}">⏰ Später erinnern</button>` : ""}
    </div>`;
  return h;
}

/** Ticker: Fristen & Lernzeit live aktualisieren */
export function tick() {
  const now = Date.now();
  for (const el of C.$$(".due-box[data-due]")) {
    const due = new Date(el.dataset.due).getTime(), start = new Date(el.dataset.start).getTime();
    const left = (due - now) / 1000;
    const t = C.$(".due-left", el);
    const txt = humanLeft(left).replace("noch ", "Noch ");
    if (t.textContent !== txt) t.textContent = left < 0 ? "Überfällig" : txt;
    C.$(".due-bar i", el).style.width = Math.max(0, Math.min(100, ((now - start) / (due - start)) * 100)) + "%";
    el.classList.toggle("over", left < 0);
    el.classList.toggle("soon", left >= 0 && left < 3 * 3600);
    el.closest(".order-card")?.classList.toggle("overdue", left < 0);
  }
  for (const el of C.$$(".study-live[data-study]")) {
    const o = C.state.orders.get(Number(el.dataset.study));
    if (!o) continue;
    const sec = studyElapsed(o);
    const min = Math.floor(sec / 60);
    const txt = o.study_state === "laeuft" ? `Lernt gerade (${min}/${o.study_minutes} Min.)` : o.study_state === "pause" ? `Pause ☕ (${min}/${o.study_minutes} Min.)` : o.study_state === "fertig" ? `Gelernt: ${min} Min.` : `Lernzeit ${o.study_minutes} Min. – noch nicht gestartet`;
    const st = C.$(".st-text", el);
    if (st.textContent !== txt) st.textContent = txt;
    C.$(".st-bar i", el).style.width = Math.min(100, (sec / 60 / o.study_minutes) * 100) + "%";
    el.classList.toggle("running", o.study_state === "laeuft");
  }
  studyModalTick();
}

const studyElapsed = (o) => (o.study_elapsed_sec || 0) + (o.study_state === "laeuft" && o.study_started_at ? (Date.now() - new Date(o.study_started_at)) / 1000 : 0);

// ================================================================== Lern-Timer (Pomodoro)
const BLOCK = 25 * 60, BREAK = 5 * 60;
let studyModal = null; // { m, id, breakUntil }

function openStudy(id) {
  const o = C.state.orders.get(id);
  if (!o) return;
  const m = C.openModal(`<div class="study-modal">
    <p class="eyebrow">📚 Lern-Modus · ${C.orderNo(o.id)}</p>
    <h2>${C.esc(o.title)}</h2>
    <div class="st-ring"><svg viewBox="0 0 100 100"><circle class="ring-bg" cx="50" cy="50" r="44"/><circle class="ring" id="st-ring" cx="50" cy="50" r="44" pathLength="100"/></svg>
      <div class="cd-text"><b id="st-clock">25:00</b><small id="st-phase">Lernblock</small></div></div>
    <p class="st-total" id="st-total"></p>
    <div class="modal-actions st-actions" id="st-actions"></div>
    <p class="muted tiny">Pomodoro: 25 Min. lernen, 5 Min. Pause. Die Eltern sehen den Fortschritt live.</p>
  </div>`, { cls: "small" });
  studyModal = { m, id, breakUntil: null };
  studyModalTick(true);
}

function studyModalTick(force) {
  if (!studyModal) return;
  const { m, id } = studyModal;
  if (!m.isConnected) { studyModal = null; return; }
  const o = C.state.orders.get(id);
  if (!o) return;
  const total = o.study_minutes * 60;
  const el = studyElapsed(o);
  const inBlock = el % BLOCK;
  const now = Date.now();
  let clock, phase, frac;
  if (o.study_state === "laeuft") {
    const blockLeft = Math.min(BLOCK - inBlock, total - el);
    clock = C.mmss(blockLeft); phase = "Lernblock 📖"; frac = 1 - blockLeft / Math.min(BLOCK, total);
    if (el >= total) { studyAction(id, "pause", true); return; }
    if (blockLeft <= 0.5 && el > 1) { studyModal.breakUntil = now + BREAK * 1000; studyAction(id, "pause"); play("glocke", C.state.sound); vibrate([200, 100, 200]); }
  } else if (studyModal.breakUntil && studyModal.breakUntil > now) {
    const left = (studyModal.breakUntil - now) / 1000;
    clock = C.mmss(left); phase = "Pause ☕"; frac = 1 - left / BREAK;
  } else {
    clock = C.mmss(Math.min(BLOCK, total - el)); phase = el >= total ? "Geschafft! 🎉" : el ? "Pausiert" : "Bereit"; frac = 0;
    if (studyModal.breakUntil && studyModal.breakUntil <= now) { studyModal.breakUntil = null; play("chime", C.state.sound); }
  }
  C.$("#st-clock", m).textContent = clock;
  C.$("#st-phase", m).textContent = phase;
  C.$("#st-ring", m).style.strokeDashoffset = String(100 - frac * 100);
  C.$("#st-total", m).textContent = `${Math.floor(el / 60)} von ${o.study_minutes} Min. gelernt`;
  const key = `${o.study_state}|${el >= total}|${!!studyModal.breakUntil}`;
  if (force || m.dataset.key !== key) {
    m.dataset.key = key;
    C.$("#st-actions", m).innerHTML = el >= total
      ? `<button class="btn btn-gold btn-lg" data-action="study-done" data-id="${id}">Abgeliefert ✅</button>`
      : o.study_state === "laeuft"
        ? `<button class="btn btn-ghost" data-action="study-pause" data-id="${id}">⏸ Pause</button>`
        : `<button class="btn btn-gold btn-lg" data-action="study-start" data-id="${id}">${el ? "▶ Weiter lernen" : "▶ Lernen starten"}</button>`;
  }
}

async function studyAction(id, action, finished = false) {
  try {
    const o = await C.backend.rpc("order_study", { p_token: C.state.session.token, p_order_id: id, p_action: action });
    C.state.orders.set(o.id, o);
    if (finished) { confetti({ count: 120 }); play("geliefert", C.state.sound); C.toast("Lernzeit geschafft! 🎉", "Jetzt noch auf „Abgeliefert“ tippen.", { icon: "📚", tone: "green" }); }
    C.updateView();
    studyModalTick(true);
  } catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
}

// ================================================================== Snooze
function snoozeMenu(id) {
  const tom = new Date(); tom.setDate(tom.getDate() + 1); tom.setHours(9, 0, 0, 0);
  const opts = [["30 Min.", new Date(Date.now() + 30 * 60e3)], ["1 Std.", new Date(Date.now() + 60 * 60e3)], ["3 Std.", new Date(Date.now() + 3 * 3600e3)], ["Morgen 9:00", tom]];
  const m = C.openModal(`<div class="snooze"><div class="ps-bell">⏰</div><h2>Später erinnern</h2><p class="muted">Du bekommst dann eine Push-Nachricht.</p>
    <div class="snooze-grid">${opts.map(([l, d], i) => `<button class="btn btn-ghost btn-lg" data-sn="${i}">${l}<small>${dayWord(d)} ${hhmm(d)}</small></button>`).join("")}</div>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button></div></div>`, { cls: "small" });
  C.$$("[data-sn]", m).forEach((b) => (b.onclick = async () => {
    const d = opts[Number(b.dataset.sn)][1];
    try {
      const o = await C.backend.rpc("order_snooze", { p_token: C.state.session.token, p_order_id: id, p_until: d.toISOString() });
      C.state.orders.set(o.id, o);
      C.closeModal(m);
      C.toast("Erinnerung gestellt ⏰", `${dayWord(d)} um ${hhmm(d)}`, { icon: "⏰", tone: "green" });
      C.updateView();
    } catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
  }));
}

// ================================================================== Auftraege-Reiter mit Bereichen
const SEGS = [["live", "Live"], ["geplant", "Geplant"], ["verlauf", "Verlauf"], ["kalender", "Kalender"]];
export const plannedArr = () => C.ordersArr().filter((o) => o.status === "geplant").sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
export const groupOk = (o) => !C.state.groupFilter || C.state.groupFilter === "alle" || o.group_id === C.state.groupFilter;

function groupFilterHTML() {
  const f = C.state.groupFilter || "alle";
  return `<div class="group-filter">${[["alle", "Alle", "#f5c451", "✦"], ...GROUPS.map((g) => [g.id, g.label, g.color, g.emoji])].map(([id, l, c, e]) =>
    `<button class="chip chip-sm grp-chip ${f === id ? "on" : ""}" style="--g:${c}" data-action="group-filter" data-value="${id}" title="${l}">${e}<span> ${l}</span></button>`).join("")}</div>`;
}

export function mountOrders(view) {
  const seg = C.state.orderSeg || "live";
  const planned = plannedArr().length;
  view.innerHTML = `${C.state.role === "lieferant" && seg === "live" ? C.hubHTML() : ""}<div class="orders-seg">${SEGS.map(([id, l]) => `<button class="rs-btn ${seg === id ? "on" : ""}" data-action="order-seg" data-value="${id}">${l}${id === "geplant" && planned ? ` <b class="seg-badge gold">${planned}</b>` : ""}</button>`).join("")}</div>
    ${seg !== "kalender" ? groupFilterHTML() : ""}
    <div id="orders-body"></div>`;
  const body = C.$("#orders-body");
  if (seg === "live") { C.mountLiveList(body); if (C.state.role === "lieferant") body.insertAdjacentHTML("afterbegin", `<div id="today-box"></div>`); updateToday(); }
  else if (seg === "verlauf") C.mountHistory(body);
  else if (seg === "geplant") body.innerHTML = plannedHTML();
  else body.innerHTML = calendarHTML();
  fillSigned();
}
export function updateOrders() {
  const seg = C.state.orderSeg || "live";
  if (seg === "live") { C.updateLiveList(); updateToday(); }
  else if (seg === "verlauf") C.updateHistory();
  else if (seg === "geplant") { const b = C.$("#orders-body"); if (b) b.innerHTML = plannedHTML(); }
  else { const b = C.$("#orders-body"); if (b && !b.contains(document.activeElement)) b.innerHTML = calendarHTML(); }
  const pb = C.$('.orders-seg [data-value="geplant"]');
  const n = plannedArr().length;
  if (pb) pb.innerHTML = `Geplant${n ? ` <b class="seg-badge gold">${n}</b>` : ""}`;
  fillSigned();
}

function plannedHTML() {
  const list = plannedArr().filter(groupOk);
  if (!list.length) return `<div class="empty"><div class="empty-art">📅</div><h2>Nichts geplant</h2><p>${C.state.role === "lieferant" ? "Freie Zukunft! 😎" : "Beim Bestellen unter „Start“ z. B. „Morgen“ wählen."}</p></div>`;
  let lastDay = "";
  return `<ul class="plan-list">${list.map((o) => {
    const s = new Date(o.starts_at);
    const day = dayWord(s);
    const head = day !== lastDay ? `<li class="day-head">${day}</li>` : "";
    lastDay = day;
    const g = GROUP[o.group_id] || GROUP.sonstiges;
    return `${head}<li class="plan-row" style="--g:${g.color}" data-action="open-order" data-id="${o.id}">
      <span class="pl-time">${hhmm(s)}</span><span class="h-icon cat-${o.category}">${ICONS[o.category] || ICONS.sonstiges}</span>
      <div><b>${C.esc(o.title)}</b><small>für ${C.esc(o.orderer)} · ${o.timer_kind === "frist" ? `Frist bis ${fmtDue(o.deadline)}` : o.timer_kind === "kein" ? "kein Timer" : `${Math.round(o.time_limit_sec / 60)} Min.-Timer`}${(o.checklist || []).length ? ` · ☑️ ${o.checklist.length}` : ""}</small></div>
      ${C.state.role === "auftraggeber" && String(o.orderer).toLowerCase() === String(C.myProfile()?.name || "").toLowerCase() ? `<button class="icon-btn danger" data-action="cancel" data-id="${o.id}" aria-label="Absagen">${UI.x}</button>` : `<span class="badge grp" style="--g:${g.color}">${g.emoji}</span>`}
    </li>`;
  }).join("")}</ul>`;
}

// ---------------- Heute-Uebersicht (Lieferant)
function urgency(o) {
  if (o.deadline && new Date(o.deadline) < new Date()) return -1e12 + new Date(o.deadline).getTime();
  const prio = { sofort: 0, dringend: 1, normal: 2 }[o.priority] * 1e11;
  return prio + (o.deadline ? new Date(o.deadline).getTime() : 9e12);
}
function updateToday() {
  const box = C.$("#today-box");
  if (!box) return;
  const end = new Date(); end.setHours(23, 59, 59, 999);
  const open = C.ordersArr().filter((o) => OPEN.includes(o.status) && (!o.deadline || new Date(o.deadline) <= end || o.timer_kind === "minuten"));
  const startsToday = plannedArr().filter((o) => new Date(o.starts_at) <= end);
  const items = [...open, ...startsToday].sort((a, b) => urgency(a) - urgency(b));
  const nextPlanned = plannedArr().find((o) => new Date(o.starts_at) > end);
  const html = `<div class="card today-card">
    <div class="td-head"><b>☀️ Heute zu tun</b><small>${items.length ? `${items.length} ${items.length === 1 ? "Sache" : "Sachen"}` : "alles erledigt"}</small></div>
    ${items.length ? `<ul>${items.slice(0, 8).map((o) => {
      const over = o.deadline && new Date(o.deadline) < new Date();
      const when = o.status === "geplant" ? `📅 ab ${hhmm(new Date(o.starts_at))}` : o.timer_kind === "kein" ? "∞ offen" : over ? "🔴 überfällig" : o.timer_kind === "frist" ? `bis ${hhmm(new Date(o.deadline))}` : (new Date(o.deadline) - Date.now()) > 3600e3 ? `⏱ ${humanLeft((new Date(o.deadline) - Date.now()) / 1000).replace("noch ", "")}` : `⏱ ${C.mmss((new Date(o.deadline) - Date.now()) / 1000)}`;
      return `<li class="${over ? "over" : ""}" data-action="highlight" data-id="${o.id}"><span>${o.icon}</span><b>${C.esc(o.title)}</b>${o.priority !== "normal" ? `<i class="td-prio p-${o.priority}">${o.priority === "sofort" ? "SOFORT" : "dringend"}</i>` : ""}<small>${when}</small></li>`;
    }).join("")}</ul>` : `<p class="muted">Nichts mehr für heute 🎉</p>`}
    ${nextPlanned ? `<p class="td-next">Demnächst: <b>${dayWord(new Date(nextPlanned.starts_at))}: ${nextPlanned.icon} ${C.esc(nextPlanned.title)}</b> (${hhmm(new Date(nextPlanned.starts_at))})</p>` : ""}
  </div>`;
  if (box.innerHTML !== html) box.innerHTML = html;
}

// ---------------- Kalender
function calItems(from, to) {
  const items = [];
  for (const o of C.ordersArr()) {
    if (o.status === "storniert" || !groupOk(o)) continue;
    if (o.status === "geplant") items.push({ d: new Date(o.starts_at), o, kind: "start" });
    if (o.timer_kind === "frist" && o.deadline && o.status !== "abgeliefert") items.push({ d: new Date(o.deadline), o, kind: "frist" });
  }
  // wiederkehrende Auftraege als Vorschau
  for (const r of C.state.recurring.values()) {
    if (r.paused) continue;
    for (let d = new Date(from); d < to; d.setDate(d.getDate() + 1)) {
      const iso = ((d.getDay() + 6) % 7) + 1;
      if (!r.weekdays.includes(iso)) continue;
      const when = at(isoDate(d), String(r.time_of_day).slice(0, 5));
      if (when > new Date()) items.push({ d: when, rec: r, kind: "rec" });
    }
  }
  return items.filter((i) => i.d >= from && i.d < to).sort((a, b) => a.d - b.d);
}
function itemHTML(i) {
  const t = i.rec ? i.rec.template : i.o;
  const g = GROUP[i.rec ? t.group_id || GROUP_OF[t.category] : i.o.group_id] || GROUP.sonstiges;
  const lbl = i.kind === "start" ? "Start" : i.kind === "frist" ? "Frist" : "🔁";
  return `<li class="cal-item k-${i.kind}" style="--g:${g.color}" ${i.o ? `data-action="open-order" data-id="${i.o.id}"` : ""}><span>${hhmm(i.d)}</span><b>${t.icon} ${C.esc(t.title)}</b><small>${lbl}</small></li>`;
}

function calendarHTML() {
  const mode = C.state.calMode || "woche";
  const ref = C.state.calRef ? new Date(C.state.calRef) : new Date();
  ref.setHours(0, 0, 0, 0);
  let from, to, title;
  if (mode === "woche") {
    from = new Date(ref); from.setDate(ref.getDate() - ((ref.getDay() + 6) % 7));
    to = new Date(from); to.setDate(from.getDate() + 7);
    const last = new Date(to); last.setDate(to.getDate() - 1);
    title = `${from.toLocaleDateString("de-DE", { day: "numeric", month: "short" })} – ${last.toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" })}`;
  } else {
    from = new Date(ref.getFullYear(), ref.getMonth(), 1);
    to = new Date(ref.getFullYear(), ref.getMonth() + 1, 1);
    title = from.toLocaleDateString("de-DE", { month: "long", year: "numeric" });
  }
  const items = calItems(from, to);
  const today = new Date();
  const head = `<div class="cal-head">
      <div class="seg-chips"><button class="chip chip-sm ${mode === "woche" ? "on" : ""}" data-action="cal-mode" data-value="woche">Woche</button><button class="chip chip-sm ${mode === "monat" ? "on" : ""}" data-action="cal-mode" data-value="monat">Monat</button></div>
      <div class="cal-nav"><button class="icon-btn" data-action="cal-nav" data-d="-1" aria-label="Zurück">‹</button><b>${title}</b><button class="icon-btn" data-action="cal-nav" data-d="1" aria-label="Weiter">›</button><button class="chip chip-sm" data-action="cal-today">Heute</button></div>
    </div>`;
  if (mode === "woche") {
    const days = [...Array(7)].map((_, i) => { const d = new Date(from); d.setDate(from.getDate() + i); return d; });
    return head + `<div class="cal-week">${days.map((d) => {
      const its = items.filter((i) => sameDay(i.d, d));
      return `<div class="cw-day ${sameDay(d, today) ? "today" : ""}"><div class="cw-date"><small>${d.toLocaleDateString("de-DE", { weekday: "short" })}</small><b>${d.getDate()}</b></div>
        <ul>${its.map(itemHTML).join("") || `<li class="cal-empty">–</li>`}</ul></div>`;
    }).join("")}</div>${legendHTML()}`;
  }
  const first = (from.getDay() + 6) % 7;
  const cells = [];
  for (let i = 0; i < first; i++) cells.push(null);
  for (let d = new Date(from); d < to; d.setDate(d.getDate() + 1)) cells.push(new Date(d));
  const sel = C.state.calDay ? new Date(C.state.calDay) : today;
  const selItems = calItems(new Date(sel.getFullYear(), sel.getMonth(), sel.getDate()), new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() + 1));
  return head + `<div class="cal-month"><div class="cm-wd">${["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((w) => `<small>${w}</small>`).join("")}</div>
    <div class="cm-grid">${cells.map((d) => {
      if (!d) return `<span class="cm-cell blank"></span>`;
      const its = items.filter((i) => sameDay(i.d, d));
      const dots = [...new Set(its.map((i) => (GROUP[i.o?.group_id || i.rec?.template.group_id || GROUP_OF[i.rec?.template.category]] || GROUP.sonstiges).color))].slice(0, 4);
      return `<button class="cm-cell ${sameDay(d, today) ? "today" : ""} ${sameDay(d, sel) ? "sel" : ""} ${its.length ? "has" : ""}" data-action="cal-day" data-value="${isoDate(d)}"><b>${d.getDate()}</b><span class="cm-dots">${dots.map((c) => `<i style="background:${c}"></i>`).join("")}</span>${its.length > 1 ? `<small>${its.length}</small>` : ""}</button>`;
    }).join("")}</div></div>
    <div class="cal-daylist"><h4 class="day-head">${dayWord(sel)}</h4><ul>${selItems.map(itemHTML).join("") || `<li class="cal-empty">Nichts geplant</li>`}</ul></div>${legendHTML()}`;
}
const legendHTML = () => `<p class="cal-legend muted tiny"><span class="k-start">● Start</span> <span class="k-frist">● Frist</span> <span class="k-rec">● 🔁 Wiederholung</span></p>`;

// ================================================================== Chat
const QUICK_REPLIES = ["👍 Ok", "⏳ Komme gleich", "❓ Frage", "✅ Erledigt"];
const REACTIONS = ["❤️", "😂", "👍"];
const EMOJI_PICK = ["😀", "😂", "😍", "😎", "🤔", "😴", "🙏", "👍", "👎", "❤️", "🎉", "🔥", "☕", "🍕", "🐕", "📚", "🧹", "🛒", "✅", "⏳", "❓", "🚀", "💪", "🍀"];

const threadOf = (m) => (m.order_id ? "o" + m.order_id : "family");
const myId = () => C.myProfile()?.id;
function lastRead(thread, profileId = myId()) {
  return C.state.chatReads.find((r) => r.profile_id === profileId && r.thread === thread)?.last_read_id || 0;
}
export function unreadFor(thread) {
  if (!C.serverMode() || !myId()) return 0;
  const lr = lastRead(thread);
  let n = 0;
  for (const m of C.state.chat.values()) if (threadOf(m) === thread && m.id > lr && m.profile_id !== myId()) n++;
  return n;
}
export function unreadTotal() {
  if (!C.serverMode() || !myId()) return 0;
  const reads = new Map(C.state.chatReads.filter((r) => r.profile_id === myId()).map((r) => [r.thread, r.last_read_id]));
  let n = 0;
  for (const m of C.state.chat.values()) if (m.profile_id !== myId() && m.id > (reads.get(threadOf(m)) || 0)) n++;
  return n;
}

function threads() {
  const map = new Map([["family", { thread: "family", last: null }]]);
  for (const m of C.state.chat.values()) {
    const t = threadOf(m);
    const e = map.get(t) || { thread: t, last: null };
    if (!e.last || m.id > e.last.id) e.last = m;
    map.set(t, e);
  }
  return [...map.values()].sort((a, b) => (a.thread === "family" ? -1 : b.thread === "family" ? 1 : (b.last?.id || 0) - (a.last?.id || 0)));
}
function threadTitle(t) {
  if (t === "family") return { icon: "👨‍👩‍👦", title: "Familien-Chat", sub: "Alle" };
  const o = C.state.orders.get(Number(t.slice(1)));
  return o ? { icon: o.icon, title: o.title, sub: `${C.orderNo(o.id)} · ${o.orderer}` } : { icon: "📦", title: `Auftrag ${C.orderNo(Number(t.slice(1)))}`, sub: "" };
}

export function mountChat(view) {
  if (!C.state.chatThread && innerWidth >= 900) C.state.chatThread = "family";
  const t = C.state.chatThread;
  view.innerHTML = `<section class="page chat-page ${t ? "has-thread" : ""}">
    <aside class="chat-list" id="chat-list"></aside>
    <div class="chat-main" id="chat-main">${t ? "" : `<div class="empty chat-pick"><div class="empty-art">💬</div><h2>Wähle einen Chat</h2></div>`}</div>
  </section>`;
  renderThreadList();
  if (t) renderThread(C.$("#chat-main"), t);
}
export function updateChat() {
  renderThreadList();
  const main = C.$("#chat-main");
  if (main && C.state.chatThread) updateThread(main, C.state.chatThread);
}

function renderThreadList() {
  const el = C.$("#chat-list");
  if (!el) return;
  el.innerHTML = `<h1 class="chat-h1">Chat</h1><ul>${C.chatRowHTML()}${threads().map(({ thread, last }) => {
    const tt = threadTitle(thread);
    const u = unreadFor(thread);
    return `<li class="ct-row ${C.state.chatThread === thread ? "on" : ""}" data-action="chat-thread" data-thread="${thread}">
      <span class="ct-ic">${tt.icon}</span><div><b>${C.esc(tt.title)}</b><small>${last ? `${C.esc(last.author)}: ${C.esc(last.body || "📷 Foto")}` : C.esc(tt.sub || "Noch keine Nachrichten")}</small></div>
      ${u ? `<b class="seg-badge">${u}</b>` : last ? `<small class="ct-time">${C.rel(last.created_at)}</small>` : ""}</li>`;
  }).join("")}</ul>`;
}

function msgHTML(m, readers) {
  const mine = m.profile_id === myId();
  const reacts = Object.entries(m.reactions || {}).filter(([, a]) => a.length);
  const seen = mine && readers.some((r) => r.last_read_id >= m.id);
  return `<div class="msg ${mine ? "mine" : ""}" data-mid="${m.id}">
    ${mine ? "" : `<span class="msg-author">${C.esc(m.author)}</span>`}
    <div class="bubble">${m.photo_path ? `<button class="msg-photo" data-action="sign-view" data-path="${m.photo_path}"><img data-sign="${m.photo_path}" alt="Foto"></button>` : ""}${m.body ? `<p>${linkify(C.esc(m.body))}</p>` : ""}
      <span class="msg-meta">${C.fmtTime(m.created_at)}${mine ? ` <i class="tick ${seen ? "seen" : ""}">${seen ? "✓✓" : "✓"}</i>` : ""}</span>
      <span class="react-bar">${REACTIONS.map((e) => `<button data-action="chat-react" data-mid="${m.id}" data-e="${e}" aria-label="Reaktion ${e}">${e}</button>`).join("")}</span>
    </div>
    ${reacts.length ? `<div class="reacts">${reacts.map(([e, a]) => `<button class="${a.includes(C.myProfile()?.name) ? "me" : ""}" data-action="chat-react" data-mid="${m.id}" data-e="${e}" title="${C.esc(a.join(", "))}">${e} ${a.length}</button>`).join("")}</div>` : ""}
  </div>`;
}
const linkify = (s) => s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');

function renderThread(main, thread, modal = false) {
  const tt = threadTitle(thread);
  main.innerHTML = `<div class="chat-thread" data-thread="${thread}">
    <header class="ch-head">${modal ? "" : `<button class="icon-btn ch-back" data-action="chat-back" aria-label="Zurück">‹</button>`}<span class="ct-ic">${tt.icon}</span><div><b>${C.esc(tt.title)}</b><small>${C.esc(tt.sub)}</small></div>
      ${thread !== "family" ? `<button class="btn btn-ghost btn-xs" data-action="open-order" data-id="${thread.slice(1)}">Auftrag</button>` : ""}</header>
    <div class="ch-msgs" id="ch-msgs-${thread}"></div>
    <div class="ch-typing" id="ch-typing-${thread}"></div>
    <div class="ch-quick">${QUICK_REPLIES.map((q) => `<button class="chip chip-sm" data-action="chat-quick" data-thread="${thread}" data-text="${q}">${q}</button>`).join("")}</div>
    <div class="ch-input">
      <button class="icon-btn" data-action="chat-emoji" data-thread="${thread}" aria-label="Emoji">😊</button>
      <label class="icon-btn" aria-label="Foto senden">📷<input type="file" accept="image/*" hidden data-chatphoto="${thread}"></label>
      <textarea class="input" rows="1" maxlength="1000" placeholder="Nachricht…" data-chatinput="${thread}"></textarea>
      <button class="btn btn-gold btn-sm ch-send" data-action="chat-send" data-thread="${thread}" aria-label="Senden">➤</button>
    </div>
    <div class="emoji-pop" hidden id="emoji-${thread}">${EMOJI_PICK.map((e) => `<button data-action="chat-emoji-pick" data-thread="${thread}" data-e="${e}">${e}</button>`).join("")}</div>
  </div>`;
  const inp = C.$(`[data-chatinput="${thread}"]`, main);
  inp.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(thread); } };
  inp.oninput = () => { inp.style.height = "auto"; inp.style.height = Math.min(120, inp.scrollHeight) + "px"; typing(thread); };
  C.$(`[data-chatphoto="${thread}"]`, main).onchange = (e) => sendPhoto(thread, e.target);
  updateThread(main, thread, true);
}

function updateThread(main, thread, scroll = false) {
  const box = C.$(`#ch-msgs-${thread}`, main);
  if (!box) return;
  const msgs = [...C.state.chat.values()].filter((m) => threadOf(m) === thread).sort((a, b) => a.id - b.id);
  const readers = C.state.chatReads.filter((r) => r.thread === thread && r.profile_id !== myId());
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  let lastDay = "";
  const html = msgs.length ? msgs.map((m) => {
    const day = dayWord(new Date(m.created_at));
    const sep = day !== lastDay ? `<div class="ch-day">${day}</div>` : "";
    lastDay = day;
    return sep + msgHTML(m, readers);
  }).join("") : `<div class="empty ch-empty"><div class="empty-art">💬</div><p>${thread === "family" ? "Sag Hallo zur Familie! 👋" : "Fragen zum Auftrag? Hier rein damit."}</p></div>`;
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; fillSigned(); }
  if (scroll || atBottom) box.scrollTop = box.scrollHeight;
  markRead(thread);
}

let readTimer = null;
function markRead(thread) {
  if (document.visibilityState !== "visible" || !C.state.session) return;
  const max = Math.max(0, ...[...C.state.chat.values()].filter((m) => threadOf(m) === thread).map((m) => m.id));
  if (!max || lastRead(thread) >= max) return;
  // lokal sofort, Server leicht verzoegert
  const r = C.state.chatReads.find((x) => x.profile_id === myId() && x.thread === thread);
  if (r) r.last_read_id = max; else C.state.chatReads.push({ profile_id: myId(), thread, last_read_id: max });
  clearTimeout(readTimer);
  readTimer = setTimeout(() => C.backend.rpc("chat_read", { p_token: C.state.session.token, p_thread: thread, p_last_id: max }).catch(() => {}), 400);
  C.updateBadges?.();
  renderThreadList();
}

async function send(thread, text) {
  const inp = C.$(`[data-chatinput="${thread}"]`);
  const body = (text ?? inp?.value ?? "").trim();
  if (!body) return;
  if (!text && inp) { inp.value = ""; inp.style.height = "auto"; }
  try {
    const m = await C.backend.rpc("chat_send", { p_token: C.state.session.token, p_order_id: thread === "family" ? null : Number(thread.slice(1)), p_body: body, p_photo_path: null });
    C.state.chat.set(m.id, m);
    C.backend.notifyRaw({ type: "chat", messageId: m.id });
    play("klick", C.state.sound);
    refreshChatViews(thread, true);
  } catch (e) { C.toast("Nicht gesendet", e.message, { tone: "red", icon: "💬" }); if (inp && !text) inp.value = body; }
}

async function sendPhoto(thread, input) {
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    const blob = await compressImage(file);
    const up = await C.backend.photo({ action: "chat-upload" });
    await C.backend.uploadPhoto(up.path, up.signedToken, blob);
    signed.set(up.path, { url: URL.createObjectURL(blob), until: Date.now() + 50 * 60e3 });
    const m = await C.backend.rpc("chat_send", { p_token: C.state.session.token, p_order_id: thread === "family" ? null : Number(thread.slice(1)), p_body: null, p_photo_path: up.path });
    C.state.chat.set(m.id, m);
    C.backend.notifyRaw({ type: "chat", messageId: m.id });
    refreshChatViews(thread, true);
  } catch (e) { C.toast("Foto nicht gesendet", e.message, { tone: "red", icon: "📷" }); }
}

function refreshChatViews(thread, scroll) {
  for (const main of C.$$(".chat-thread")) if (main.dataset.thread === thread) updateThread(main.parentElement, thread, scroll);
  renderThreadList();
  C.updateBadges?.();
}

// Tippt gerade… (Realtime Broadcast, nichts wird gespeichert)
let typingCh = null, lastTyping = 0;
const typingShown = new Map();
function typingChannel() {
  if (typingCh || !C.backend.sb) return typingCh;
  // pro Familie ein eigener Kanal
  const fam = C.state.session?.family?.id;
  if (!fam) return null;
  typingCh = C.backend.sb.channel("lucky-typing-" + fam, { config: { broadcast: { self: false } } })
    .on("broadcast", { event: "typing" }, ({ payload }) => {
      if (!payload || payload.who === C.myProfile()?.name) return;
      typingShown.set(payload.thread, { who: payload.who, until: Date.now() + 3500 });
      showTyping(payload.thread);
    }).subscribe();
  return typingCh;
}
function typing(thread) {
  const ch = typingChannel();
  if (!ch || Date.now() - lastTyping < 1800) return;
  lastTyping = Date.now();
  ch.send({ type: "broadcast", event: "typing", payload: { thread, who: C.myProfile()?.name } });
}
function showTyping(thread) {
  const el = C.$(`#ch-typing-${thread}`);
  const t = typingShown.get(thread);
  if (!el) return;
  if (t && t.until > Date.now()) {
    el.innerHTML = `<span class="dots"><i></i><i></i><i></i></span> ${C.esc(t.who)} schreibt…`;
    setTimeout(() => showTyping(thread), 1000);
  } else el.innerHTML = "";
}
export function startTyping() { typingChannel(); }

export function openThreadModal(thread) {
  const m = C.openModal(`<div class="chat-modal" id="chat-modal-body"></div>`, { cls: "chat-modal-wrap" });
  renderThread(C.$("#chat-modal-body", m), thread, true);
}

// ================================================================== Daten & Echtzeit
export async function loadAll() {
  if (!C.serverMode()) return;
  const [msgs, reads] = await Promise.all([
    C.backend.list("chat_messages", "id", false, 800).catch(() => []),
    C.backend.list("chat_reads", "updated_at", false, 500).catch(() => []),
  ]);
  C.state.chat = new Map(msgs.map((m) => [m.id, m]));
  C.state.chatReads = reads;
}

export function onTable(table, p) {
  if (table === "chat_messages" && p.new?.id) {
    const isNew = !C.state.chat.has(p.new.id);
    C.state.chat.set(p.new.id, p.new);
    const thread = threadOf(p.new);
    if (isNew && p.new.profile_id !== myId() && C.state.loaded) {
      const viewing = (C.state.tab === "chat" && C.state.chatThread === thread) || C.$(`.chat-modal-wrap .chat-thread[data-thread="${thread}"]`);
      if (!viewing) {
        const tt = threadTitle(thread);
        C.toast(`💬 ${p.new.author}${thread === "family" ? "" : ` · ${tt.title}`}`, p.new.body || "📷 Foto", { icon: "💬", timeout: 6000, action: { label: "Öffnen", fn: () => { C.state.chatThread = thread; C.setTab("chat"); C.mountView(); } } });
        play("pling", C.state.sound);
      }
      typingShown.delete(thread);
      showTyping(thread);
    }
    refreshChatViews(thread, false);
    if (thread !== "family" && C.state.tab !== "chat") C.updateView();
    return true;
  }
  if (table === "chat_reads" && p.new) {
    const i = C.state.chatReads.findIndex((r) => r.profile_id === p.new.profile_id && r.thread === p.new.thread);
    if (i >= 0) C.state.chatReads[i] = p.new; else C.state.chatReads.push(p.new);
    refreshChatViews(p.new.thread, false);
    return true;
  }
  return false;
}

// ================================================================== Einstellungen (Mehr)
export function settingsCardHTML() {
  if (!C.serverMode()) return "";
  const rem = reminders();
  const dk = defaultTimerKind();
  return `<div class="card set-card">
    <h3 class="card-title">⏱️ Zeiten &amp; Chat</h3>
    <div class="set-row col"><div><b>⏰ Erinnerungen vor Fristen</b><small>Gilt für die ganze Familie</small></div>
      <div class="seg-chips">${REM_OPTIONS.map(([m, l]) => `<button class="chip chip-sm ${rem.includes(m) ? "on" : ""}" data-action="rem-toggle" data-value="${m}">${l} vorher</button>`).join("")}</div></div>
    <div class="set-row col"><div><b>Standard-Zeitart beim Erstellen</b><small>Auf diesem Gerät</small></div>
      <div class="seg-chips">${[["minuten", "⏱ Minuten"], ["frist", "📅 Tage"], ["kein", "∞ Kein Timer"]].map(([id, l]) => `<button class="chip chip-sm ${dk === id ? "on" : ""}" data-action="def-timer" data-value="${id}">${l}</button>`).join("")}</div></div>
  </div>`;
}
export async function loadChatPush() {
  const cb = C.$("#chat-push");
  if (!cb || !C.state.session) return;
  try {
    const me = (await C.backend.rpc("my_devices", { p_token: C.state.session.token })).find((d) => d.is_me);
    cb.checked = me ? me.chat_push : true;
    cb.disabled = false;
  } catch {}
}
export function onChange(t) {
  if (t.id === "chat-push") {
    C.backend.rpc("device_set_chat_push", { p_token: C.state.session.token, p_on: t.checked })
      .then(() => C.toast(t.checked ? "Chat-Push an" : "Chat-Push aus", "", { icon: "💬" }))
      .catch((e) => C.toast("Fehler", e.message, { tone: "red" }));
    return true;
  }
  return false;
}

// ================================================================== Klicks
export const CLICK = {
  "start-mode": (el) => {
    const f = C.state.form;
    f.startMode = el.dataset.value;
    C.$$("#start-modes .chip").forEach((b) => b.classList.toggle("on", b === el));
    C.$(".start-opts").hidden = f.startMode === "jetzt";
    C.$("#start-date-row").hidden = f.startMode !== "datum";
    if (f.startMode === "heute") { const d = new Date(Date.now() + 3600e3); f.startTime = `${pad(d.getHours())}:00`; C.$("#start-time").value = f.startTime; }
    if (f.startMode === "morgen" && f.startTime < "06:00") { f.startTime = "08:00"; C.$("#start-time").value = f.startTime; }
    refreshFrist();
  },
  "timer-kind": (el) => selectTimerKind(el.dataset.value),
  "frist-mode": (el) => {
    const f = C.state.form;
    f.fristMode = el.dataset.value;
    C.$$("#frist-modes .chip").forEach((b) => b.classList.toggle("on", b === el));
    C.$("#frist-date-row").hidden = f.fristMode !== "datum";
    C.$("#frist-time-row").hidden = !["morgen", "freitag", "datum"].includes(f.fristMode);
    refreshFrist();
  },
  "group-pick": (el) => { C.state.form.group = el.dataset.value; C.$$("#group-chips .chip").forEach((b) => b.classList.toggle("on", b === el)); },
  "study-min": (el) => { C.state.form.studyMinutes = Number(el.dataset.value) || null; C.$$("#study-row .chip").forEach((b) => b.classList.toggle("on", b === el)); C.refreshPreview?.(); },
  "cl-add": () => {
    const inp = C.$("#cl-new");
    const t = inp.value.trim();
    if (!t) return inp.focus();
    C.state.form.checklist.push({ t, done: false });
    inp.value = "";
    C.$("#cl-list").innerHTML = checklistEditHTML();
    inp.focus();
  },
  "cl-preset": () => {
    const f = C.state.form;
    for (const t of CHECKLIST_PRESETS[f.cat] || []) if (!f.checklist.some((c) => c.t === t)) f.checklist.push({ t, done: false });
    C.$("#cl-list").innerHTML = checklistEditHTML();
  },
  "cl-del": (el) => { C.state.form.checklist.splice(Number(el.dataset.i), 1); C.$("#cl-list").innerHTML = checklistEditHTML(); },
  "att-link": () => {
    const inp = C.$("#att-url");
    let url = inp.value.trim();
    if (!url) return inp.focus();
    if (!/^https?:\/\//i.test(url)) url = "https://" + url;
    try { const u = new URL(url); C.state.form.attachments.push({ type: "link", url: u.href, title: u.hostname.replace(/^www\./, "") }); }
    catch { return C.toast("Link prüfen", "Das sieht nicht wie ein Link aus.", { tone: "red", icon: "🔗" }); }
    inp.value = "";
    C.$("#att-list").innerHTML = attachEditHTML();
  },
  "att-del": (el) => { C.state.form.attachments.splice(Number(el.dataset.i), 1); C.$("#att-list").innerHTML = attachEditHTML(); },
  "cl-toggle": async (el) => {
    const id = Number(el.dataset.id), i = Number(el.dataset.i);
    const o = C.state.orders.get(id);
    const done = !o.checklist[i].done;
    o.checklist[i].done = done;
    el.textContent = done ? "✓" : "";
    el.closest("li").classList.toggle("done", done);
    if (done) { sparkle(el, 6); play("klick", C.state.sound); }
    try {
      const cl = await C.backend.rpc("order_check_item", { p_token: C.state.session.token, p_order_id: id, p_index: i, p_done: done });
      o.checklist = cl;
      if (cl.every((c) => c.done)) C.toast("Alle Schritte erledigt ✅", "Jetzt noch abliefern!", { icon: "☑️", tone: "green" });
      C.updateView();
    } catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
  },
  "study-open": (el) => openStudy(Number(el.dataset.id)),
  "study-start": (el) => { unlockAudio(); studyAction(Number(el.dataset.id), "start"); },
  "study-pause": (el) => studyAction(Number(el.dataset.id), "pause"),
  "study-done": (el) => { const id = Number(el.dataset.id); C.closeModal(); C.changeStatus(document.createElement("button"), id, "abgeliefert"); },
  snooze: (el) => snoozeMenu(Number(el.dataset.id)),
  "sign-view": (el) => showSigned(el.dataset.path),
  "order-seg": (el) => { C.state.orderSeg = el.dataset.value; C.mountView(); },
  "group-filter": (el) => { C.state.groupFilter = el.dataset.value; C.mountView(); },
  "cal-mode": (el) => { C.state.calMode = el.dataset.value; C.updateView(); },
  "cal-nav": (el) => {
    const d = C.state.calRef ? new Date(C.state.calRef) : new Date();
    if ((C.state.calMode || "woche") === "woche") d.setDate(d.getDate() + 7 * Number(el.dataset.d)); else d.setMonth(d.getMonth() + Number(el.dataset.d), 1);
    C.state.calRef = d.toISOString(); C.updateView();
  },
  "cal-today": () => { C.state.calRef = null; C.state.calDay = null; C.updateView(); },
  "cal-day": (el) => { C.state.calDay = el.dataset.value + "T12:00:00"; C.updateView(); },
  highlight: (el) => C.highlight(Number(el.dataset.id)),
  "chat-open": (el) => openThreadModal(el.dataset.thread),
  "chat-thread": (el) => { C.state.chatThread = el.dataset.thread; C.mountView(); },
  "chat-back": () => { C.state.chatThread = null; C.mountView(); },
  "chat-send": (el) => send(el.dataset.thread),
  "chat-quick": (el) => send(el.dataset.thread, el.dataset.text),
  "chat-emoji": (el) => { const p = C.$(`#emoji-${el.dataset.thread}`); p.hidden = !p.hidden; },
  "chat-emoji-pick": (el) => {
    const inp = C.$(`[data-chatinput="${el.dataset.thread}"]`);
    inp.value += el.dataset.e;
    inp.focus();
  },
  "chat-react": async (el) => {
    try {
      const m = await C.backend.rpc("chat_react", { p_token: C.state.session.token, p_message_id: Number(el.dataset.mid), p_emoji: el.dataset.e });
      C.state.chat.set(m.id, m);
      sparkle(el, 5);
      refreshChatViews(threadOf(m), false);
    } catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
  },
  "rem-toggle": async (el) => {
    const m = Number(el.dataset.value);
    let rem = [...reminders()];
    rem = rem.includes(m) ? rem.filter((x) => x !== m) : [...rem, m].sort((a, b) => b - a);
    C.state.settings = { ...C.state.settings, reminders: rem };
    el.classList.toggle("on", rem.includes(m));
    try { await C.backend.saveSettings(C.state.settings); C.toast("Erinnerungen gespeichert", rem.length ? rem.map((x) => REM_OPTIONS.find((o) => o[0] === x)?.[1]).join(" + ") + " vor der Frist" : "Keine Erinnerungen", { icon: "⏰" }); }
    catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
  },
  "def-timer": (el) => { localStorage.setItem("lucky.defaultTimer", el.dataset.value); el.parentElement.querySelectorAll(".chip").forEach((b) => b.classList.toggle("on", b === el)); },
};
