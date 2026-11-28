// Statistik & Abzeichen fuer den Lieferanten
const t = (iso) => new Date(iso).getTime();

export const onTime = (o) => !!o.delivered_at && (!o.deadline || t(o.delivered_at) <= t(o.deadline));
export const duration = (o) => (o.delivered_at ? (t(o.delivered_at) - t(o.starts_at || o.created_at)) / 1000 : null);

function streaks(list, pred) {
  let best = 0, run = 0;
  for (const o of list) { if (pred(o)) { run++; best = Math.max(best, run); } else run = 0; }
  return { current: run, best };
}

export function computeStats(orders) {
  const all = [...orders];
  const delivered = all.filter((o) => o.status === "abgeliefert" && o.delivered_at).sort((a, b) => t(a.delivered_at) - t(b.delivered_at));
  const rated = delivered.filter((o) => o.rating != null);
  const onTimeCount = delivered.filter(onTime).length;
  const avg = rated.length ? rated.reduce((s, o) => s + o.rating, 0) / rated.length : null;
  const timely = streaks(delivered, onTime);
  const fiveStar = streaks(rated.sort((a, b) => t(a.rated_at || a.delivered_at) - t(b.rated_at || b.delivered_at)), (o) => o.rating === 5);
  const durations = delivered.filter((o) => !o.timer_kind || o.timer_kind === "minuten").map(duration);
  const avgDuration = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null;
  const fastest = durations.length ? Math.min(...durations) : null;

  const byCat = {};
  const byPerson = {};
  for (const o of delivered) {
    byCat[o.category] = (byCat[o.category] || 0) + 1;
    const p = (byPerson[o.orderer] ||= { count: 0, sum: 0, rated: 0 });
    p.count++;
    if (o.rating != null) { p.sum += o.rating; p.rated++; }
  }

  // letzte 7 Tage
  const days = [];
  const today = new Date(); today.setHours(0, 0, 0, 0);
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    const next = new Date(d); next.setDate(next.getDate() + 1);
    const inDay = delivered.filter((o) => t(o.delivered_at) >= d && t(o.delivered_at) < next);
    days.push({ date: d, count: inDay.length, late: inDay.filter((o) => !onTime(o)).length });
  }

  const sofortOnTime = delivered.filter((o) => o.priority === "sofort" && onTime(o)).length;
  const lightning = delivered.some((o) => (!o.timer_kind || o.timer_kind === "minuten") && duration(o) <= o.time_limit_sec * 0.25);
  const hour = (o) => new Date(o.delivered_at).getHours();
  const household = (byCat.aufraeumen || 0) + (byCat.muell || 0);

  const A = (id, emoji, title, desc, cur, goal) => ({ id, emoji, title, desc, cur: Math.min(cur, goal), goal, unlocked: cur >= goal });
  const achievements = [
    A("first", "🚀", "Erste Lieferung", "Den allerersten Auftrag abgeliefert", delivered.length, 1),
    A("ten", "📦", "Fleißiger Bote", "10 Lieferungen", delivered.length, 10),
    A("fifty", "🏅", "Lieferprofi", "50 Lieferungen", delivered.length, 50),
    A("hundred", "👑", "Legende", "100 Lieferungen", delivered.length, 100),
    A("streak10", "⏱️", "Uhrwerk", "10 Lieferungen in Folge pünktlich", timely.best, 10),
    A("streak25", "🔥", "Unaufhaltsam", "25 Lieferungen in Folge pünktlich", timely.best, 25),
    A("five5", "🌟", "Fünf-Sterne-Serie", "5× in Folge 5 Sterne", fiveStar.best, 5),
    A("flash", "⚡", "Blitzlieferant", "In unter einem Viertel der Zeit geliefert", lightning ? 1 : 0, 1),
    A("sofort", "🚨", "SOFORT-Held", "5 SOFORT!-Aufträge pünktlich", sofortOnTime, 5),
    A("barista", "☕", "Barista", "25 Kaffees geliefert", byCat.kaffee || 0, 25),
    A("night", "🌙", "Nachtschicht", "Eine Lieferung nach 22 Uhr", delivered.some((o) => hour(o) >= 22) ? 1 : 0, 1),
    A("early", "🌅", "Frühaufsteher", "Eine Lieferung vor 7 Uhr", delivered.some((o) => hour(o) < 7) ? 1 : 0, 1),
    A("tidy", "🧹", "Ordnungshüter", "10 Haushalts-Aufträge erledigt", household, 10),
    A("perfect", "💎", "Perfektionist", "Ø 4,8 Sterne bei mind. 20 Bewertungen", rated.length >= 20 && avg >= 4.8 ? 1 : 0, 1),
  ];

  return {
    deliveredCount: delivered.length,
    onTimeCount,
    lateCount: delivered.length - onTimeCount,
    ratedCount: rated.length,
    avg,
    streak: timely.current,
    bestStreak: timely.best,
    fiveStarStreak: fiveStar.current,
    avgDuration,
    fastest,
    byCat,
    byPerson,
    days,
    achievements,
    openCount: all.filter((o) => ["angefordert", "angenommen", "unterwegs"].includes(o.status)).length,
  };
}
