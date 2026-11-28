// Reine Logik: Favoriten, Rekorde, Wiederholungs-Texte, Gutschein-Status, Punkte-Regeln
import { CAT, CATEGORIES, defaults, summarize, titleFor } from "./catalog.js";

const sig = (o) => JSON.stringify([o.category, o.category === "sonstiges" ? o.title : "", sortObj(o.details || {})]);
function sortObj(d) {
  const out = {};
  for (const k of Object.keys(d).sort()) out[k] = Array.isArray(d[k]) ? [...d[k]].sort() : d[k];
  return out;
}
const mode = (arr) => {
  const m = new Map();
  for (const x of arr) m.set(x, (m.get(x) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/** Meistbestellte Kombinationen (inkl. Details) einer Person, aufgefuellt mit Standard-Kacheln */
export function favorites(orders, orderer, max = 8) {
  const mine = [...orders].filter((o) => o.orderer === orderer && o.status !== "storniert");
  const groups = new Map();
  for (const o of mine) {
    const k = sig(o);
    const g = groups.get(k) || { key: k, count: 0, last: 0, items: [] };
    g.count++;
    g.last = Math.max(g.last, new Date(o.created_at).getTime());
    g.first = Math.min(g.first ?? Infinity, new Date(o.created_at).getTime());
    g.items.push(o);
    groups.set(k, g);
  }
  const favs = [...groups.values()]
    // Haeufigkeit zuerst; bei Gleichstand bleibt die aeltere Kachel oben (stabil, springt nicht nach jeder Bestellung)
    .sort((a, b) => b.count - a.count || a.first - b.first || (a.key < b.key ? -1 : 1))
    .slice(0, max)
    .map((g) => {
      const o = g.items[0];
      return {
        key: g.key, count: g.count, fav: true,
        category: o.category, title: o.title, icon: o.icon,
        details: o.details || {}, summary: summarize(o.category, o.details || {}) || o.summary,
        time_limit_sec: mode(g.items.map((x) => x.time_limit_sec)) || 600,
        priority: "normal",
        photo_required: mode(g.items.map((x) => !!x.photo_required)) || false,
        timer_kind: o.timer_kind || "minuten",
        group_id: o.group_id,
        checklist: (o.checklist || []).map((c) => ({ t: c.t, done: false })),
        study_minutes: o.study_minutes || null,
        note: null,
      };
    });
  // mit Standards auffuellen (Kategorien, die noch nicht als Favorit vorkommen)
  const have = new Set(favs.map((f) => f.category));
  for (const c of CATEGORIES) {
    if (favs.length >= max) break;
    if (have.has(c.id) || c.id === "sonstiges" || c.id === "einkaufen") continue;
    const d = defaults(c);
    favs.push({ key: "std:" + c.id, count: 0, fav: false, category: c.id, title: titleFor(c.id, d), icon: c.emoji, details: d, summary: summarize(c.id, d), time_limit_sec: 600, priority: "normal", photo_required: false, note: null });
  }
  return favs;
}

/** Schnellster Rekord je Auftragsart */
export function records(orders) {
  const best = {};
  for (const o of orders) {
    if (o.status !== "abgeliefert" || !o.delivered_at || (o.timer_kind && o.timer_kind !== "minuten")) continue;
    const sec = (new Date(o.delivered_at) - new Date(o.starts_at || o.created_at)) / 1000;
    if (!best[o.category] || sec < best[o.category].sec) best[o.category] = { sec, order: o };
  }
  return Object.entries(best)
    .map(([cat, r]) => ({ category: cat, title: CAT[cat]?.title || cat, emoji: CAT[cat]?.emoji || "📦", ...r }))
    .sort((a, b) => a.sec - b.sec);
}

/** Bricht diese Lieferung einen bestehenden Rekord? */
export function isNewRecord(orders, o) {
  if (o.status !== "abgeliefert" || !o.delivered_at || (o.timer_kind && o.timer_kind !== "minuten")) return false;
  const sec = (new Date(o.delivered_at) - new Date(o.starts_at || o.created_at)) / 1000;
  let prev = null;
  for (const x of orders) {
    if (x.id === o.id || x.category !== o.category || x.status !== "abgeliefert" || !x.delivered_at || (x.timer_kind && x.timer_kind !== "minuten")) continue;
    const s = (new Date(x.delivered_at) - new Date(x.starts_at || x.created_at)) / 1000;
    if (prev == null || s < prev) prev = s;
  }
  return prev != null && sec < prev ? { sec, prev } : false;
}

const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const WD_LONG = ["Montags", "Dienstags", "Mittwochs", "Donnerstags", "Freitags", "Samstags", "Sonntags"];
export { WD };

export function scheduleText(r) {
  const t = String(r.time_of_day).slice(0, 5);
  const days = [...(r.weekdays || [])].sort((a, b) => a - b);
  if (r.kind === "taeglich" || days.length === 7) return `Täglich · ${t}`;
  if (days.length === 1) return `${WD_LONG[days[0] - 1]} · ${t}`;
  if (days.join() === "1,2,3,4,5") return `Mo–Fr · ${t}`;
  if (days.join() === "6,7") return `Wochenende · ${t}`;
  // zusammenhaengende Bereiche zusammenfassen
  const parts = [];
  for (let i = 0; i < days.length; i++) {
    let j = i;
    while (j + 1 < days.length && days[j + 1] === days[j] + 1) j++;
    parts.push(j - i >= 2 ? `${WD[days[i] - 1]}–${WD[days[j] - 1]}` : days.slice(i, j + 1).map((d) => WD[d - 1]).join(", "));
    i = j;
  }
  return `${parts.join(", ")} · ${t}`;
}

/** Anzeige-Status inkl. "abgelaufen" */
export function voucherStatus(v) {
  if (v.status === "aktiv" && v.expires_at && new Date(v.expires_at) < new Date()) return "abgelaufen";
  return v.status;
}
export const VOUCHER_LABEL = { aktiv: "Aktiv", angefragt: "Angefragt", eingeloest: "Eingelöst", abgelaufen: "Abgelaufen", abgelehnt: "Abgelehnt" };

export const POINT_RULES = [
  ["📦", "Lieferung", 10],
  ["⏱️", "Pünktlich", 5],
  ["⭐", "5 Sterne", 5],
  ["🚨", "SOFORT!-Auftrag", 10],
  ["🏆", "Neuer Rekord", 15],
];
