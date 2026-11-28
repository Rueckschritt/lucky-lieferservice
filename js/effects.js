// Konfetti, Funkeln, Sounds – alles ohne externe Dateien
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------ Konfetti
export function confetti({ x = innerWidth / 2, y = innerHeight / 2, count = 160, spread = 1 } = {}) {
  if (reduceMotion) return;
  const c = document.createElement("canvas");
  c.className = "fx-canvas";
  const dpr = Math.min(devicePixelRatio || 1, 2);
  c.width = innerWidth * dpr;
  c.height = innerHeight * dpr;
  document.body.appendChild(c);
  const ctx = c.getContext("2d");
  ctx.scale(dpr, dpr);
  const colors = ["#f5c451", "#ffe9a3", "#34f5a1", "#7dffc4", "#ffffff", "#ff6b9d", "#6be4ff"];
  const parts = Array.from({ length: count }, () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1 * spread;
    const v = 7 + Math.random() * 9;
    return {
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      w: 5 + Math.random() * 7, h: 8 + Math.random() * 10,
      r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4,
      color: colors[(Math.random() * colors.length) | 0],
      shape: Math.random() < 0.18 ? "clover" : Math.random() < 0.5 ? "rect" : "circle",
      life: 0,
    };
  });
  let raf;
  const t0 = performance.now();
  const tick = (t) => {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    let alive = 0;
    for (const p of parts) {
      p.life = (t - t0) / 1000;
      p.vy += 0.28;
      p.vx *= 0.985;
      p.vy *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.r += p.vr;
      if (p.y < innerHeight + 40) alive++;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p.life / 3.2);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.color;
      if (p.shape === "rect") ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
      else if (p.shape === "circle") { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, 7); ctx.fill(); }
      else {
        ctx.fillStyle = "#34f5a1";
        for (let i = 0; i < 4; i++) { ctx.rotate(Math.PI / 2); ctx.beginPath(); ctx.arc(0, -4, 4, 0, 7); ctx.fill(); }
      }
      ctx.restore();
    }
    if (alive && t - t0 < 4000) raf = requestAnimationFrame(tick);
    else c.remove();
  };
  raf = requestAnimationFrame(tick);
}

// ------------------------------------------------------------ Muenzregen
export function coins({ x = innerWidth / 2, y = innerHeight * 0.35, count = 26 } = {}) {
  if (reduceMotion) return;
  for (let i = 0; i < count; i++) {
    const c = document.createElement("span");
    c.className = "coin";
    c.textContent = "€";
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
    const v = 120 + Math.random() * 220;
    c.style.left = x + "px";
    c.style.top = y + "px";
    c.style.setProperty("--dx", Math.cos(a) * v + "px");
    c.style.setProperty("--up", Math.sin(a) * v + "px");
    c.style.setProperty("--fall", innerHeight - y + 80 + "px");
    c.style.setProperty("--rot", (Math.random() - 0.5) * 1080 + "deg");
    c.style.setProperty("--s", 0.7 + Math.random() * 0.7);
    c.style.animationDelay = Math.random() * 250 + "ms";
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 2200);
  }
}

// ------------------------------------------------------------ Funkeln
export function sparkle(el, n = 14) {
  if (reduceMotion || !el) return;
  const r = el.getBoundingClientRect();
  for (let i = 0; i < n; i++) {
    const s = document.createElement("span");
    s.className = "sparkle";
    s.textContent = Math.random() < 0.35 ? "✦" : "★";
    const a = Math.random() * Math.PI * 2;
    const d = 30 + Math.random() * 60;
    s.style.left = r.left + r.width / 2 + "px";
    s.style.top = r.top + r.height / 2 + "px";
    s.style.setProperty("--dx", Math.cos(a) * d + "px");
    s.style.setProperty("--dy", Math.sin(a) * d + "px");
    s.style.setProperty("--s", 0.6 + Math.random() * 0.9);
    s.style.animationDelay = Math.random() * 120 + "ms";
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 1200);
  }
}

// ------------------------------------------------------------ Sounds (WebAudio)
let ac;
export function unlockAudio() {
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === "suspended") ac.resume();
  } catch {}
}

function tone(freq, start, dur, { type = "sine", gain = 0.18, slide = 0 } = {}) {
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, ac.currentTime + start);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, ac.currentTime + start + dur);
  g.gain.setValueAtTime(0.0001, ac.currentTime + start);
  g.gain.exponentialRampToValueAtTime(gain, ac.currentTime + start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + start + dur);
  o.connect(g).connect(ac.destination);
  o.start(ac.currentTime + start);
  o.stop(ac.currentTime + start + dur + 0.05);
}

const SOUNDS = {
  neu: () => { tone(659, 0, 0.25); tone(880, 0.12, 0.25); tone(1319, 0.24, 0.5, { gain: 0.14 }); },
  alarm: () => { for (let i = 0; i < 3; i++) { tone(880, i * 0.28, 0.14, { type: "square", gain: 0.08 }); tone(1175, i * 0.28 + 0.14, 0.14, { type: "square", gain: 0.08 }); } },
  geliefert: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.35, { type: "triangle", gain: 0.16 })); tone(1568, 0.4, 0.7, { gain: 0.1 }); },
  stern: () => { [1568, 2093, 2637].forEach((f, i) => tone(f, i * 0.07, 0.3, { gain: 0.07 })); },
  kasse: () => {
    tone(2637, 0, 0.12, { type: "triangle", gain: 0.12 }); tone(3136, 0.06, 0.4, { type: "triangle", gain: 0.1 });
    for (let i = 0; i < 6; i++) tone(1800 + Math.random() * 1600, 0.18 + i * 0.05, 0.12, { gain: 0.05 });
  },
  klick: () => tone(1200, 0, 0.05, { type: "triangle", gain: 0.05, slide: 0.6 }),
  status: () => { tone(784, 0, 0.18, { type: "triangle" }); tone(1047, 0.1, 0.3, { type: "triangle", gain: 0.12 }); },
};

export function play(name, enabled = true) {
  if (!enabled) return;
  try {
    unlockAudio();
    if (!ac || ac.state !== "running") return;
    SOUNDS[name]?.();
  } catch {}
}

export function vibrate(pattern) {
  try { navigator.vibrate?.(pattern); } catch {}
}
