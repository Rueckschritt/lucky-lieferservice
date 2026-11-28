// Trinkgeld: Formatierung, Auswertung, Abzeichen
export function euro(cents) {
  return ((cents || 0) / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}

/** "2,50" / "2.5" / "2 €" -> 250 (Cent), sonst null */
export function parseEuro(text) {
  const s = String(text ?? "").replace(/[€\s]/g, "").replace(",", ".");
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const c = Math.round(parseFloat(s) * 100);
  return c > 0 ? c : null;
}

export const tipStatus = (t) => (t.paid_cents >= t.amount_cents ? "ausgezahlt" : t.paid_cents > 0 ? "teilweise" : "offen");
export const openCents = (t) => t.amount_cents - t.paid_cents;

const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

function startOfWeek(d) {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // Montag
  return x;
}

/** Auswertung; profileId = nur Trinkgeld an dieses Profil (null = alle) */
export function computeTipStats(tips, profileId = null) {
  const list = [...tips].filter((t) => !profileId || t.to_profile_id === profileId);
  const total = list.reduce((s, t) => s + t.amount_cents, 0);
  const received = list.reduce((s, t) => s + t.paid_cents, 0);
  const biggest = list.reduce((m, t) => (!m || t.amount_cents > m.amount_cents ? t : m), null);
  const byDay = new Map();
  for (const t of list) {
    const d = new Date(t.created_at);
    const k = dayKey(d);
    const e = byDay.get(k) || { date: d, cents: 0 };
    e.cents += t.amount_cents;
    byDay.set(k, e);
  }
  const bestDay = [...byDay.values()].reduce((m, e) => (!m || e.cents > m.cents ? e : m), null);

  // Diagramm: letzte 8 Wochen / letzte 6 Monate
  const now = new Date();
  const weeks = [];
  const w0 = startOfWeek(now);
  for (let i = 7; i >= 0; i--) {
    const from = new Date(w0); from.setDate(from.getDate() - i * 7);
    const to = new Date(from); to.setDate(to.getDate() + 7);
    weeks.push({ label: `KW ${isoWeek(from)}`, short: `${from.getDate()}.${from.getMonth() + 1}.`, cents: sumBetween(list, from, to) });
  }
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const from = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const to = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    months.push({ label: from.toLocaleDateString("de-DE", { month: "long", year: "numeric" }), short: from.toLocaleDateString("de-DE", { month: "short" }).replace(".", ""), cents: sumBetween(list, from, to) });
  }
  const givers = new Set(list.map((t) => t.from_name));
  const A = (id, emoji, title, desc, cur, goal, fmt) => ({ id, emoji, title, desc, cur: Math.min(cur, goal), goal, unlocked: cur >= goal, fmt });
  const achievements = [
    A("tip1", "🪙", "Erster Euro", "Insgesamt 1 € Trinkgeld verdient", total, 100, "euro"),
    A("tip10", "💶", "10 € verdient", "Insgesamt 10 € Trinkgeld", total, 1000, "euro"),
    A("tipking", "🤑", "Trinkgeld-König", "Insgesamt 50 € Trinkgeld", total, 5000, "euro"),
    A("tipbig", "💎", "Großer Wurf", "Ein einzelnes Trinkgeld ab 5 €", biggest?.amount_cents || 0, 500, "euro"),
    A("tipfans", "🫶", "Fanclub", "Trinkgeld von 2 verschiedenen Personen", givers.size, 2),
  ];
  return { list, count: list.length, total, received, open: total - received, biggest, bestDay, weeks, months, achievements };
}

function sumBetween(list, from, to) {
  return list.reduce((s, t) => { const d = new Date(t.created_at); return d >= from && d < to ? s + t.amount_cents : s; }, 0);
}

function isoWeek(d) {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  return Math.ceil(((x - y0) / 86400000 + 1) / 7);
}
