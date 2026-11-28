// Lucky Industries – Gutscheine vom Lieferanten fuer die Eltern (Stempelkarten)
import { CATEGORIES, CAT, defaults, summarize, titleFor, GROUP_OF, UI } from "./catalog.js";
import { play, confetti, sparkle } from "./effects.js";

let C;
export function initV5(ctx) { C = ctx; }

export const gNo = (id) => "#G-" + String(id).padStart(4, "0");
const DESIGNS = [
  ["gold", "Gold ✨"], ["gruen", "Klee-Grün 🍀"], ["geburtstag", "Geburtstag 🎂"],
  ["weihnachten", "Weihnachten 🎄"], ["herz", "Herz ❤️"], ["nacht", "Sternennacht 🌙"],
];
const EMOJIS = ["☕", "🍵", "🍪", "🧹", "🍳", "🛁", "💐", "💆", "🎁", "❤️", "🍰", "🧺", "🐕", "🛒", "⭐"];

const parentVoucher = (v) => v.direction === "an_eltern";
const expired = (v) => v.expires_at && new Date(v.expires_at) < new Date();
export const left = (v) => v.uses_total - v.uses_done - v.uses_pending;
function vStatus(v) {
  if (v.status === "aufgebraucht" || v.uses_done >= v.uses_total) return "aufgebraucht";
  if (expired(v)) return "abgelaufen";
  return "aktiv";
}
const LABEL = { aktiv: "Aktiv", aufgebraucht: "Aufgebraucht", abgelaufen: "Abgelaufen" };

export function orderBadge(o) {
  return o.voucher_id ? `<span class="badge v-badge">🎟️ Gutschein ${gNo(o.voucher_id)}</span>` : "";
}

/** Fuer wen sichtbar: Eltern sehen ihre eigenen (+ "alle"), Lieferant sieht seine verschenkten */
function mineReceived() {
  const me = C.myProfile()?.id;
  return [...C.state.vouchers.values()].filter((v) => parentVoucher(v) && (!v.to_profile_id || v.to_profile_id === me));
}
function mineGiven() {
  const me = C.myProfile()?.id;
  return [...C.state.vouchers.values()].filter((v) => parentVoucher(v) && v.from_profile_id === me);
}
const sortV = (list) => {
  const o = { aktiv: 0, abgelaufen: 1, aufgebraucht: 2 };
  return list.sort((a, b) => o[vStatus(a)] - o[vStatus(b)] || new Date(b.created_at) - new Date(a.created_at));
};

// ------------------------------------------------------------------ Stempelkarte
function stampsHTML(v, animateIndex = -1) {
  if (v.uses_total <= 1) return "";
  return `<div class="stamps" aria-label="${v.uses_done} von ${v.uses_total} eingelöst">${[...Array(v.uses_total)].map((_, i) => {
    const cls = i < v.uses_done ? "done" : i < v.uses_done + v.uses_pending ? "pending" : "";
    return `<span class="stamp ${cls} ${i === animateIndex ? "stamp-in" : ""}">${i < v.uses_done ? `<i>✓</i>` : i < v.uses_done + v.uses_pending ? "⏳" : C.esc(v.emoji)}</span>`;
  }).join("")}</div>`;
}

export function cardHTML(v, { actions = true, animateIndex = -1 } = {}) {
  const st = vStatus(v);
  const isL = C.state.role === "lieferant";
  const l = left(v);
  let btns = "";
  if (actions && !isL && st === "aktiv" && l > 0) btns = `<button class="btn btn-gold btn-sm" data-action="pv-redeem" data-id="${v.id}">Einlösen</button>`;
  if (actions && !isL && st === "aktiv" && l <= 0 && v.uses_pending) btns = `<small class="v-wait">⏳ wird gerade geliefert</small>`;
  return `<article class="pvoucher d-${v.design} vs-${st}" data-vid="${v.id}">
    <div class="pv-top">
      <div class="pv-brand"><img src="icons/logo.svg" alt=""><span>LUCKY INDUSTRIES<br><em>GUTSCHEIN ${gNo(v.id)}</em></span></div>
      <span class="v-stamp">${LABEL[st]}</span>
    </div>
    <div class="pv-main">
      <span class="pv-emoji">${C.esc(v.emoji)}</span>
      <div><h3>${v.uses_total > 1 ? `${v.uses_total}× ` : ""}${C.esc(v.title)}</h3>
        ${v.special ? `<p class="pv-special">✨ ${C.esc(v.special)}</p>` : ""}
        ${v.note ? `<p class="v-note">„${C.esc(v.note)}“</p>` : ""}</div>
    </div>
    ${stampsHTML(v, animateIndex)}
    <div class="pv-foot">
      <span>${v.uses_total > 1 ? `Noch <b>${Math.max(0, l)}</b> von ${v.uses_total} übrig` : st === "aktiv" && l > 0 ? "Einmal einlösbar" : st === "aktiv" ? "wird eingelöst" : ""}</span>
      <span>für ${C.esc(v.owner_name)} · von ${C.esc(v.given_by || "")}</span>
      <span>Code <b class="mono">${C.esc(v.code)}</b>${v.expires_at ? ` · bis ${new Date(new Date(v.expires_at) - 1).toLocaleDateString("de-DE")}` : ""}</span>
    </div>
    ${btns ? `<div class="v-actions">${btns}</div>` : ""}
  </article>`;
}

/** Bereich oben im Gutschein-Reiter */
export function sectionHTML() {
  if (!C.serverMode()) return "";
  const isL = C.state.role === "lieferant";
  if (isL) {
    const given = sortV(mineGiven());
    return `<div class="pv-section">
      <div class="pv-head"><h3>🎁 Verschenkte Gutscheine</h3><button class="btn btn-gold btn-sm" data-action="pv-create">＋ Gutschein erstellen</button></div>
      ${given.length ? `<div class="pv-list">${given.map((v) => cardHTML(v, { actions: false })).join("")}</div>`
        : `<p class="muted pv-empty">Mach den Eltern eine Freude – z. B. „10× Kaffee Spezial“ zum Geburtstag oder Muttertag. 💐</p>`}
    </div>
    <h3 class="pv-sub">🎟️ Meine Gutscheine (von den Eltern)</h3>`;
  }
  const mine = sortV(mineReceived());
  return `<div class="pv-section">
    <div class="pv-head"><h3>🎁 Meine Gutscheine</h3></div>
    ${mine.length ? `<div class="pv-list">${mine.map((v) => cardHTML(v)).join("")}</div>`
      : `<p class="muted pv-empty">Noch keine Gutscheine vom Lieferanten. Vielleicht zum nächsten Geburtstag? 😉</p>`}
  </div>
  <h3 class="pv-sub">🎟️ Gutscheine für den Lieferanten</h3>`;
}

// ------------------------------------------------------------------ Erstellen (Lieferant)
function createModal() {
  const parents = C.state.profiles.filter((p) => p.role === "auftraggeber");
  const st = { to: parents[0]?.id || null, cat: "kaffee", custom: false, uses: 1, design: "gold", emoji: "☕" };
  const m = C.openModal(`<div class="pv-create">
    <p class="eyebrow">Für die Eltern</p><h2>Gutschein erstellen</h2>
    <div class="field"><span class="f-label">Für wen?</span><div class="seg-chips" id="pc-to">${parents.map((p, i) => `<button type="button" class="chip ${i === 0 ? "on" : ""}" data-to="${p.id}">${C.esc(p.name)}</button>`).join("")}<button type="button" class="chip ${parents.length ? "" : "on"}" data-to="">Alle Auftraggeber</button></div></div>
    <div class="field"><span class="f-label">Was?</span><div class="pc-cats" id="pc-cats">${CATEGORIES.filter((c) => c.id !== "sonstiges").map((c) => `<button type="button" class="chip ${c.id === "kaffee" ? "on" : ""}" data-cat="${c.id}">${c.emoji} ${c.title}</button>`).join("")}<button type="button" class="chip" data-cat="custom">✍️ Eigener Text</button></div></div>
    <label class="field"><span class="f-label">Titel</span><input class="input" id="pc-title" maxlength="60" value="Kaffee Spezial"></label>
    <div class="field"><span class="f-label">Anzahl</span><div class="seg-chips" id="pc-uses">${[1, 3, 5, 10].map((n) => `<button type="button" class="chip ${n === 1 ? "on" : ""}" data-uses="${n}">${n === 1 ? "Einmalig" : n + "×"}</button>`).join("")}<input class="input input-sm pc-num" id="pc-uses-num" type="number" min="1" max="50" placeholder="eigene" inputmode="numeric"></div></div>
    <label class="field"><span class="f-label">✨ Spezial-Extras (optional)</span><input class="input" id="pc-special" maxlength="120" placeholder="z. B. mit Milchschaum-Herz und Keks 🍪"></label>
    <div class="field"><span class="f-label">Emoji</span><div class="emoji-pick" id="pc-emoji">${EMOJIS.map((e) => `<button type="button" class="ep ${e === "☕" ? "on" : ""}" data-e="${e}">${e}</button>`).join("")}</div></div>
    <label class="field"><span class="f-label">Persönliche Nachricht (optional)</span><input class="input" id="pc-note" maxlength="200" placeholder="Alles Gute zum Geburtstag, Mama! ❤️"></label>
    <label class="field toggle-row"><span class="f-label">Gültig bis (optional)</span><input class="input input-sm" id="pc-exp" type="date"></label>
    <div class="field"><span class="f-label">Design</span><div class="seg-chips" id="pc-design">${DESIGNS.map(([id, l]) => `<button type="button" class="chip d-chip d-${id} ${id === "gold" ? "on" : ""}" data-design="${id}">${l}</button>`).join("")}</div></div>
    <p class="f-label">Vorschau</p><div id="pc-preview"></div>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="pc-go">🎁 Verschenken</button></div>
  </div>`, { cls: "pv-create-wrap" });
  const $ = (s) => C.$(s, m);
  const preview = () => {
    const title = $("#pc-title").value.trim() || "Gutschein";
    $("#pc-preview").innerHTML = cardHTML({
      id: 0, code: "LI-XXXX-XXXX", design: st.design, emoji: st.emoji, title, special: $("#pc-special").value.trim(), note: $("#pc-note").value.trim(),
      uses_total: st.uses, uses_done: 0, uses_pending: 0, status: "aktiv", owner_name: st.to ? parents.find((p) => p.id === st.to)?.name : "Alle Auftraggeber",
      given_by: C.myProfile()?.name, expires_at: $("#pc-exp").value ? new Date($("#pc-exp").value + "T23:59:59").toISOString() : null, created_at: new Date().toISOString(), direction: "an_eltern",
    }, { actions: false });
  };
  const pick = (sel, attr, fn) => C.$$(`${sel} [data-${attr}]`, m).forEach((b) => (b.onclick = () => { C.$$(`${sel} [data-${attr}]`, m).forEach((x) => x.classList.toggle("on", x === b)); fn(b.dataset[attr]); preview(); }));
  pick("#pc-to", "to", (v) => (st.to = v || null));
  pick("#pc-cats", "cat", (v) => {
    st.custom = v === "custom";
    if (!st.custom) {
      st.cat = v;
      st.emoji = CAT[v].emoji;
      $("#pc-title").value = { kaffee: "Kaffee Spezial", tee: "Tee-Zeremonie", snack: "Snack-Lieferung", aufraeumen: "Zimmer aufräumen", muell: "Müll rausbringen", einkaufen: "Einkaufen gehen", lernen: "Nachhilfe-Stunde", hund: "Gassi gehen", wasser: "Wasser-Service" }[v] || CAT[v].title;
      C.$$("#pc-emoji .ep", m).forEach((x) => x.classList.toggle("on", x.dataset.e === st.emoji));
    } else { $("#pc-title").value = ""; $("#pc-title").focus(); }
  });
  pick("#pc-uses", "uses", (v) => { st.uses = Number(v); $("#pc-uses-num").value = ""; });
  pick("#pc-emoji", "e", (v) => (st.emoji = v));
  pick("#pc-design", "design", (v) => (st.design = v));
  $("#pc-uses-num").oninput = (e) => { const n = Math.max(1, Math.min(50, Number(e.target.value) || 1)); st.uses = n; C.$$("#pc-uses [data-uses]", m).forEach((x) => x.classList.toggle("on", Number(x.dataset.uses) === n)); preview(); };
  for (const id of ["#pc-title", "#pc-special", "#pc-note", "#pc-exp"]) $(id).oninput = preview;
  preview();
  $("#pc-go").onclick = async (e) => {
    const title = $("#pc-title").value.trim();
    if (!title) return C.toast("Titel fehlt", "Was schenkst du?", { tone: "red", icon: "✍️" });
    const tpl = st.custom ? null : (() => {
      const d = defaults(CAT[st.cat]);
      return { category: st.cat, icon: CAT[st.cat].emoji, details: d, summary: summarize(st.cat, d), group_id: GROUP_OF[st.cat], time_limit_sec: 900 };
    })();
    e.currentTarget.disabled = true;
    try {
      const v = await C.backend.rpc("courier_voucher_create", {
        p_token: C.state.session.token, p_to: st.to, p_template: tpl, p_title: title, p_emoji: st.emoji,
        p_special: $("#pc-special").value, p_uses: st.uses, p_expires: $("#pc-exp").value || null, p_note: $("#pc-note").value, p_design: st.design,
      });
      C.state.vouchers.set(v.id, v);
      C.backend.notifyRaw({ type: "voucher", voucherId: v.id, event: "gift_parent" });
      C.closeModal(m);
      confetti({ count: 120 });
      play("geliefert", C.state.sound);
      C.toast("Gutschein verschenkt 🎁", `${v.uses_total > 1 ? v.uses_total + "× " : ""}${v.title} an ${v.owner_name}`, { icon: "🎟️", tone: "green" });
      C.updateView();
    } catch (err) { e.currentTarget.disabled = false; C.toast("Fehler", err.message, { tone: "red", icon: "⚠️" }); }
  };
}

// ------------------------------------------------------------------ Einloesen (Eltern)
function redeemModal(id) {
  const v = C.state.vouchers.get(id);
  const m = C.openModal(`<div class="pv-redeem">
    <p class="eyebrow">Gutschein ${gNo(v.id)} einlösen</p>
    <h2>${C.esc(v.emoji)} ${C.esc(v.title)}</h2>
    ${v.special ? `<p class="pv-special">✨ ${C.esc(v.special)}</p>` : ""}
    <div class="seg-chips" id="pr-when"><button type="button" class="chip chip-lg on" data-w="jetzt">⚡ Jetzt</button><button type="button" class="chip chip-lg" data-w="spaeter">🕓 Später</button></div>
    <div class="pr-later" hidden><label class="field toggle-row"><span class="f-label">Datum</span><input class="input input-sm" type="date" id="pr-date"></label><label class="field toggle-row"><span class="f-label">Uhrzeit</span><input class="input input-sm" type="time" id="pr-time" value="16:00"></label></div>
    <p class="muted tiny">Es entsteht ein normaler Auftrag mit Gutschein-Badge. Nach dem Abliefern wird ein Stempel abgezogen.${v.uses_total > 1 ? ` Danach noch ${left(v) - 1} von ${v.uses_total}.` : ""}</p>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="pr-go">🎟️ Einlösen</button></div>
  </div>`, { cls: "small" });
  const today = new Date();
  C.$("#pr-date", m).value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  let later = false;
  C.$$("#pr-when [data-w]", m).forEach((b) => (b.onclick = () => { later = b.dataset.w === "spaeter"; C.$$("#pr-when [data-w]", m).forEach((x) => x.classList.toggle("on", x === b)); C.$(".pr-later", m).hidden = !later; }));
  C.$("#pr-go", m).onclick = async (e) => {
    let starts = null;
    if (later) {
      starts = new Date(`${C.$("#pr-date", m).value}T${C.$("#pr-time", m).value || "16:00"}:00`);
      if (!(starts > new Date())) return C.toast("Zeit prüfen", "Bitte eine Zeit in der Zukunft wählen.", { tone: "red", icon: "🕓" });
    }
    e.currentTarget.disabled = true;
    try {
      const o = await C.backend.rpc("parent_voucher_redeem", { p_token: C.state.session.token, p_id: v.id, p_starts_at: starts ? starts.toISOString() : null });
      C.state.orders.set(o.id, o);
      if (o.status === "angefordert") C.backend.notify("new", o);
      v.uses_pending++;
      C.closeModal(m);
      sparkle(e.currentTarget, 12);
      play("neu", C.state.sound);
      C.toast(`${o.icon} ${o.title} bestellt`, `Gutschein ${gNo(v.id)}${starts ? ` · geplant für ${starts.toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : " – der Lieferant wird benachrichtigt."}`, { icon: "🎟️", tone: "gold" });
      C.updateView();
    } catch (err) { e.currentTarget.disabled = false; C.toast("Einlösen fehlgeschlagen", err.message, { tone: "red", icon: "⚠️" }); }
  };
}

// ------------------------------------------------------------------ Geschenk-Animation
export function giftReveal(v) {
  const m = C.openModal(`<div class="gift-reveal">
    <p class="eyebrow">Ein Geschenk von ${C.esc(v.given_by || "")}!</p>
    <div class="gift-box" id="gift-box" role="button" tabindex="0" aria-label="Geschenk öffnen">
      <div class="gb-lid"><i class="gb-bow"></i></div><div class="gb-body"><i></i></div>
    </div>
    <p class="muted gift-hint">Tippe auf das Geschenk 🎁</p>
    <div class="gift-content" hidden>${cardHTML(v)}</div>
  </div>`, { cls: "gift-modal" });
  const box = C.$("#gift-box", m);
  const open = () => {
    if (box.classList.contains("open")) return;
    box.classList.add("open");
    play("rekord", C.state.sound);
    setTimeout(() => {
      confetti({ count: 160 });
      C.$(".gift-hint", m).hidden = true;
      C.$(".gift-content", m).hidden = false;
      box.classList.add("gone");
    }, 700);
  };
  box.onclick = open;
  box.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") open(); };
  localStorage.setItem("lucky.giftSeen." + v.id, "1");
}

/** Neue Geschenke beim Start zeigen (z. B. nach Push) */
export function showPendingGift(id) {
  const v = id ? C.state.vouchers.get(Number(id)) : sortV(mineReceived()).find((x) => !localStorage.getItem("lucky.giftSeen." + x.id) && Date.now() - new Date(x.created_at) < 7 * 864e5);
  if (v && C.state.role === "auftraggeber" && parentVoucher(v)) giftReveal(v);
}

/** Echtzeit: neue Geschenke & Stempel */
export function onVoucher(row, prev) {
  if (!parentVoucher(row)) return false;
  const me = C.myProfile()?.id;
  if (!prev && C.state.role === "auftraggeber" && (!row.to_profile_id || row.to_profile_id === me) && C.state.loaded) {
    setTimeout(() => giftReveal(row), 300);
  }
  if (prev && row.uses_done > prev.uses_done) {
    // Stempel-Animation auf allen sichtbaren Karten dieses Gutscheins
    setTimeout(() => {
      for (const el of C.$$(`.pvoucher[data-vid="${row.id}"]`)) {
        const s = el.querySelectorAll(".stamp")[row.uses_done - 1];
        if (s) { s.classList.remove("stamp-in"); void s.offsetWidth; s.classList.add("stamp-in"); }
      }
      play("kasse", C.state.sound);
    }, 150);
    if (C.state.role === "auftraggeber") C.toast(row.status === "aufgebraucht" ? "Gutschein aufgebraucht 🎉" : "Stempel gesetzt ✓", `${row.emoji} ${row.title} · ${row.uses_total > 1 ? `noch ${left(row)} von ${row.uses_total}` : "eingelöst"}`, { icon: "🎟️" });
  }
  return true;
}

export const CLICK = {
  "pv-create": () => createModal(),
  "pv-redeem": (el) => redeemModal(Number(el.dataset.id)),
};
