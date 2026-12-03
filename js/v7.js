// Lucky Industries – Version 5: Mehrere Familien
// Willkommensseite + Installations-Anleitung, Familie einladen (Code/QR, 24 Std.), Mitglieder verwalten,
// Familie verlassen/löschen, Datenschutz, Feedback, Admin-Statistik.

let C;
export function initV7(ctx) { C = ctx; }

const tok = () => C.state.session?.token;
const fam = () => C.state.session?.family || null;
export const joinUrl = (code) => `${location.origin}${location.pathname}?join=${code}`;

// ================================================================== Willkommensseite
function platformKey() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "iphone";
  if (/Android/.test(ua)) return "android";
  return "pc";
}

export function installGuideHTML(active = platformKey()) {
  const tab = (k, label) => `<button type="button" class="wi-tab ${k === active ? "on" : ""}" data-wtab="${k}" role="tab" aria-selected="${k === active}">${label}</button>`;
  const steps = {
    iphone: [
      ["1", "🧭", "In <b>Safari</b> öffnen", "Andere Browser können auf dem iPhone keine Push-Nachrichten."],
      ["2", "⬆️", "<b>Teilen</b> antippen", "Das Quadrat mit Pfeil nach oben (unten in der Mitte)."],
      ["3", "➕", "<b>„Zum Home-Bildschirm“</b>", "Etwas nach unten scrollen, dann oben rechts „Hinzufügen“."],
      ["4", "🍀", "Über das <b>neue Icon</b> öffnen", "Erst dann gehen Benachrichtigungen (ab iOS 16.4)."],
    ],
    android: [
      ["1", "🌐", "In <b>Chrome</b> öffnen", "Samsung Internet geht auch."],
      ["2", "⋮", "<b>Menü ⋮</b> oben rechts", "Oder unten auf das Banner „App installieren“ tippen."],
      ["3", "📲", "<b>„App installieren“</b>", "Bzw. „Zum Startbildschirm hinzufügen“."],
      ["4", "🔔", "<b>Benachrichtigungen erlauben</b>", "In der App unter Mehr → Benachrichtigungen → Aktivieren."],
    ],
    pc: [
      ["1", "🖥️", "In <b>Chrome</b> oder <b>Edge</b> öffnen", "Windows, Mac oder Linux."],
      ["2", "⬇️", "<b>Installieren-Symbol</b> in der Adressleiste", "Rechts in der Adresszeile (Bildschirm mit Pfeil)."],
      ["3", "🪟", "<b>„Installieren“</b> klicken", "Die App bekommt ein eigenes Fenster und ein Icon."],
      ["4", "🔔", "<b>Benachrichtigungen erlauben</b>", "Windows: „Nicht stören“ darf nicht an sein."],
    ],
  };
  return `<div class="w-install">
    <div class="wi-tabs" role="tablist">${tab("iphone", " iPhone")}${tab("android", "🤖 Android")}${tab("pc", "💻 PC")}</div>
    ${Object.entries(steps).map(([k, list]) => `<ol class="wi-steps" data-wpanel="${k}" ${k === active ? "" : "hidden"}>
      ${list.map(([n, ico, b, s]) => `<li><span class="wi-num">${n}</span><span class="wi-ico">${ico}</span><div><b>${b}</b><small>${s}</small></div></li>`).join("")}
    </ol>`).join("")}
  </div>`;
}

export function welcomeHTML({ legacy = false } = {}) {
  return `<div class="onboard welcome">
    <div class="ob-logo"><img src="icons/logo.svg" alt="Lucky Industries Logo"><span class="ob-glow"></span></div>
    <p class="eyebrow">Willkommen bei</p>
    <h1 class="brand-title">LUCKY INDUSTRIES</h1>
    <p class="ob-sub">${legacy ? "Richte dieses Gerät einmal ein 🔗" : "Der Premium-Lieferservice für deine Familie 🍀"}</p>
    <ul class="w-points">
      <li><span>🛎️</span>Bestellen, liefern, bewerten – mit Live-Status</li>
      <li><span>🔔</span>Push-Nachrichten aufs Handy</li>
      <li><span>🔒</span>Nur eure Familie sieht eure Daten</li>
    </ul>
    <div class="acct-choices w-choices">
      <button class="role-card" data-go="found"><span class="rc-emoji">🏡</span><b>Neue Familie gründen</b><small>Ihr seid die Ersten –<br>danach die anderen einladen</small></button>
      <button class="role-card" data-go="join"><span class="rc-emoji">🎟️</span><b>Familie beitreten</b><small>Du hast einen 6-stelligen<br>Einladungscode bekommen</small></button>
    </div>
    <button class="link-btn w-connect" data-go="connect">🔗 Ich habe schon ein Profil auf einem anderen Gerät</button>
    <details class="w-guide">
      <summary>📲 So installierst du die App</summary>
      ${installGuideHTML()}
    </details>
    <p class="muted tiny w-legal">Keine Werbung · keine Tracker · <button class="link-btn" data-action="privacy">Datenschutz in einfachen Worten</button></p>
  </div>`;
}

// Tabs der Anleitung (Willkommensseite & Modal)
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-wtab]");
  if (!t) return;
  const root = t.closest(".w-install");
  root.querySelectorAll("[data-wtab]").forEach((b) => { b.classList.toggle("on", b === t); b.setAttribute("aria-selected", b === t); });
  root.querySelectorAll("[data-wpanel]").forEach((p) => (p.hidden = p.dataset.wpanel !== t.dataset.wtab));
});

const roleCards = (role) => `<div class="role-cards">
  <button type="button" class="role-card ${role === "auftraggeber" ? "sel" : ""}" data-role="auftraggeber"><span class="rc-emoji">👑</span><b>Auftraggeber</b><small>bestellt & bewertet<br>(Mama, Papa …)</small></button>
  <button type="button" class="role-card ${role === "lieferant" ? "sel" : ""}" data-role="lieferant"><span class="rc-emoji">🛵</span><b>Lieferant</b><small>bekommt Aufträge<br>& liefert aus</small></button>
</div>`;

/** Schritt "Neue Familie gründen" */
export function foundStep(box, { finish }) {
  let role = null;
  box.innerHTML = `<div class="acct-form">
    <button class="link-back" data-go="welcome">← Zurück</button>
    <h2>🏡 Neue Familie gründen</h2>
    <p class="muted">Danach lädst du die anderen unter <b>Mehr → Familie einladen</b> ein.</p>
    <label class="field"><span class="f-label">Name der Familie</span><input class="input" id="fd-fam" maxlength="40" placeholder="z. B. Familie Müller"></label>
    <span class="f-label">Und wer bist du?</span>
    ${roleCards(role)}
    <label class="field"><span class="f-label">Dein Name</span><input class="input" id="fd-name" maxlength="30" placeholder="z. B. Mama"></label>
    <label class="field"><span class="f-label">Dieses Gerät heißt</span><input class="input" id="fd-dev" maxlength="40" value="${C.esc(C.state.device)}"></label>
    <button class="btn btn-gold btn-lg acct-go" id="fd-go" disabled>Familie gründen</button>
    <p class="muted tiny">Mit dem Gründen akzeptierst du die <button class="link-btn" data-action="privacy">Datenschutz-Hinweise</button>.</p>
  </div>`;
  C.$$("[data-role]", box).forEach((b) => (b.onclick = () => {
    role = b.dataset.role;
    C.$$("[data-role]", box).forEach((x) => x.classList.toggle("sel", x === b));
    C.$("#fd-name", box).placeholder = role === "lieferant" ? "z. B. Oskar" : "z. B. Mama";
    C.$("#fd-go", box).disabled = false;
  }));
  setTimeout(() => C.$("#fd-fam", box)?.focus(), 80);
  C.$("#fd-go", box).onclick = async (e) => {
    const btn = e.currentTarget;
    const famName = C.$("#fd-fam", box).value.trim();
    const name = C.$("#fd-name", box).value.trim();
    if (!famName) { C.$("#fd-fam", box).focus(); return C.toast("Familienname fehlt", "Wie soll eure Familie heißen?", { tone: "red", icon: "✍️" }); }
    if (!name) { C.$("#fd-name", box).focus(); return C.toast("Name fehlt", "Wie heißt du?", { tone: "red", icon: "✍️" }); }
    btn.disabled = true; btn.classList.add("loading");
    try {
      const r = await C.backend.rpc("family_create", { p_family_name: famName, p_name: name, p_role: role, p_device_name: C.$("#fd-dev", box).value, p_kind: C.deviceKind() });
      await finish(r, `Familie „${r.family.name}“ gegründet! 🎉`);
      setTimeout(() => C.toast("Jetzt einladen", "Unter Mehr → „Familie einladen“ bekommst du Code und QR-Code für die anderen.", { icon: "🎟️", timeout: 9000 }), 1600);
    } catch (err) {
      btn.disabled = false; btn.classList.remove("loading");
      C.toast("Familie nicht gegründet", err.message, { tone: "red", icon: "⚠️", timeout: 9000 });
    }
  };
}

/** Schritt "Familie beitreten": Code → Familie anzeigen → Rolle & Name */
export function joinStep(box, { finish, code = "" }) {
  const canScan = "BarcodeDetector" in window && navigator.mediaDevices?.getUserMedia;
  box.innerHTML = `<div class="acct-form">
    <button class="link-back" data-go="welcome">← Zurück</button>
    <h2>🎟️ Familie beitreten</h2>
    <p class="muted">Den Code findet jemand aus der Familie unter <b>Mehr → Familie einladen</b> (24 Std. gültig).</p>
    <input class="input code-input" id="jn-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" value="${C.esc(code)}">
    ${canScan ? `<button class="btn btn-ghost" id="jn-scan">${C.UI.qr} QR-Code scannen</button><video id="jn-video" class="scan-video" playsinline muted hidden></video>` : ""}
    <button class="btn btn-gold btn-lg acct-go" id="jn-check">Weiter</button>
  </div>`;
  const inp = C.$("#jn-code", box);
  inp.oninput = () => { const v = inp.value.replace(/\D/g, "").slice(0, 6); inp.value = v.length > 3 ? v.slice(0, 3) + " " + v.slice(3) : v; };
  inp.oninput();
  inp.onkeydown = (e) => { if (e.key === "Enter") C.$("#jn-check", box).click(); };
  setTimeout(() => inp.focus(), 80);
  const shake = () => { inp.classList.add("shake"); setTimeout(() => inp.classList.remove("shake"), 500); };
  C.$("#jn-check", box).onclick = async (e) => {
    const btn = e.currentTarget;
    const c = inp.value.replace(/\D/g, "");
    if (c.length !== 6) return shake();
    btn.disabled = true; btn.classList.add("loading");
    try {
      const info = await C.backend.rpc("family_invite_check", { p_code: c });
      joinProfileStep(box, { finish, code: c, info });
    } catch (err) {
      btn.disabled = false; btn.classList.remove("loading");
      shake();
      C.toast("Code passt nicht", err.message, { tone: "red", icon: "🎟️", timeout: 8000 });
    }
  };
  if (canScan) C.$("#jn-scan", box).onclick = () => C.scanQR(C.$("#jn-video", box), (val) => {
    const c = (String(val).match(/join=(\d{6})/) || String(val).match(/^(\d{6})$/) || [])[1];
    if (c) { inp.value = c; inp.oninput(); C.$("#jn-check", box).click(); }
  });
  C.$$("[data-go]", box).forEach((b) => (b.onclick = () => C.goStep(b.dataset.go)));
  if (code.length === 6) setTimeout(() => C.$("#jn-check", box)?.click(), 200);
}

function joinProfileStep(box, { finish, code, info }) {
  let role = null;
  const existing = (info.profiles || []).map((p) => `${p.role === "lieferant" ? "🛵" : "👑"} ${C.esc(p.name)}`).join(" · ");
  box.innerHTML = `<div class="acct-form">
    <button class="link-back" data-go="join">← Anderer Code</button>
    <p class="eyebrow">Einladung gefunden</p>
    <h2>Familie „${C.esc(info.family_name)}“</h2>
    ${existing ? `<p class="acct-existing">Schon dabei: ${existing}<br><small class="muted">Du bist schon dabei? Dann auf deinem anderen Gerät unter Mehr → „Gerät verknüpfen“ einen Code holen.</small></p>` : ""}
    <span class="f-label">Wer bist du?</span>
    ${roleCards(role)}
    <label class="field"><span class="f-label">Dein Name</span><input class="input" id="jp-name" maxlength="30" placeholder="z. B. Oma"></label>
    <label class="field"><span class="f-label">Dieses Gerät heißt</span><input class="input" id="jp-dev" maxlength="40" value="${C.esc(C.state.device)}"></label>
    <button class="btn btn-gold btn-lg acct-go" id="jp-go" disabled>Beitreten</button>
    <p class="muted tiny">Alle in der Familie sehen, dass du beigetreten bist. <button class="link-btn" data-action="privacy">Datenschutz</button></p>
  </div>`;
  C.$$("[data-role]", box).forEach((b) => (b.onclick = () => {
    role = b.dataset.role;
    C.$$("[data-role]", box).forEach((x) => x.classList.toggle("sel", x === b));
    C.$("#jp-go", box).disabled = false;
  }));
  C.$$("[data-go]", box).forEach((b) => (b.onclick = () => C.goStep(b.dataset.go)));
  C.$("#jp-go", box).onclick = async (e) => {
    const btn = e.currentTarget;
    const name = C.$("#jp-name", box).value.trim();
    if (!name) { C.$("#jp-name", box).focus(); return C.toast("Name fehlt", "Wie heißt du?", { tone: "red", icon: "✍️" }); }
    let pin = null;
    if (role === "auftraggeber" && info.pin) {
      const p = await C.pinDialog("Eltern-PIN", `Die Familie „${info.family_name}“ schützt Auftraggeber mit einer PIN`);
      if (!p) return;
      pin = await C.pinHash(p);
    }
    btn.disabled = true; btn.classList.add("loading");
    try {
      const r = await C.backend.rpc("profile_create", { p_name: name, p_role: role, p_device_name: C.$("#jp-dev", box).value, p_kind: C.deviceKind(), p_pin_hash: pin, p_invite: code });
      await finish(r, `Willkommen in der Familie „${r.family.name}“!`);
    } catch (err) {
      btn.disabled = false; btn.classList.remove("loading");
      C.toast("Beitreten fehlgeschlagen", err.message, { tone: "red", icon: "⚠️", timeout: 9000 });
    }
  };
}

// ================================================================== Mehr → Familie
export function familyCardHTML() {
  const f = fam();
  if (!f || !C.state.session) return "";
  const n = C.state.profiles.length;
  return `<div class="card set-card fam-card">
    <h3 class="card-title">🏡 Familie</h3>
    <div class="fam-head"><span class="fam-emblem"><img src="icons/logo.svg" alt=""></span><div><b>${C.esc(f.name)}</b><small>${n} ${n === 1 ? "Mitglied" : "Mitglieder"} · nur ihr seht eure Daten 🔒</small></div></div>
    <div class="set-row"><div><b>🎟️ Familie einladen</b><small>6-stelliger Code + QR-Code, 24 Std. gültig</small></div><button class="btn btn-gold btn-sm" data-action="family-invite">Einladen</button></div>
    <div class="set-row"><div><b>👥 Mitglieder</b><small>Wer ist dabei, Mitglieder entfernen</small></div><button class="btn btn-ghost btn-sm" data-action="family-members">Anzeigen</button></div>
    <div class="set-row"><div><b>🚪 Familie verlassen</b><small>Dein Profil und deine Geräte werden aus der Familie entfernt</small></div><button class="btn btn-ghost btn-sm" data-action="family-leave">Verlassen</button></div>
  </div>`;
}

export function infoCardHTML() {
  const admin = C.state.session?.profile?.is_admin;
  return `<div class="card set-card">
    <h3 class="card-title">💬 Hilfe & Datenschutz</h3>
    <div class="set-row"><div><b>Feedback geben 💬</b><small>Idee, Fehler, Lob? Geht direkt an den Entwickler.</small></div><button class="btn btn-gold btn-sm" data-action="feedback">Schreiben</button></div>
    <div class="set-row"><div><b>🔒 Datenschutz</b><small>In einfachen Worten: was gespeichert wird und was nicht</small></div><button class="btn btn-ghost btn-sm" data-action="privacy">Lesen</button></div>
    <div class="set-row"><div><b>📲 Installations-Anleitung</b><small>iPhone, Android und PC</small></div><button class="btn btn-ghost btn-sm" data-action="install-all">Zeigen</button></div>
    ${admin ? `<div class="set-row"><div><b>📈 Admin-Statistik</b><small>Nur für dich: Familien, Aufträge pro Tag, Feedback</small></div><button class="btn btn-ghost btn-sm" data-action="admin-stats">Öffnen</button></div>` : ""}
  </div>`;
}

async function showInvite(forceNew = false) {
  let data;
  try {
    const info = forceNew ? null : await C.backend.rpc("family_info", { p_token: tok() });
    if (info && !info.can_manage) {
      return C.toast("Nur Auftraggeber laden ein", "Frag Mama oder Papa – sie finden den Code unter Mehr → Familie einladen.", { icon: "🎟️", timeout: 8000 });
    }
    data = info?.invite || await C.backend.rpc("family_invite_create", { p_token: tok() });
  } catch (e) { return C.toast("Einladung nicht möglich", e.message, { tone: "red", icon: "⚠️" }); }
  const exp = new Date(data.expires_at).getTime();
  const m = C.openModal(`<div class="link-modal invite-modal">
    <p class="eyebrow">Familie einladen</p>
    <h2>Zu „${C.esc(fam().name)}“ einladen</h2>
    <div class="lm-grid">
      <div class="lm-qr" id="iv-qr"><div class="qr-loading"></div></div>
      <div class="lm-code">
        <small>Einladungscode</small>
        <div class="code-digits">${data.code.split("").map((d, i) => `<span style="animation-delay:${i * 60}ms">${d}</span>`).join("")}</div>
        <div class="lm-timer"><i id="iv-bar"></i></div>
        <small id="iv-left"></small>
      </div>
    </div>
    <ol class="lm-steps">
      <li>Die App öffnen: <b>${C.esc(location.host + location.pathname)}</b> – oder den QR-Code scannen.</li>
      <li><b>„Familie beitreten“</b> wählen und den Code eintippen.</li>
      <li>Rolle und Namen wählen – fertig. Ihr seht dann, wer neu dabei ist.</li>
    </ol>
    <p class="muted tiny">🔒 Wer den Code hat, kann 24 Std. lang beitreten. Nur an Menschen geben, die zur Familie gehören.</p>
    <div class="modal-actions">
      ${navigator.share ? `<button class="btn btn-ghost" id="iv-share">${C.UI.share || "↗"} Teilen</button>` : `<button class="btn btn-ghost" id="iv-copy">Link kopieren</button>`}
      <button class="btn btn-ghost" id="iv-stop">Code ungültig machen</button>
      <button class="btn btn-gold" data-action="close-modal">Fertig</button>
    </div>
  </div>`, { cls: "link-modal-wrap" });
  C.qrSVG(joinUrl(data.code)).then((svg) => { const q = C.$("#iv-qr", m); if (q) q.innerHTML = svg.replace("zum Verknüpfen", "zum Beitreten"); });
  const text = `Komm in unsere Familie „${fam().name}“ bei Lucky Industries 🍀\nCode: ${data.code} (24 Std. gültig)\n${joinUrl(data.code)}`;
  const share = C.$("#iv-share", m), copy = C.$("#iv-copy", m);
  if (share) share.onclick = () => navigator.share({ title: "Lucky Industries", text }).catch(() => {});
  if (copy) copy.onclick = async () => { try { await navigator.clipboard.writeText(text); C.toast("Kopiert", "Einladung in der Zwischenablage.", { icon: "📋" }); } catch {} };
  C.$("#iv-stop", m).onclick = async () => {
    if (!(await C.confirmDialog("Code ungültig machen?", "Mit diesem Code kann danach niemand mehr beitreten.", "Ungültig machen", true))) return;
    await C.backend.rpc("family_invite_stop", { p_token: tok() }).catch((e) => C.toast("Fehler", e.message, { tone: "red" }));
    C.closeModal(m);
    C.toast("Code ist ungültig", "Für neue Einladungen einfach wieder „Einladen“ tippen.", { icon: "🎟️" });
  };
  const timer = setInterval(() => {
    if (!m.isConnected) return clearInterval(timer);
    const left = (exp - Date.now()) / 1000;
    const h = Math.floor(left / 3600), mi = Math.floor((left % 3600) / 60);
    C.$("#iv-left", m).textContent = left > 0 ? `gültig noch ${h} Std. ${mi} Min.` : "abgelaufen";
    C.$("#iv-bar", m).style.transform = `scaleX(${Math.max(0, left / 86400)})`;
    if (left <= 0) {
      clearInterval(timer);
      m.querySelector(".lm-grid").classList.add("expired");
      C.closeModal(m); showInvite(true);
    }
  }, 1000);
}

async function showMembers() {
  const m = C.openModal(`<div class="devices-modal"><p class="eyebrow">Familie „${C.esc(fam()?.name || "")}“</p><h2>👥 Mitglieder</h2><div id="mb-list"><div class="card skeleton"><i></i><i></i><i></i></div></div>
    <div class="modal-actions" id="mb-actions"><button class="btn btn-ghost" data-action="close-modal">Schließen</button></div></div>`, { cls: "devices-wrap" });
  const render = async () => {
    let info;
    try { info = await C.backend.rpc("family_info", { p_token: tok() }); }
    catch (e) { C.$("#mb-list", m).innerHTML = `<p class="warn-box">${C.esc(e.message)}</p>`; return; }
    C.$("#mb-list", m).innerHTML = `<ul class="dev-list">${info.members.map((x, i) => `<li class="dev-row ${x.is_me ? "me" : ""}" style="animation-delay:${i * 60}ms">
      <span class="avatar">${C.esc(x.name.slice(0, 1))}</span>
      <div class="dev-main"><b>${C.esc(x.name)} ${x.is_me ? `<span class="me-tag">Du</span>` : ""}</b>
        <small>${x.role === "lieferant" ? "🛵 Lieferant" : "👑 Auftraggeber"} · ${x.devices} ${x.devices === 1 ? "Gerät" : "Geräte"}${x.last_seen ? " · aktiv " + C.rel(x.last_seen) : ""}</small></div>
      ${info.can_manage && !x.is_me ? `<div class="dev-btns"><button class="icon-btn danger" data-mbremove="${x.id}" data-name="${C.esc(x.name)}" aria-label="${C.esc(x.name)} entfernen">${C.UI.x}</button></div>` : ""}
    </li>`).join("")}</ul>
    ${info.can_manage ? `<p class="muted tiny">Entfernen löscht das Profil mit Geräten, Punkten und Gutscheinen. Aufträge bleiben mit dem Namen erhalten.</p>` : ""}`;
    const acts = C.$("#mb-actions", m);
    if (info.can_manage && !acts.querySelector("#mb-rename")) {
      acts.insertAdjacentHTML("afterbegin", `<button class="btn btn-ghost danger-text" id="mb-delete">Familie löschen</button><button class="btn btn-ghost" id="mb-rename">Umbenennen</button><button class="btn btn-gold" id="mb-invite">🎟️ Einladen</button>`);
      C.$("#mb-invite", m).onclick = () => { C.closeModal(m); showInvite(); };
      C.$("#mb-delete", m).onclick = () => { C.closeModal(m); deleteFamily(); };
      C.$("#mb-rename", m).onclick = async () => {
        const n = await C.promptDialog("Familie umbenennen", "z. B. Familie Müller", fam().name, 40);
        if (!n) return;
        try {
          const f = await C.backend.rpc("family_rename", { p_token: tok(), p_name: n });
          C.state.session.family = { ...C.state.session.family, name: f.name };
          C.saveSession(C.state.session);
          m.querySelector(".eyebrow").textContent = `Familie „${f.name}“`;
          C.toast("Umbenannt", f.name, { icon: "🏡" });
          C.refreshSettings();
        } catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
      };
    }
    C.$$("[data-mbremove]", m).forEach((b) => (b.onclick = async () => {
      const ok = await C.confirmDialog(`„${C.esc(b.dataset.name)}“ entfernen?`, `${C.esc(b.dataset.name)} verliert den Zugriff auf alle Geräte. Punkte und Gutscheine dieses Profils werden gelöscht.`, "Entfernen", true);
      if (!ok) return;
      try { await C.backend.rpc("member_remove", { p_token: tok(), p_profile: b.dataset.mbremove }); C.toast("Entfernt", b.dataset.name, { icon: "🗑️" }); render(); }
      catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
    }));
  };
  render();
}

async function leaveFamily() {
  const f = fam();
  const ok = await C.confirmDialog(`Familie „${C.esc(f.name)}“ verlassen?`, "Dein Profil, deine Geräte, Punkte und Gutscheine werden entfernt. Das kann man nicht rückgängig machen. Zum Wiederkommen brauchst du eine neue Einladung.", "Weiter", true);
  if (!ok) return;
  const ok2 = await C.confirmDialog("Wirklich verlassen?", `Letzte Frage: „${C.esc(f.name)}“ jetzt endgültig verlassen?`, "Ja, verlassen", true);
  if (!ok2) return;
  try {
    const r = await C.backend.rpc("family_leave", { p_token: tok() });
    if (r.family_deleted) await C.backend.photo({ action: "purge" }).catch(() => {});
    C.toast(r.family_deleted ? "Familie gelöscht" : "Familie verlassen", r.family_deleted ? "Du warst das letzte Mitglied – alle Daten sind gelöscht." : `Du bist nicht mehr in „${f.name}“.`, { icon: "🚪", timeout: 8000 });
    C.localLogout();
  } catch (e) { C.toast("Fehler", e.message, { tone: "red" }); }
}

async function deleteFamily() {
  const f = fam();
  const ok = await C.confirmDialog(`Familie „${C.esc(f.name)}“ löschen?`, "ALLES wird endgültig gelöscht: Aufträge, Chat, Fotos, Punkte, Trinkgeld, Gutscheine, alle Profile und Geräte. Das kann man nicht rückgängig machen.", "Weiter", true);
  if (!ok) return;
  const typed = await C.promptDialog("Zur Sicherheit: Familienname eintippen", f.name, "", 40);
  if (typed == null || typed === false) return;
  if (typed.trim().toLowerCase() !== f.name.trim().toLowerCase()) return C.toast("Name passt nicht", "Nichts wurde gelöscht.", { tone: "red", icon: "🛑" });
  try {
    await C.backend.rpc("family_delete", { p_token: tok(), p_confirm: typed });
    await C.backend.photo({ action: "purge" }).catch(() => {});
    C.toast("Familie gelöscht", `„${f.name}“ und alle Daten sind weg.`, { icon: "🗑️", timeout: 8000 });
    C.localLogout();
  } catch (e) { C.toast("Nicht gelöscht", e.message, { tone: "red" }); }
}

// ================================================================== Datenschutz
export function showPrivacy() {
  C.openModal(`<div class="guide privacy">
    <p class="eyebrow">Datenschutz</p>
    <h2>🔒 In einfachen Worten</h2>
    <div class="pv-grid">
      <section><h3>✅ Was wir speichern</h3><ul>
        <li>Was eure Familie in der App eingibt: Aufträge, Bewertungen, Chat, Fotos, Punkte, Trinkgeld-Notizen, Gutscheine, Rezepte, Pinnwand-Notizen, Einstellungen.</li>
        <li>Pro Person einen Namen und die Rolle (Auftraggeber / Lieferant), optional den Geburtstag.</li>
        <li>Pro Gerät einen Namen (z. B. „iPhone“), wann es zuletzt online war und – wenn ihr es erlaubt – die Adresse für Push-Nachrichten.</li>
      </ul></section>
      <section><h3>🚫 Was wir NICHT machen</h3><ul>
        <li><b>Keine Werbung.</b> Nie.</li>
        <li><b>Keine Tracker</b>, keine Analyse-Dienste, keine Cookies zum Verfolgen.</li>
        <li>Keine E-Mail, keine Telefonnummer, kein Passwort nötig.</li>
        <li>Wir verkaufen oder teilen nichts.</li>
      </ul></section>
      <section><h3>👨‍👩‍👧 Wer sieht was?</h3><ul>
        <li>Nur Mitglieder eurer Familie sehen eure Daten. Das prüft die Datenbank bei jeder Anfrage (Row Level Security).</li>
        <li>Jedes Gerät bekommt eine unsichtbare Anmeldung ohne Namen oder E-Mail.</li>
        <li>Der Entwickler sieht nur Zahlen (z. B. wie viele Familien es gibt) und Feedback, das ihr selbst schickt.</li>
      </ul></section>
      <section><h3>🛡️ Spam-Schutz</h3><ul>
        <li>Einladungscodes gelten nur 24 Stunden. Nach mehreren falschen Codes ist kurz Pause.</li>
        <li>Pro Gerät nur wenige neue Familien pro Tag, Feedback nur ein paar Mal pro Stunde.</li>
      </ul></section>
      <section><h3>🌍 Wo liegen die Daten?</h3><ul>
        <li>Bei <b>Supabase</b> (Datenbank) und <b>GitHub Pages</b> (die App selbst). Eine Programm-Bibliothek kommt von <b>jsDelivr</b>.</li>
        <li>Push-Nachrichten laufen über Apple, Google bzw. Microsoft – sie sehen nur den kurzen Nachrichtentext.</li>
      </ul></section>
      <section><h3>🗑️ Löschen</h3><ul>
        <li><b>Mehr → Familie verlassen</b> löscht dein Profil, deine Geräte, Punkte und Gutscheine.</li>
        <li>Auftraggeber können unter <b>Mitglieder → Familie löschen</b> alles auf einmal endgültig löschen, inkl. Fotos.</li>
      </ul></section>
    </div>
    <p class="muted tiny">Fragen? Unter Mehr → „Feedback geben 💬“.</p>
    <div class="modal-actions"><button class="btn btn-gold" data-action="close-modal">Alles klar</button></div>
  </div>`, { cls: "guide-modal privacy-modal" });
}

// ================================================================== Feedback
const MOODS = [["😍", "Super"], ["🙂", "Gut"], ["😐", "Geht so"], ["🐞", "Fehler"], ["💡", "Idee"]];
function showFeedback() {
  let mood = null;
  const m = C.openModal(`<div class="feedback-modal">
    <p class="eyebrow">Feedback geben</p>
    <h2>💬 Wie findest du die App?</h2>
    <div class="seg-chips fb-moods">${MOODS.map(([e, l]) => `<button type="button" class="chip chip-lg" data-mood="${e}">${e} ${l}</button>`).join("")}</div>
    <textarea class="input fb-text" id="fb-text" rows="5" maxlength="2000" placeholder="Was gefällt dir? Was fehlt? Was ist kaputt?"></textarea>
    <p class="muted tiny">Geht nur an den Entwickler – niemand sonst kann es lesen. Mit Name und Rolle, damit er weiß, von wem es kommt.</p>
    <div class="modal-actions"><button class="btn btn-ghost" data-action="close-modal">Abbrechen</button><button class="btn btn-gold" id="fb-send">Senden</button></div>
  </div>`, { cls: "feedback-wrap" });
  C.$$("[data-mood]", m).forEach((b) => (b.onclick = () => { mood = b.dataset.mood; C.$$("[data-mood]", m).forEach((x) => x.classList.toggle("on", x === b)); }));
  setTimeout(() => C.$("#fb-text", m)?.focus(), 100);
  C.$("#fb-send", m).onclick = async (e) => {
    const btn = e.currentTarget;
    const body = C.$("#fb-text", m).value.trim();
    if (body.length < 3) return C.toast("Etwas mehr bitte", "Mindestens ein paar Worte 🙂", { tone: "red", icon: "✍️" });
    btn.disabled = true; btn.classList.add("loading");
    try {
      await C.backend.rpc("feedback_send", { p_token: tok(), p_body: body, p_mood: mood, p_version: C.VERSION });
      C.closeModal(m);
      C.toast("Danke für dein Feedback! 💛", "Es ist angekommen.", { icon: "💬", tone: "green" });
    } catch (err) {
      btn.disabled = false; btn.classList.remove("loading");
      C.toast("Nicht gesendet", err.message, { tone: "red" });
    }
  };
}

// ================================================================== Admin-Statistik (nur Zahlen)
async function showAdmin() {
  const m = C.openModal(`<div class="admin-modal"><p class="eyebrow">Nur für dich</p><h2>📈 Admin-Statistik</h2><div id="ad-body"><div class="card skeleton"><i></i><i></i><i></i></div></div>
    <div class="modal-actions"><button class="btn btn-gold" data-action="close-modal">Schließen</button></div></div>`, { cls: "admin-wrap" });
  let s;
  try { s = await C.backend.rpc("admin_stats", { p_token: tok() }); }
  catch (e) { C.$("#ad-body", m).innerHTML = `<p class="warn-box">${C.esc(e.message)}</p>`; return; }
  const days = s.per_day || [];
  const max = Math.max(1, ...days.map((d) => d.orders));
  const total30 = days.reduce((a, d) => a + d.orders, 0);
  const fmtDay = (d) => new Date(d + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
  const tiles = [["🏡", s.families, "Familien"], ["✨", s.families_new_7d, "neu (7 Tage)"], ["🔥", s.families_active_7d, "aktiv (7 Tage)"], ["👥", s.members, "Profile"], ["📱", s.devices, "Geräte"], ["📦", s.orders_total, "Aufträge gesamt"]];
  C.$("#ad-body", m).innerHTML = `
    <div class="ad-tiles">${tiles.map(([e, n, l]) => `<div class="ad-tile"><span>${e}</span><b>${n}</b><small>${l}</small></div>`).join("")}</div>
    <div class="ad-chart-card">
      <div class="ad-chart-head"><b>Aufträge pro Tag</b><small>letzte 30 Tage · ${total30} gesamt</small></div>
      <div class="ad-chart" role="img" aria-label="Balkendiagramm: Aufträge pro Tag, letzte 30 Tage, höchster Wert ${max}">
        <div class="ad-grid"><span>${max}</span><span>${Math.round(max / 2)}</span><span>0</span></div>
        <div class="ad-bars">${days.map((d) => `<div class="ad-bar" tabindex="0" data-tip="${fmtDay(d.day)}: ${d.orders} ${d.orders === 1 ? "Auftrag" : "Aufträge"} · ${d.families} ${d.families === 1 ? "Familie" : "Familien"}"><i style="height:${(d.orders / max) * 100}%"></i></div>`).join("")}</div>
        <div class="ad-tip" id="ad-tip" hidden></div>
      </div>
      <div class="ad-axis"><span>${fmtDay(days[0]?.day)}</span><span>heute</span></div>
      <details class="ad-table"><summary>Als Tabelle</summary><table><thead><tr><th>Tag</th><th>Aufträge</th><th>Familien</th></tr></thead><tbody>
        ${days.slice().reverse().map((d) => `<tr><td>${fmtDay(d.day)}</td><td>${d.orders}</td><td>${d.families}</td></tr>`).join("")}</tbody></table></details>
    </div>
    <h3 class="ad-fb-title">💬 Feedback (${s.feedback.length})</h3>
    ${s.feedback.length ? `<ul class="ad-fb">${s.feedback.map((f) => `<li><span class="ad-fb-mood">${C.esc(f.mood || "💬")}</span><div><p>${C.esc(f.body)}</p><small>${f.role === "lieferant" ? "🛵 Lieferant" : "👑 Auftraggeber"} · ${C.rel(f.created_at)}${f.version ? " · v" + C.esc(f.version) : ""}</small></div></li>`).join("")}</ul>` : `<p class="muted">Noch kein Feedback.</p>`}
    <p class="muted tiny">Keine Inhalte anderer Familien – nur Zahlen. Feedback haben die Leute selbst an dich geschickt.</p>`;
  const tip = C.$("#ad-tip", m), chart = C.$(".ad-chart", m);
  const show = (bar) => {
    tip.textContent = bar.dataset.tip; tip.hidden = false;
    const cr = chart.getBoundingClientRect(), br = bar.getBoundingClientRect();
    tip.style.left = Math.min(Math.max(br.left - cr.left + br.width / 2, 70), cr.width - 70) + "px";
  };
  C.$$(".ad-bar", m).forEach((b) => { b.onmouseenter = () => show(b); b.onfocus = () => show(b); b.onclick = () => show(b); });
  chart.onmouseleave = () => (tip.hidden = true);
}

function showInstallAll() {
  C.openModal(`<div class="guide"><p class="eyebrow">Installations-Anleitung</p><h2>📲 Lucky Industries als App</h2>
    <p class="muted">Als App bekommst du Push-Nachrichten und ein eigenes Icon.</p>
    ${installGuideHTML()}
    <div class="modal-actions"><button class="btn btn-gold" data-action="close-modal">Alles klar</button></div></div>`, { cls: "guide-modal" });
}

export const CLICK = {
  "family-invite": () => showInvite(),
  "family-members": () => showMembers(),
  "family-leave": () => leaveFamily(),
  privacy: () => showPrivacy(),
  feedback: () => showFeedback(),
  "admin-stats": () => showAdmin(),
  "install-all": () => showInstallAll(),
};
