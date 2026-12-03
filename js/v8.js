// Lucky Industries – Version 6, Teil 1: Café-Karte, Rezeptbuch, Familien-Pinnwand, Bewertungs-Pinnwand, Siri & Kurzbefehle
import { CAT, CATEGORIES, GROUP_OF, defaults, summarize, titleFor } from "./catalog.js";
import { play, sparkle, vibrate } from "./effects.js";

let C;
export function initV8(ctx) { C = ctx; }

const D = { menu: new Map(), special: null, recipes: new Map(), notes: new Map() };
const tok = () => C.state.session?.token;
const me = () => C.myProfile();
const isCourier = () => C.state.role === "lieferant";
const e = (s) => C.esc(s);
const OPEN = ["angefordert", "angenommen", "unterwegs"];
export const todayISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

// ================================================================== Daten
const LOAD = {
  menu_items: async () => { D.menu = new Map((await C.backend.list("menu_items", "sort", true, 200)).map((m) => [m.id, m])); },
  menu_specials: async () => { D.special = (await C.backend.list("menu_specials", "day", false, 1))[0] || null; },
  recipes: async () => { D.recipes = new Map((await C.backend.list("recipes", "id", true, 1000)).map((r) => [r.id, r])); },
  family_notes: async () => { D.notes = new Map((await C.backend.list("family_notes", "id", false, 300)).map((n) => [n.id, n])); },
};
export async function loadAll() {
  if (!C.serverMode() || !C.state.session) return;
  await Promise.all(Object.entries(LOAD).map(([t, f]) => f().catch((err) => console.warn(t, err))));
  refresh();
}
const timers = {};
export function onTable(table) {
  if (!LOAD[table]) return false;
  clearTimeout(timers[table]);
  timers[table] = setTimeout(() => LOAD[table]().then(refresh).catch(() => {}), 150);
  return true;
}
async function reload(table) { await LOAD[table](); refresh(); }
function refresh() {
  for (const el of C.$$(".pg[data-page]")) PAGES[el.dataset.page]?.(el);
  for (const el of C.$$("[data-hub]")) el.innerHTML = hubInner();
  C.updateBadges();
  C.updateView();
}

// ================================================================== Seiten (grosses Fenster)
const PAGES = { karte: renderMenu, rezepte: renderRecipes, pinnwand: renderNotes, lob: renderWall, siri: renderSiri };
export function openPage(kind) {
  if (C.$(`.pg[data-page="${kind}"]`)) return;
  const m = C.openModal(`<div class="pg pg-${kind}" data-page="${kind}"></div>`, { cls: `page-modal pm-${kind}` });
  PAGES[kind](C.$(".pg", m));
  C.V4.fillSigned();
  if (kind === "pinnwand") markNotesSeen();
  return m;
}

/** Schnellzugriff: Auftraggeber ueber der Schnellbestellung, Lieferant ueber den Auftraegen */
export function hubHTML() { return C.serverMode() && C.state.session ? `<div class="hub" data-hub="1">${hubInner()}</div>` : ""; }
function hubInner() {
  const s = activeSpecial();
  const n = notesUnread();
  const row = (chips) => `<div class="hub-row">${chips}<button class="chip chip-sm" data-action="page" data-page="rezepte">📖 Rezepte</button><button class="chip chip-sm" data-action="page" data-page="pinnwand">📝 Pinnwand${n ? ` <b class="seg-badge">${n}</b>` : ""}</button><button class="chip chip-sm" data-action="page" data-page="lob">⭐ Lob</button></div>`;
  if (isCourier()) return row(`<button class="chip chip-sm" data-action="page" data-page="karte">☕ Karte</button>`);
  return `<button class="hub-cafe" data-action="page" data-page="karte"><span class="hc-cup">${s ? e(s.emoji) : "☕"}</span><span class="hc-text"><b>${s ? e(s.title) : "Café-Karte"}</b><small>${s ? "✨ Spezial des Tages · zur Karte" : "Heißes, Kaltes, Snacks & Services"}</small></span><i>›</i></button>
    ${row("")}`;
}

// ================================================================== Foto-Auswahl
function photoField(id, path, label) {
  return `<div class="ph-field" id="${id}" data-path="${e(path || "")}"><span class="ph-thumb">${path ? `<img data-sign="${e(path)}" alt="">` : "📷"}</span>
    <label class="btn btn-ghost btn-sm">${label}<input type="file" accept="image/*" hidden></label><button type="button" class="link-btn ph-del" ${path ? "" : "hidden"}>Entfernen</button></div>`;
}
export function bindPhoto(root, id, kind, max = 1000) {
  const box = C.$("#" + id, root), thumb = C.$(".ph-thumb", box), del = C.$(".ph-del", box);
  C.$("input", box).onchange = async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    box.classList.add("busy");
    try {
      const blob = await C.V4.compressImage(file, max);
      const up = await C.backend.photo({ action: "media-upload", kind });
      await C.backend.uploadPhoto(up.path, up.signedToken, blob);
      box.dataset.path = up.path;
      thumb.innerHTML = `<img src="${URL.createObjectURL(blob)}" alt="">`;
      del.hidden = false;
      box.dispatchEvent(new CustomEvent("photo"));
    } catch (err) { C.toast("Foto nicht hochgeladen", err.message, { tone: "red", icon: "📷" }); }
    box.classList.remove("busy");
  };
  del.onclick = () => { box.dataset.path = ""; thumb.textContent = "📷"; del.hidden = true; box.dispatchEvent(new CustomEvent("photo")); };
  return () => box.dataset.path || null;
}
export { photoField };

/** Knopf mit Ladezustand + Fehlermeldung */
async function busy(btn, fn, fail = "Hat nicht geklappt") {
  btn.disabled = true; btn.classList.add("loading");
  try { return await fn(); }
  catch (err) { C.toast(fail, err.message, { tone: "red", icon: "⚠️", timeout: 7000 }); }
  finally { btn.disabled = false; btn.classList.remove("loading"); }
}

// ================================================================== 2. Café-Karte
const SECTIONS = [["heiss", "Heißgetränke", "♨️"], ["kalt", "Kaltgetränke", "🧊"], ["snack", "Snacks", "🍪"], ["service", "Services", "🛎️"]];
const isOff = (m) => m.hidden || m.off_day === todayISO();
const activeSpecial = () => {
  const s = D.special;
  if (!s || s.day !== todayISO()) return null;
  const item = D.menu.get(s.item_id);
  return item && !isOff(item) ? s : null;
};
const optionText = (m) => CAT[m.category]?.fields.filter((f) => !f.key.startsWith("__") && !["text", "textarea", "number"].includes(f.type) && !(f.key in (m.details || {}))).map((f) => f.label.replace("?", "")).slice(0, 3).join(" · ");

function tileOf(m, special = null) {
  const title = special?.title || m.title;
  const fixed = Object.keys(m.details || {});
  const details = { ...defaults(CAT[m.category]), ...m.details, __item: m.id, __title: title };
  if (fixed.length) details.__fixed = fixed; // diese Optionen gehoeren fest zum Eintrag
  if (m.category === "sonstiges") details.titel = title;
  return {
    key: "menu:" + m.id, category: m.category, title, icon: special?.emoji || m.emoji, details, summary: summarize(m.category, details),
    time_limit_sec: 600, timer_kind: m.category === "lernen" ? "kein" : "minuten", group_id: GROUP_OF[m.category] || "sonstiges", checklist: [], photo_required: false,
  };
}

function renderMenu(el) {
  const s = activeSpecial();
  const si = s && D.menu.get(s.item_id);
  const courier = isCourier();
  const row = (m) => {
    const off = isOff(m);
    return `<li class="mn-item ${off ? "off" : ""}">
      <button class="mn-main" data-action="${courier ? "menu-edit" : "menu-order"}" data-id="${m.id}" ${off && !courier ? "disabled" : ""}>
        <span class="mn-pic">${m.photo_path ? `<img data-sign="${e(m.photo_path)}" alt="">` : e(m.emoji)}</span>
        <span class="mn-text"><span class="mn-name"><b>${e(m.title)}</b><i></i><em>${off ? (m.hidden ? "ausgeblendet" : "heute aus") : courier ? "✎" : "bestellen"}</em></span>
          <small>${e(m.description)}</small>${optionText(m) ? `<small class="mn-opts">${e(optionText(m))}</small>` : ""}</span>
      </button>
      <span class="mn-tools"><button class="mn-tool" data-action="recipe-item" data-id="${m.id}" aria-label="Rezept für ${e(m.title)}">📖</button>${courier ? `<button class="mn-tool" data-action="menu-off" data-id="${m.id}" aria-label="${off ? "Wieder anbieten" : "Heute nicht verfügbar"}">${off ? "▶" : "⏸"}</button>` : ""}</span></li>`;
  };
  el.innerHTML = `<div class="menu-card">
    <header class="mn-head"><img src="icons/logo.svg" alt=""><p>Lucky Industries</p><h2>Café-Karte</h2><span>täglich frisch · direkt an deinen Platz</span></header>
    ${s ? `<button class="mn-special" data-action="${courier ? "menu-special" : "menu-order"}" data-id="${si.id}" data-special="1"><span class="ms-tag">Spezial des Tages</span><span class="ms-emoji">${e(s.emoji)}</span><b>${e(s.title)}</b>${s.note ? `<small>${e(s.note)}</small>` : ""}<em>${courier ? "Ändern ✎" : "Jetzt bestellen"}</em></button>`
      : courier ? `<button class="mn-special empty" data-action="menu-special"><span class="ms-tag">Spezial des Tages</span><b>Was gibt's heute Besonderes?</b><em>Festlegen</em></button>` : ""}
    ${SECTIONS.map(([id, label, ico]) => {
      const list = [...D.menu.values()].filter((m) => m.section === id && (courier || !m.hidden)).sort((a, b) => a.sort - b.sort || a.id - b.id);
      return list.length ? `<section><h3><span>${ico}</span>${label}</h3><ul>${list.map(row).join("")}</ul></section>` : "";
    }).join("")}
    ${courier ? `<button class="mn-add" data-action="menu-edit">＋ Neuer Eintrag</button>` : ""}
    <footer>Geliefert mit Glück 🍀</footer></div>`;
  C.V4.fillSigned();
}

const presetHTML = (cat, d) => CAT[cat].fields.filter((f) => ["choice", "slider", "toggle"].includes(f.type) && !f.key.startsWith("__")).map((f) => {
  const opts = f.type === "slider" ? f.labels.map((l, i) => [i + 1, `${i + 1} · ${l}`]) : f.type === "toggle" ? [["true", "Ja"], ["false", "Nein"]] : f.options.map((o) => [o, o]);
  return `<label class="field"><span class="f-label">${f.label}</span><select class="input" data-preset="${f.key}" data-type="${f.type}"><option value="">frei wählbar</option>${opts.map(([v, l]) => `<option value="${e(v)}" ${f.key in d && String(d[f.key]) === String(v) ? "selected" : ""}>${e(l)}</option>`).join("")}</select></label>`;
}).join("") || `<p class="muted tiny">Für diese Auftragsart gibt es keine festen Optionen.</p>`;

function editItem(id) {
  const m = D.menu.get(Number(id)) || { section: "heiss", category: "kaffee", title: "", emoji: "☕", description: "", details: {} };
  const w = C.openModal(`<div class="form-modal"><p class="eyebrow">Café-Karte</p><h2>${m.id ? "Eintrag bearbeiten" : "Neuer Eintrag"}</h2>
    <div class="fm-row"><label class="field fm-emoji"><span class="f-label">Emoji</span><input class="input" id="mi-emoji" maxlength="12" value="${e(m.emoji)}"></label>
      <label class="field"><span class="f-label">Name</span><input class="input" id="mi-title" maxlength="50" value="${e(m.title)}" placeholder="z. B. Kaffee Karamell"></label></div>
    <label class="field"><span class="f-label">Beschreibung</span><input class="input" id="mi-desc" maxlength="160" value="${e(m.description)}" placeholder="Ein Satz, der Appetit macht"></label>
    <div class="fm-row"><label class="field"><span class="f-label">Bereich</span><select class="input" id="mi-section">${SECTIONS.map(([v, l]) => `<option value="${v}" ${v === m.section ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="field"><span class="f-label">Auftragsart</span><select class="input" id="mi-cat">${CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === m.category ? "selected" : ""}>${c.emoji} ${c.title}</option>`).join("")}</select></label></div>
    <details class="fm-more" ${Object.keys(m.details).length ? "open" : ""}><summary>Feste Optionen</summary><div class="fm-presets" id="mi-presets">${presetHTML(m.category, m.details)}</div></details>
    <label class="field"><span class="f-label">Verfügbarkeit</span><select class="input" id="mi-state"><option value="da">Verfügbar</option><option value="heute" ${m.off_day === todayISO() ? "selected" : ""}>Heute nicht verfügbar</option><option value="weg" ${m.hidden ? "selected" : ""}>Ausgeblendet</option></select></label>
    ${photoField("mi-photo", m.photo_path, "Foto wählen")}
    <div class="modal-actions">${m.id ? `<button class="btn btn-ghost danger-text" id="mi-del">Löschen</button>` : ""}<button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="mi-save">Speichern</button></div></div>`);
  const photo = bindPhoto(w, "mi-photo", "menu");
  C.V4.fillSigned();
  C.$("#mi-cat", w).onchange = (ev) => { C.$("#mi-presets", w).innerHTML = presetHTML(ev.target.value, {}); };
  C.$("#mi-save", w).onclick = (ev) => busy(ev.currentTarget, async () => {
    const details = {};
    for (const s of C.$$("[data-preset]", w)) if (s.value) details[s.dataset.preset] = s.dataset.type === "slider" ? Number(s.value) : s.dataset.type === "toggle" ? s.value === "true" : s.value;
    const st = C.$("#mi-state", w).value;
    await saveItem({ id: m.id, section: C.$("#mi-section", w).value, category: C.$("#mi-cat", w).value, title: C.$("#mi-title", w).value, emoji: C.$("#mi-emoji", w).value, description: C.$("#mi-desc", w).value, details, photo_path: photo(), hidden: st === "weg" }, st === "heute");
    C.closeModal(w);
    C.toast("Karte aktualisiert", C.$("#mi-title", w).value, { icon: "☕", tone: "green" });
  }, "Nicht gespeichert");
  if (m.id) C.$("#mi-del", w).onclick = async () => {
    if (!(await C.confirmDialog(`„${e(m.title)}“ löschen?`, "Auch die Rezepte zu diesem Eintrag werden gelöscht. Zum Pausieren reicht „Ausgeblendet“.", "Löschen", true))) return;
    try { await C.backend.rpc("menu_delete", { p_token: tok(), p_id: m.id }); C.closeModal(w); await Promise.all([reload("menu_items"), reload("recipes")]); }
    catch (err) { C.toast("Nicht gelöscht", err.message, { tone: "red" }); }
  };
}
async function saveItem(m, offToday) {
  await C.backend.rpc("menu_save", { p_token: tok(), p_id: m.id || null, p_section: m.section, p_category: m.category, p_title: m.title, p_emoji: m.emoji, p_description: m.description, p_details: m.details, p_photo: m.photo_path || null, p_hidden: !!m.hidden, p_off_today: !!offToday });
  await reload("menu_items");
}
function editSpecial() {
  const s = D.special?.day === todayISO() ? D.special : null;
  const items = [...D.menu.values()].filter((m) => !m.hidden);
  if (!items.length) return C.toast("Die Karte ist leer", "Lege zuerst einen Eintrag an.", { icon: "☕" });
  const w = C.openModal(`<div class="form-modal"><p class="eyebrow">Gilt nur heute</p><h2>✨ Spezial des Tages</h2>
    <label class="field"><span class="f-label">Auf Basis von</span><select class="input" id="sp-item">${items.map((m) => `<option value="${m.id}" ${m.id === s?.item_id ? "selected" : ""}>${e(m.emoji)} ${e(m.title)}</option>`).join("")}</select></label>
    <div class="fm-row"><label class="field fm-emoji"><span class="f-label">Emoji</span><input class="input" id="sp-emoji" maxlength="12" value="${e(s?.emoji || "🤎")}"></label>
      <label class="field"><span class="f-label">Name</span><input class="input" id="sp-title" maxlength="60" value="${e(s?.title || "")}" placeholder="Kaffee Spezial mit Milchschaum-Herz"></label></div>
    <label class="field"><span class="f-label">Text (optional)</span><input class="input" id="sp-note" maxlength="160" value="${e(s?.note || "")}" placeholder="Nur heute, nur für euch"></label>
    <div class="modal-actions">${s ? `<button class="btn btn-ghost danger-text" id="sp-del">Entfernen</button>` : ""}<button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="sp-save">Auf die Karte</button></div></div>`);
  const save = (btn, item) => busy(btn, async () => {
    await C.backend.rpc("menu_special_set", { p_token: tok(), p_item: item, p_title: C.$("#sp-title", w).value, p_emoji: C.$("#sp-emoji", w).value, p_note: C.$("#sp-note", w).value });
    await reload("menu_specials");
    C.closeModal(w);
  }, "Nicht gespeichert");
  C.$("#sp-save", w).onclick = (ev) => save(ev.currentTarget, Number(C.$("#sp-item", w).value));
  if (s) C.$("#sp-del", w).onclick = (ev) => save(ev.currentTarget, null);
}

// ================================================================== 3. Rezeptbuch
const personName = (id) => (id ? C.state.profiles.find((p) => p.id === id)?.name || "?" : "Alle");
const genitive = (n) => (/[sßxz]$/i.test(n) ? n + "’" : n + "s");
const recipeTitle = (r) => { const t = D.menu.get(r.item_id)?.title || "Rezept"; return r.profile_id ? `${genitive(personName(r.profile_id))} ${t}` : t; };
const canEdit = (r) => isCourier() || r.profile_id === me()?.id;

/** Passendes Rezept fuer diesen Auftrag: gleicher Karten-Eintrag und Person, sonst der Eintrag, dessen feste Optionen genau passen */
export function recipeFor(o) {
  const pid = C.state.profiles.find((p) => same(p.name, o.orderer))?.id;
  const all = [...D.recipes.values()].filter((r) => D.menu.has(r.item_id));
  const pick = (itemId) => all.find((r) => r.item_id === itemId && pid && r.profile_id === pid) || all.find((r) => r.item_id === itemId && !r.profile_id);
  const exact = o.details?.__item && pick(Number(o.details.__item));
  if (exact) return exact;
  const items = [...D.menu.values()]
    .filter((m) => m.category === o.category && (o.category !== "sonstiges" || same(m.title, o.title)) && Object.entries(m.details || {}).every(([k, v]) => String(o.details?.[k]) === String(v)))
    .sort((a, b) => Object.keys(b.details).length - Object.keys(a.details).length);
  for (const personal of [true, false]) for (const m of items) { const r = pick(m.id); if (r && !!r.profile_id === personal) return r; }
  return null;
}
export function orderExtraHTML(o, readonly) {
  if (readonly || !isCourier() || !OPEN.includes(o.status)) return "";
  const r = recipeFor(o);
  return r ? `<button class="btn btn-ghost btn-sm oc-recipe" data-action="recipe-open" data-id="${r.id}" data-order="${o.id}">📖 Rezept: ${e(recipeTitle(r))}</button>` : "";
}

let recipePerson = "alle";
function renderRecipes(el) {
  const list = [...D.recipes.values()].filter((r) => D.menu.has(r.item_id) && (recipePerson === "alle" || r.profile_id === recipePerson))
    .sort((a, b) => recipeTitle(a).localeCompare(recipeTitle(b), "de"));
  const people = [...new Set([...D.recipes.values()].map((r) => r.profile_id).filter(Boolean))];
  el.innerHTML = `<p class="eyebrow">So schmeckt's jedem</p><h2>📖 Rezeptbuch</h2>
    ${people.length > 1 ? `<div class="seg-chips">${[["alle", "Alle"], ...people.map((p) => [p, personName(p)])].map(([v, l]) => `<button class="chip chip-sm ${v === recipePerson ? "on" : ""}" data-action="recipe-person" data-value="${v}">${e(l)}</button>`).join("")}</div>` : ""}
    ${list.length ? `<div class="rz-grid">${list.map((r) => `<button class="rz-card" data-action="recipe-open" data-id="${r.id}"><span class="rz-pic">${r.photo_path ? `<img data-sign="${e(r.photo_path)}" alt="">` : e(D.menu.get(r.item_id).emoji)}</span><b>${e(recipeTitle(r))}</b><small>${r.steps.length} ${r.steps.length === 1 ? "Schritt" : "Schritte"}</small></button>`).join("")}</div>`
      : `<div class="empty"><div class="empty-art">📖</div><h2>Noch keine Rezepte</h2><p>${isCourier() ? "Schreib auf, wie jeder seinen Kaffee mag." : "Verrate dem Lieferanten, wie du es am liebsten magst."}</p></div>`}
    <div class="modal-actions"><button class="btn btn-gold" data-action="recipe-new">＋ Rezept</button></div>`;
  C.V4.fillSigned();
}

const ticks = new Map(); // Auftrag/Rezept -> abgehakte Schritte (nur auf diesem Geraet)
function showRecipe(r, orderId) {
  const key = `${orderId || "x"}:${r.id}`;
  const done = ticks.get(key) || new Set();
  ticks.set(key, done);
  const w = C.openModal(`<div class="recipe-view"><p class="eyebrow">${orderId ? `Für ${C.orderNo(Number(orderId))}` : "Rezept"}</p><h2>${e(D.menu.get(r.item_id)?.emoji || "📖")} ${e(recipeTitle(r))}</h2>
    ${r.photo_path ? `<img class="rv-photo" data-sign="${e(r.photo_path)}" alt="Foto zum Rezept">` : ""}
    <ol class="rv-steps">${r.steps.map((s, i) => `<li><button data-i="${i}" class="${done.has(i) ? "done" : ""}" aria-pressed="${done.has(i)}"><i>${i + 1}</i><span>${e(s)}</span></button></li>`).join("")}</ol>
    <p class="muted tiny">Zuletzt geändert von ${e(r.updated_by || "?")} ${C.rel(r.updated_at)}</p>
    <div class="modal-actions">${canEdit(r) ? `<button class="btn btn-ghost" id="rv-edit">Bearbeiten</button>` : ""}<button class="btn btn-gold" data-action="close-modal">Fertig</button></div></div>`);
  C.V4.fillSigned();
  for (const b of C.$$(".rv-steps button", w)) b.onclick = () => {
    const i = Number(b.dataset.i);
    if (done.has(i)) done.delete(i); else done.add(i);
    b.classList.toggle("done", done.has(i));
    b.setAttribute("aria-pressed", done.has(i));
    vibrate(10);
    if (done.size === r.steps.length) sparkle(b, 18);
  };
  const ed = C.$("#rv-edit", w);
  if (ed) ed.onclick = () => { C.closeModal(w); editRecipe(r.item_id, r.profile_id); };
}

function editRecipe(itemId, profileId) {
  const items = [...D.menu.values()].sort((a, b) => a.title.localeCompare(b.title, "de"));
  if (!items.length) return C.toast("Die Karte ist leer", "Rezepte gehören zu einem Eintrag der Café-Karte.", { icon: "☕" });
  const people = isCourier() ? [["", "Alle"], ...C.state.profiles.filter((p) => p.role === "auftraggeber").map((p) => [p.id, p.name])] : [[me().id, me().name]];
  const w = C.openModal(`<div class="form-modal"><p class="eyebrow">Rezeptbuch</p><h2>📖 Rezept schreiben</h2>
    <div class="fm-row"><label class="field"><span class="f-label">Für</span><select class="input" id="rc-item">${items.map((m) => `<option value="${m.id}" ${m.id === itemId ? "selected" : ""}>${e(m.emoji)} ${e(m.title)}</option>`).join("")}</select></label>
      <label class="field"><span class="f-label">Person</span><select class="input" id="rc-who" ${people.length < 2 ? "disabled" : ""}>${people.map(([v, l]) => `<option value="${v}" ${(profileId || "") === v ? "selected" : ""}>${e(l)}</option>`).join("")}</select></label></div>
    <label class="field"><span class="f-label">Schritte <small>eine Zeile pro Schritt</small></span><textarea class="input" id="rc-steps" rows="7" placeholder="Tasse vorwärmen&#10;Stärke 4 einstellen&#10;Einen Schuss Hafermilch dazu"></textarea></label>
    <div id="rc-photobox"></div>
    <div class="modal-actions"><button class="btn btn-ghost danger-text" id="rc-del">Löschen</button><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="rc-save">Speichern</button></div></div>`);
  let photo;
  const current = () => [...D.recipes.values()].find((r) => r.item_id === Number(C.$("#rc-item", w).value) && (r.profile_id || "") === C.$("#rc-who", w).value);
  const fill = () => {
    const r = current();
    C.$("#rc-steps", w).value = (r?.steps || []).join("\n");
    C.$("#rc-photobox", w).innerHTML = photoField("rc-photo", r?.photo_path, "Foto wählen");
    photo = bindPhoto(w, "rc-photo", "recipe");
    C.$("#rc-del", w).hidden = !r;
    C.V4.fillSigned();
  };
  C.$("#rc-item", w).onchange = C.$("#rc-who", w).onchange = fill;
  fill();
  const save = (btn, steps, path) => busy(btn, async () => {
    await C.backend.rpc("recipe_save", { p_token: tok(), p_item: Number(C.$("#rc-item", w).value), p_profile: C.$("#rc-who", w).value || null, p_steps: steps, p_photo: path });
    await reload("recipes");
    C.closeModal(w);
    C.toast(steps.length || path ? "Rezept gespeichert" : "Rezept gelöscht", "", { icon: "📖", tone: "green", timeout: 2500 });
  }, "Nicht gespeichert");
  C.$("#rc-save", w).onclick = (ev) => {
    const steps = C.$("#rc-steps", w).value.split("\n").map((s) => s.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean);
    if (!steps.length) return C.toast("Noch leer", "Schreib mindestens einen Schritt auf.", { tone: "red", icon: "✍️" });
    save(ev.currentTarget, steps, photo());
  };
  C.$("#rc-del", w).onclick = async (ev) => { const b = ev.currentTarget; if (await C.confirmDialog("Rezept löschen?", "Das lässt sich nicht rückgängig machen.", "Löschen", true)) save(b, [], null); };
}

// ================================================================== 8. Familien-Pinnwand
const COLORS = ["gelb", "rosa", "blau", "gruen", "lila", "orange"];
let noteColor = "gelb";
const seenKey = () => "lucky.noteSeen." + me()?.id;
const liveNotes = () => [...D.notes.values()].filter((n) => !n.expires_at || new Date(n.expires_at) > new Date());
export function notesUnread() {
  if (!me()) return 0;
  const seen = Number(localStorage.getItem(seenKey()) || 0);
  return liveNotes().filter((n) => n.id > seen && n.profile_id !== me().id).length;
}
function markNotesSeen() {
  const max = Math.max(0, ...[...D.notes.keys()]);
  if (max > Number(localStorage.getItem(seenKey()) || 0)) localStorage.setItem(seenKey(), max);
  for (const el of C.$$("[data-hub]")) el.innerHTML = hubInner();
  C.updateBadges();
  if (C.state.tab === "chat") C.updateView();
}
/** Zeile ganz oben in der Chat-Liste */
export function chatRowHTML() {
  const last = liveNotes().sort((a, b) => b.id - a.id)[0], n = notesUnread();
  return `<li class="ct-row" data-action="page" data-page="pinnwand"><span class="ct-ic">📝</span><div><b>Familien-Pinnwand</b><small>${last ? `${e(last.author)}: ${e(last.body)}` : "Kurze Notizen an alle"}</small></div>${n ? `<b class="seg-badge">${n}</b>` : ""}</li>`;
}
function renderNotes(el) {
  if (!C.$(".nt-board", el)) {
    el.innerHTML = `<p class="eyebrow">Für alle sichtbar</p><h2>📝 Familien-Pinnwand</h2>
      <div class="nt-new"><textarea class="input" id="nt-body" rows="2" maxlength="280" placeholder="Heute Abend Pizza! 🍕" aria-label="Neue Notiz"></textarea>
        <div class="nt-opts"><span class="nt-colors">${COLORS.map((c) => `<button class="nt-dot n-${c} ${c === noteColor ? "on" : ""}" data-action="note-color" data-value="${c}" aria-label="Farbe ${c}"></button>`).join("")}</span>
          <label class="nt-exp">Weg nach <input type="date" class="input input-sm" id="nt-exp" min="${todayISO()}"></label><button class="btn btn-gold btn-sm" data-action="note-add">Anpinnen</button></div></div>
      <div class="nt-board"></div>`;
  }
  const list = liveNotes().sort((a, b) => b.pinned - a.pinned || b.id - a.id);
  C.$(".nt-board", el).innerHTML = list.length ? list.map((n) => `<article class="note n-${n.color} ${n.pinned ? "pinned" : ""}" style="--r:${((n.id * 37) % 5) - 2}deg">
      <p>${e(n.body)}</p><small>${e(n.author)} · ${C.rel(n.created_at)}${n.expires_at ? ` · bis ${new Date(new Date(n.expires_at) - 1000).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" })}` : ""}</small>
      <div class="nt-acts">${["👍", "❤️", "😂"].map((x) => { const a = n.reactions?.[x] || []; return `<button class="${a.includes(me()?.name) ? "on" : ""}" data-action="note-react" data-id="${n.id}" data-e="${x}" title="${e(a.join(", "))}" aria-label="Reaktion ${x}">${x}${a.length ? ` ${a.length}` : ""}</button>`; }).join("")}
        <button class="${n.pinned ? "on" : ""}" data-action="note-pin" data-id="${n.id}" aria-label="${n.pinned ? "Lösen" : "Anheften"}">📌</button>${n.profile_id === me()?.id ? `<button data-action="note-del" data-id="${n.id}" aria-label="Notiz löschen">🗑️</button>` : ""}</div></article>`).join("")
    : `<div class="empty"><div class="empty-art">📝</div><h2>Noch nichts angepinnt</h2></div>`;
  if (el.isConnected && document.visibilityState === "visible" && notesUnread()) setTimeout(markNotesSeen, 0);
}
async function noteRpc(name, args) {
  try { const r = await C.backend.rpc(name, { p_token: tok(), ...args }); await LOAD.family_notes(); refresh(); return r; }
  catch (err) { C.toast("Hat nicht geklappt", err.message, { tone: "red", icon: "📝" }); return null; }
}

// ================================================================== 7. Bewertungs-Pinnwand
export const wallOrders = () => C.ordersArr().filter((o) => o.wall && o.rating_comment).sort((a, b) => b.wall_fav - a.wall_fav || new Date(b.rated_at) - new Date(a.rated_at));
function renderWall(el) {
  const list = wallOrders(), courier = isCourier();
  el.innerHTML = `<p class="eyebrow">Die schönsten Bewertungen</p><h2>⭐ Bewertungs-Pinnwand</h2>
    <div class="nt-board">${list.length ? list.map((o) => `<article class="note n-${COLORS[o.id % COLORS.length]} ${o.wall_fav ? "pinned" : ""}" style="--r:${((o.id * 31) % 5) - 2}deg">
      <span class="wl-stars">${"★".repeat(o.rating)}</span><p>„${e(o.rating_comment)}“</p><small>${e(o.orderer)} · ${e(o.title)} · ${C.orderNo(o)}</small>
      <div class="nt-acts">${courier ? `<button class="${o.wall_heart ? "on" : ""}" data-action="wall-set" data-id="${o.id}" data-f="wall_heart" aria-label="Herz">❤️</button><button class="${o.wall_fav ? "on" : ""}" data-action="wall-set" data-id="${o.id}" data-f="wall_fav" aria-label="Anheften">📌</button>` : o.wall_heart ? `<span title="Der Lieferant freut sich">❤️</span>` : ""}${C.isMine(o) && !courier ? `<button data-action="wall-set" data-id="${o.id}" data-f="wall" aria-label="Von der Pinnwand nehmen">🗑️</button>` : ""}</div></article>`).join("")
    : `<div class="empty"><div class="empty-art">⭐</div><h2>Noch leer</h2><p>${courier ? "Deine Auftraggeber können Bewertungen hier anpinnen." : "Hake beim Bewerten „📌 An die Pinnwand“ an."}</p></div>`}</div>`;
}

// ================================================================== 1. Siri & Kurzbefehle
const ENDPOINT = () => `${window.LUCKY_CONFIG.supabaseUrl}/functions/v1/shortcut-order`;
export function settingsCardHTML() {
  return `<div class="card set-card"><h3 class="card-title">✨ Lucky-Extras</h3>
    ${isCourier() ? "" : `<div class="set-row"><div><b>🗣️ Siri & Kurzbefehle</b><small>„Hey Siri, Kaffee bei Lucky bestellen“</small></div><button class="btn btn-gold btn-sm" data-action="page" data-page="siri">Einrichten</button></div>`}
    <div class="set-row"><div><b>☕ Café-Karte</b><small>${isCourier() ? "Einträge und Spezial des Tages pflegen" : "Alles, was der Lieferant anbietet"}</small></div><button class="btn btn-ghost btn-sm" data-action="page" data-page="karte">Öffnen</button></div>
    <div class="set-row"><div><b>📖 Rezeptbuch</b><small>Wie mag es wer am liebsten?</small></div><button class="btn btn-ghost btn-sm" data-action="page" data-page="rezepte">Öffnen</button></div>
  </div>`;
}
let keys = null, siriTiles = [];
const choices = () => {
  const seen = new Set();
  return [...C.quickTiles(), ...[...D.menu.values()].filter((m) => !m.hidden).map((m) => tileOf(m))]
    .filter((t) => { const k = t.title + "|" + (t.summary || ""); if (seen.has(k)) return false; seen.add(k); return true; });
};
const templateOf = (t) => ({ category: t.category, title: t.title, icon: t.icon || CAT[t.category]?.emoji, details: t.details || {}, summary: t.summary || "", time_limit_sec: t.timer_kind && t.timer_kind !== "minuten" ? 600 : t.time_limit_sec || 600, group_id: t.group_id || GROUP_OF[t.category] });

async function renderSiri(el) {
  if (isCourier()) { el.innerHTML = `<h2>🗣️ Siri & Kurzbefehle</h2><p class="muted">Bestellen können nur Auftraggeber.</p>`; return; }
  if (C.$(".sr-list", el)) return; // schon offen: Formular nicht ueberschreiben
  siriTiles = choices();
  el.innerHTML = `<p class="eyebrow">iPhone, iPad & Mac</p><h2>🗣️ Siri & Kurzbefehle</h2>
    <p class="muted">Sag „Hey Siri, Kaffee bei Lucky bestellen“ und der Auftrag ist raus.</p>
    <h3 class="sr-h">Neuer Kurzbefehl</h3>
    <div class="sr-new"><label class="field"><span class="f-label">Was soll bestellt werden?</span><select class="input" id="sr-what">${siriTiles.map((t, i) => `<option value="${i}">${e(t.icon || "📦")} ${e(t.title)}${t.summary ? ` – ${e(t.summary)}` : ""}</option>`).join("")}</select></label>
      <label class="field"><span class="f-label">So heißt er bei Siri</span><input class="input" id="sr-name" maxlength="40"></label>
      <button class="btn btn-gold" data-action="siri-create">🔑 Schlüssel erstellen</button></div>
    <h3 class="sr-h">Deine Schlüssel</h3><div class="sr-list"><div class="card skeleton"><i></i><i></i></div></div>
    <details class="fm-more"><summary>So richtest du den Kurzbefehl ein</summary>${guideHTML("lucky_…")}</details>
    <details class="fm-more"><summary>Einfache Variante: Bestell-Link</summary>
      <p class="muted">Der Link öffnet die App und fragt nur noch „Jetzt bestellen?“.</p>
      <div class="sr-link"><select class="input" id="sr-cat" aria-label="Auftragsart">${CATEGORIES.filter((c) => !["sonstiges", "einkaufen"].includes(c.id)).map((c) => `<option value="${c.id}">${c.emoji} ${c.title}</option>`).join("")}</select><button class="btn btn-ghost" data-action="siri-link">Link kopieren</button></div>
      <p class="muted tiny">iPhone: Links öffnen sich in Safari, nicht in der installierten App. Verknüpfe Safari einmal über „Gerät verknüpfen“, dann klappt es auch als Lesezeichen auf dem Home-Bildschirm. Android und PC: Halte das App-Icon gedrückt, dort gibt es „Kaffee bestellen“ direkt.</p></details>`;
  const what = C.$("#sr-what", el), name = C.$("#sr-name", el);
  const suggest = () => { name.value = `${siriTiles[what.value]?.title || "Kaffee"} bei Lucky bestellen`.slice(0, 40); };
  what.onchange = suggest; suggest();
  await loadKeys(el);
}
async function loadKeys(el = C.$('.pg[data-page="siri"]')) {
  if (!el) return;
  const box = C.$(".sr-list", el);
  try { keys = await C.backend.rpc("shortcut_list", { p_token: tok() }); } catch (err) { box.innerHTML = `<p class="warn-box">${e(err.message)}</p>`; return; }
  box.innerHTML = keys.length ? `<ul class="sr-keys">${keys.map((k) => `<li><span>${e(k.template.icon)}</span><div><b>${e(k.name)}</b><small>${e(k.template.title)}${k.template.summary ? ` · ${e(k.template.summary)}` : ""}<br>Schlüssel ${e(k.hint)} · ${k.uses ? `${k.uses}× benutzt, zuletzt ${C.rel(k.last_used_at)}` : "noch nie benutzt"}</small></div>
      <button class="btn btn-ghost btn-sm" data-action="siri-change" data-id="${k.id}">Ändern</button><button class="icon-btn danger" data-action="siri-revoke" data-id="${k.id}" aria-label="Schlüssel ${e(k.name)} widerrufen">${C.UI.x}</button></li>`).join("")}</ul>` : `<p class="muted">Noch keiner.</p>`;
}
const mock = (title, rows) => `<div class="sc-mock" aria-hidden="true"><b>${title}</b>${rows.map(([k, v]) => `<span><i>${k}</i><em>${v}</em></span>`).join("")}</div>`;
function guideHTML(key, name = "Kaffee bei Lucky bestellen") {
  return `<ol class="sr-steps">
    <li><div><b>App „Kurzbefehle“ öffnen</b><p>Sie ist auf jedem iPhone vorinstalliert. Tippe oben rechts auf <b>＋</b>.</p></div></li>
    <li><div><b>Aktion „Inhalte von URL abrufen“ hinzufügen</b><p>Danach suchen, antippen und diese Adresse in das Feld „URL“ einfügen:</p>${copyHTML(ENDPOINT(), "Adresse")}</div></li>
    <li><div><b>Pfeil neben der URL antippen und ausfüllen</b>${mock("Inhalte von URL abrufen", [["Methode", "POST"], ["Anfragetext", "JSON"], ["key", "dein Schlüssel"]])}<p>Methode <b>POST</b>, Anfragetext <b>JSON</b>, dann „Neues Feld hinzufügen“ → <b>Text</b>. Links <b>key</b> eintragen, rechts den Schlüssel:</p>${copyHTML(key, "Schlüssel")}</div></li>
    <li><div><b>Aktion „Text sprechen“ hinzufügen</b><p>Dann liest Siri die Bestätigung vor. Sie übernimmt den „Inhalt der URL“ automatisch.</p></div></li>
    <li><div><b>Namen geben</b><p>Oben auf den Namen tippen → Umbenennen. Genau diesen Satz sagst du zu Siri:</p>${copyHTML(name, "Name")}</div></li>
    <li><div><b>Ausprobieren</b><p>Einmal ▶ antippen und die Verbindung erlauben. Danach: „Hey Siri, ${e(name)}“.</p></div></li></ol>`;
}
const copyHTML = (text, label) => `<span class="sr-copy"><code>${e(text)}</code>${text.endsWith("…") ? "" : `<button class="btn btn-ghost btn-xs" data-action="copy-text" data-text="${e(text)}" aria-label="${label} kopieren">Kopieren</button>`}</span>`;
async function copy(text, label = "Kopiert") {
  try { await navigator.clipboard.writeText(text); C.toast(label, "", { icon: "📋", timeout: 2000 }); }
  catch { C.toast("Bitte von Hand kopieren", text, { icon: "📋", timeout: 12000 }); }
}

/** ?bestellen=kaffee  -> App oeffnet sich mit EINER Bestaetigung */
export function handleOrderLink(value) {
  const clear = () => { const u = new URL(location.href); u.searchParams.delete("bestellen"); history.replaceState(null, "", u); };
  if (!value || !C.state.session) return;
  if (isCourier()) { clear(); return C.toast("Nur für Auftraggeber", "Mit diesem Link bestellen deine Auftraggeber.", { icon: "🛎️" }); }
  const t = C.quickTiles().find((x) => x.category === value || same(x.title, value))
    || [...D.menu.values()].filter((m) => !isOff(m) && same(m.title, value)).map((m) => tileOf(m))[0]
    || (CAT[value] && value !== "sonstiges" ? { category: value, details: defaults(CAT[value]), title: titleFor(value, defaults(CAT[value])), icon: CAT[value].emoji, summary: summarize(value, defaults(CAT[value])) } : null);
  if (!t) { clear(); return C.toast("Unbekannte Bestellung", `„${value}“ steht nicht auf der Karte.`, { tone: "red", icon: "🤔" }); }
  const w = C.openModal(`<div class="quick-confirm"><span>${e(t.icon || "📦")}</span><h2>${e(t.title)} bestellen?</h2><p class="muted">${e(t.summary || "")}</p><button class="btn btn-gold btn-xl btn-shine" id="qc-go">Jetzt bestellen</button><button class="btn btn-ghost" data-action="close-modal">Nein, danke</button></div>`, { cls: "small" });
  w._resolve = clear;
  C.$("#qc-go", w).onclick = () => { C.closeModal(w); C.queueOrder(C.orderFromTile(t)); };
}

// ================================================================== Klicks
export const CLICK = {
  page: (el) => openPage(el.dataset.page),
  "menu-order": (el) => {
    const m = D.menu.get(Number(el.dataset.id));
    if (!m) return;
    play("klick", C.state.sound);
    C.openSheet(tileOf(m, el.dataset.special ? activeSpecial() : null), me().name);
  },
  "menu-edit": (el) => editItem(el.dataset.id),
  "menu-special": () => editSpecial(),
  "menu-off": async (el) => {
    const m = D.menu.get(Number(el.dataset.id)), off = isOff(m);
    try { await saveItem({ ...m, hidden: false }, !off); C.toast(off ? "Wieder verfügbar" : "Heute nicht verfügbar", m.title, { icon: "☕", timeout: 2500 }); }
    catch (err) { C.toast("Nicht gespeichert", err.message, { tone: "red" }); }
  },
  "recipe-open": (el) => { const r = D.recipes.get(Number(el.dataset.id)); if (r) showRecipe(r, el.dataset.order); },
  "recipe-item": (el) => {
    const id = Number(el.dataset.id), all = [...D.recipes.values()].filter((r) => r.item_id === id);
    if (!isCourier()) { const r = all.find((x) => x.profile_id === me().id) || all.find((x) => !x.profile_id); return r ? showRecipe(r) : editRecipe(id, me().id); }
    if (all.length === 1) return showRecipe(all[0]);
    if (!all.length) return editRecipe(id, null);
    C.openModal(`<h2>📖 ${e(D.menu.get(id).title)}</h2><div class="rz-grid">${all.map((r) => `<button class="rz-card" data-action="recipe-open" data-id="${r.id}"><b>${e(recipeTitle(r))}</b><small>${r.steps.length} Schritte</small></button>`).join("")}</div>`, { cls: "small" });
  },
  "recipe-new": () => editRecipe(null, isCourier() ? null : me().id),
  "recipe-person": (el) => { recipePerson = el.dataset.value; renderRecipes(el.closest(".pg")); },
  "note-color": (el) => { noteColor = el.dataset.value; C.$$(".nt-dot").forEach((b) => b.classList.toggle("on", b === el)); },
  "note-add": async (el) => {
    const inp = C.$("#nt-body"), body = inp.value.trim();
    if (!body) return inp.focus();
    el.disabled = true;
    const n = await noteRpc("note_add", { p_body: body, p_color: noteColor, p_expires: C.$("#nt-exp").value || null });
    el.disabled = false;
    if (!n) return;
    inp.value = ""; C.$("#nt-exp").value = "";
    sparkle(el, 12);
    C.backend.notifyRaw({ type: "note", noteId: n.id }); // nur an Geraete, die das eingeschaltet haben
  },
  "note-react": (el) => noteRpc("note_react", { p_id: Number(el.dataset.id), p_emoji: el.dataset.e }),
  "note-pin": (el) => noteRpc("note_pin", { p_id: Number(el.dataset.id), p_on: !D.notes.get(Number(el.dataset.id))?.pinned }),
  "note-del": async (el) => { if (await C.confirmDialog("Notiz löschen?", "Sie verschwindet bei allen.", "Löschen", true)) noteRpc("note_delete", { p_id: Number(el.dataset.id) }); },
  "wall-set": async (el) => {
    const o = C.state.orders.get(Number(el.dataset.id)), f = el.dataset.f;
    try {
      C.applyOrder(await C.backend.updateOrder(o.id, { [f]: !o[f] }), true);
      for (const p of C.$$('.pg[data-page="lob"]')) renderWall(p);
      if (f === "wall") C.toast(o.wall ? "Abgenommen" : "An die Pinnwand gehängt 📌", "", { icon: "⭐", timeout: 2500 });
    } catch (err) { C.toast("Hat nicht geklappt", err.message, { tone: "red" }); }
  },
  "copy-text": (el) => copy(el.dataset.text),
  "siri-link": () => copy(`${location.origin}${location.pathname}?bestellen=${C.$("#sr-cat").value}`, "Link kopiert"),
  "siri-create": (el) => busy(el, async () => {
    const t = siriTiles[C.$("#sr-what").value], name = C.$("#sr-name").value.trim();
    if (!name) return C.toast("Name fehlt", "Wie soll der Kurzbefehl heißen?", { tone: "red", icon: "✍️" });
    const r = await C.backend.rpc("shortcut_create", { p_token: tok(), p_name: name, p_template: templateOf(t) });
    loadKeys();
    C.openModal(`<div class="siri-done"><p class="eyebrow">Wird nur jetzt angezeigt</p><h2>🔑 Dein Schlüssel ist da</h2><p class="warn-box">Wer diesen Schlüssel hat, kann als <b>${e(me().name)}</b> bestellen. Nicht weitergeben. Du kannst ihn jederzeit löschen.</p>${guideHTML(r.key, r.name)}<div class="modal-actions"><button class="btn btn-gold" data-action="close-modal">Fertig eingerichtet</button></div></div>`, { dismissable: false });
  }, "Schlüssel nicht erstellt"),
  "siri-change": (el) => {
    const k = keys.find((x) => x.id === el.dataset.id), list = choices();
    const w = C.openModal(`<div class="form-modal"><h2>${e(k.name)}</h2><p class="muted">Der Schlüssel im iPhone bleibt gleich, nur die Bestellung ändert sich.</p><label class="field"><span class="f-label">Bestellt künftig</span><select class="input" id="sk-what">${list.map((t, i) => `<option value="${i}" ${t.title === k.template.title && (t.summary || "") === k.template.summary ? "selected" : ""}>${e(t.icon || "📦")} ${e(t.title)}${t.summary ? ` – ${e(t.summary)}` : ""}</option>`).join("")}</select></label>
      <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="sk-save">Speichern</button></div></div>`, { cls: "small" });
    C.$("#sk-save", w).onclick = (ev) => busy(ev.currentTarget, async () => {
      await C.backend.rpc("shortcut_update", { p_token: tok(), p_id: k.id, p_name: k.name, p_template: templateOf(list[C.$("#sk-what", w).value]) });
      C.closeModal(w); loadKeys();
    });
  },
  "siri-revoke": async (el) => {
    const k = keys.find((x) => x.id === el.dataset.id);
    if (!(await C.confirmDialog(`„${e(k.name)}“ widerrufen?`, "Der Schlüssel funktioniert sofort nicht mehr. Der Kurzbefehl auf dem iPhone bestellt dann nichts mehr.", "Widerrufen", true))) return;
    try { await C.backend.rpc("shortcut_revoke", { p_token: tok(), p_id: k.id }); loadKeys(); } catch (err) { C.toast("Fehler", err.message, { tone: "red" }); }
  },
};
