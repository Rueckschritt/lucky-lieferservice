// Gleiche Texte wie in supabase/functions/send-push/index.ts (fuer Demo-Modus & In-App-Hinweise)
// Auftragsnummer pro Familie: Auftrag-Objekt -> o.number, reine id -> Nummer aus den geladenen Auftraegen
let lookup = () => null;
export function setOrderLookup(fn) { lookup = fn; }
export function orderNo(x) {
  const o = x && typeof x === "object" ? x : lookup(Number(x));
  const n = o?.number ?? (x && typeof x === "object" ? x.id : x);
  return "#LI-" + String(n).padStart(4, "0");
}

export function mmss(sec) {
  sec = Math.max(0, Math.round(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

export const TARGET = { new: "lieferant", rated: "lieferant", cancelled: "lieferant", accepted: "auftraggeber", enroute: "auftraggeber", delivered: "auftraggeber" };


// Zeit-Text je nach Zeit-Art (Minuten-Timer, Frist in Tagen, ohne Timer)
export function timingText(o, now = Date.now()) {
  if (o.timer_kind === "kein" || !o.deadline) return "ohne Zeitlimit";
  const left = (new Date(o.deadline).getTime() - now) / 1000;
  if (o.timer_kind === "frist") return `Zeit bis ${fmtDue(o.deadline)} (${humanLeft(left)})`;
  return `du hast ${mmss(left)} Min.`;
}
export function humanLeft(sec) {
  const s = Math.abs(sec);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  const t = d ? `${d} ${d === 1 ? "Tag" : "Tage"}${h ? ` ${h} Std` : ""}` : h ? `${h} Std${m ? ` ${m} Min` : ""}` : `${m} Min`;
  return sec < 0 ? `${t} überfällig` : `noch ${t}`;
}
export function fmtDue(iso) {
  const d = new Date(iso);
  return d.toLocaleString("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function buildMessage(type, o, now = Date.now()) {
  const no = orderNo(o);
  const what = `${o.icon} ${o.title}`;
  if (type === "new") {
    const prefix = o.priority === "sofort" ? "🚨🚨 SOFORT!!! " : o.priority === "dringend" ? "⚡ Dringend · " : "";
    const parts = [`${what} von ${o.orderer} angefordert`];
    if (o.summary) parts.push(o.summary);
    parts.push(timingText(o, now));
    return { title: `${prefix}Neuer Auftrag ${no}`, body: parts.join(" – ") };
  }
  if (type === "accepted") return { title: `✅ Angenommen · ${no}`, body: `Dein ${what} wurde angenommen. Der Lieferant legt los!` };
  if (type === "enroute") return { title: `🛵 Unterwegs · ${no}`, body: `Dein ${what} ist auf dem Weg zu dir.` };
  if (type === "delivered") {
    const late = o.deadline ? (new Date(o.delivered_at).getTime() - new Date(o.deadline).getTime()) / 1000 : -1;
    const timing = late <= 0 ? "pünktlich ✅" : `${mmss(late)} Min. zu spät ⏰`;
    return { title: `📦 Abgeliefert · ${no}`, body: `${what} ist da (${timing}). Jetzt bewerten ⭐` };
  }
  if (type === "rated") {
    const stars = "⭐".repeat(o.rating || 0);
    const c = o.rating_comment ? `: „${o.rating_comment}“` : "";
    return { title: `${stars} Neue Bewertung · ${no}`, body: `${o.orderer} hat ${what} mit ${o.rating} ${o.rating === 1 ? "Stern" : "Sternen"} bewertet${c}` };
  }
  if (type === "cancelled") return { title: `❌ Storniert · ${no}`, body: `${o.orderer} hat ${what} storniert. Pause! 😎` };
  return { title: "Lucky Industries", body: "" };
}
