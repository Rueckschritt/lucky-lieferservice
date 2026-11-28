// Saison-Themes: Weihnachten, Silvester, Ostern, Halloween, Sommer, Geburtstag
export const THEMES = {
  weihnachten: { label: "Weihnachten 🎄", hat: "santa", fx: "snow", banner: "Frohe Weihnachten von Lucky Industries! 🎄" },
  silvester: { label: "Silvester 🎆", hat: "party", fx: "fireworks", banner: "Guten Rutsch! Lucky Industries liefert auch im neuen Jahr 🎆" },
  ostern: { label: "Ostern 🐣", hat: "bunny", fx: "eggs", banner: "Frohe Ostern! 🐣 Heute vielleicht ein Schoko-Auftrag?" },
  halloween: { label: "Halloween 🎃", hat: "witch", fx: "bats", banner: "Süßes oder Saures? 🎃 Der Lieferant hat beides." },
  sommer: { label: "Sommer ☀️", hat: "sun", fx: "sun", banner: "Sommer, Sonne, Lieferservice ☀️ Wasser mit Eis?" },
  geburtstag: { label: "Geburtstag 🎂", hat: "party", fx: "balloons", banner: "" },
};

function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}

/** Passendes Theme fuer ein Datum. profiles: [{name, birthday}] */
export function detectTheme(date = new Date(), profiles = []) {
  const md = (date.getMonth() + 1) * 100 + date.getDate();
  const bday = profiles.filter((p) => p.birthday && p.birthday.slice(5) === `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`);
  if (bday.length) return { id: "geburtstag", names: bday.map((p) => p.name) };
  if (md >= 1227 || md <= 102) return { id: "silvester" };
  if (md >= 1201 && md <= 1226) return { id: "weihnachten" };
  const e = easter(date.getFullYear());
  const diff = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - e) / 86400000);
  if (diff >= -7 && diff <= 1) return { id: "ostern" };
  if (md >= 1024 && md <= 1031) return { id: "halloween" };
  if (md >= 621 && md <= 831) return { id: "sommer" };
  return null;
}

const HATS = {
  santa: `<svg viewBox="0 0 64 48"><path d="M8 40 C14 18 30 6 48 10 C54 12 58 20 56 26 L50 22 C46 30 40 36 34 40 Z" fill="#e0263b"/><circle cx="56" cy="27" r="6" fill="#fff"/><rect x="4" y="36" width="40" height="9" rx="4.5" fill="#fff"/></svg>`,
  party: `<svg viewBox="0 0 64 48"><path d="M32 2 L50 44 H14 Z" fill="#7b5cff"/><path d="M24 22 L42 22 M20 32 L46 32" stroke="#ffd34d" stroke-width="4"/><circle cx="32" cy="4" r="5" fill="#ff5c9a"/></svg>`,
  witch: `<svg viewBox="0 0 64 48"><path d="M30 2 C34 14 40 26 44 36 H18 C22 24 26 12 30 2 Z" fill="#2b1838"/><rect x="18" y="30" width="26" height="5" fill="#ff8a1c"/><ellipse cx="31" cy="40" rx="28" ry="6" fill="#2b1838"/></svg>`,
  bunny: `<svg viewBox="0 0 64 48"><ellipse cx="22" cy="20" rx="7" ry="20" fill="#fff"/><ellipse cx="22" cy="22" rx="3.5" ry="14" fill="#ffb3c7"/><ellipse cx="42" cy="20" rx="7" ry="20" fill="#fff"/><ellipse cx="42" cy="22" rx="3.5" ry="14" fill="#ffb3c7"/></svg>`,
  sun: `<svg viewBox="0 0 64 48"><path d="M10 34 C10 18 54 18 54 34 Z" fill="#222"/><rect x="6" y="32" width="52" height="6" rx="3" fill="#222"/><circle cx="24" cy="35" r="6" fill="#4cc3ff" opacity=".8"/><circle cx="40" cy="35" r="6" fill="#4cc3ff" opacity=".8"/></svg>`,
};

let fxTimer = null;

/** Theme anwenden (null = aus) */
export function applyTheme(theme) {
  document.body.dataset.season = theme?.id || "";
  document.querySelectorAll(".season-hat").forEach((h) => h.remove());
  document.getElementById("season-fx")?.remove();
  clearInterval(fxTimer);
  if (!theme) return;
  const t = THEMES[theme.id];
  // Muetze auf dem Kleeblatt
  for (const logo of document.querySelectorAll(".brand-logo, .about-logo")) {
    const wrap = logo.parentElement;
    if (getComputedStyle(wrap).position === "static") wrap.style.position = "relative";
    const hat = document.createElement("span");
    hat.className = `season-hat hat-${t.hat}`;
    hat.innerHTML = HATS[t.hat];
    hat.style.left = logo.offsetLeft + logo.offsetWidth * 0.18 + "px";
    hat.style.top = logo.offsetTop - logo.offsetHeight * 0.42 + "px";
    hat.style.width = logo.offsetWidth * 0.75 + "px";
    wrap.appendChild(hat);
  }
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const fx = document.createElement("div");
  fx.id = "season-fx";
  fx.setAttribute("aria-hidden", "true");
  document.body.appendChild(fx);
  const spawn = {
    snow: () => particle(fx, "❄", 8 + Math.random() * 10, "fall", 7 + Math.random() * 6),
    eggs: () => particle(fx, ["🥚", "🐣", "🌷", "🐰"][(Math.random() * 4) | 0], 16 + Math.random() * 10, "fall", 10 + Math.random() * 6),
    bats: () => particle(fx, ["🦇", "🎃", "👻", "🕸️"][(Math.random() * 4) | 0], 16 + Math.random() * 12, "drift", 9 + Math.random() * 5),
    balloons: () => particle(fx, ["🎈", "🎈", "🎉", "🎁"][(Math.random() * 4) | 0], 20 + Math.random() * 14, "rise", 9 + Math.random() * 5),
    sun: () => particle(fx, ["☀️", "🌴", "🍉", "😎"][(Math.random() * 4) | 0], 14 + Math.random() * 8, "drift", 14 + Math.random() * 6),
    fireworks: () => firework(fx),
  }[t.fx];
  const rate = { snow: 380, fireworks: 1400, balloons: 1300, eggs: 1500, bats: 1700, sun: 2600 }[t.fx];
  for (let i = 0; i < (t.fx === "snow" ? 14 : 3); i++) setTimeout(spawn, i * 250);
  fxTimer = setInterval(() => { if (document.visibilityState === "visible") spawn(); }, rate);
}

function particle(root, ch, size, kind, dur) {
  if (root.childElementCount > 60) return;
  const p = document.createElement("span");
  p.className = `sp sp-${kind}`;
  p.textContent = ch;
  p.style.left = Math.random() * 100 + "vw";
  p.style.fontSize = size + "px";
  p.style.animationDuration = dur + "s";
  p.style.setProperty("--sway", (Math.random() - 0.5) * 120 + "px");
  root.appendChild(p);
  setTimeout(() => p.remove(), dur * 1000);
}

function firework(root) {
  const x = 10 + Math.random() * 80, y = 10 + Math.random() * 35;
  const colors = ["#f5c451", "#34f5a1", "#ff5c9a", "#6be4ff", "#fff"];
  const c = colors[(Math.random() * colors.length) | 0];
  for (let i = 0; i < 18; i++) {
    const s = document.createElement("i");
    s.className = "fw";
    const a = (i / 18) * Math.PI * 2;
    s.style.left = x + "vw";
    s.style.top = y + "vh";
    s.style.background = c;
    s.style.boxShadow = `0 0 6px ${c}`;
    s.style.setProperty("--dx", Math.cos(a) * 70 + "px");
    s.style.setProperty("--dy", Math.sin(a) * 70 + "px");
    root.appendChild(s);
    setTimeout(() => s.remove(), 1300);
  }
}
