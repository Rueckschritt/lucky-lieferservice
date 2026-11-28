// Gleiche Texte wie in supabase/functions/send-push/index.ts (fuer Demo-Modus & In-App-Hinweise)
export function orderNo(id) {
  return "#LI-" + String(id).padStart(4, "0");
}

export function mmss(sec) {
  sec = Math.max(0, Math.round(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

export const TARGET = { new: "lieferant", rated: "lieferant", cancelled: "lieferant", accepted: "auftraggeber", enroute: "auftraggeber", delivered: "auftraggeber" };

export function buildMessage(type, o, now = Date.now()) {
  const no = orderNo(o.id);
  const what = `${o.icon} ${o.title}`;
  if (type === "new") {
    const left = (new Date(o.deadline).getTime() - now) / 1000;
    const prefix = o.priority === "sofort" ? "🚨🚨 SOFORT!!! " : o.priority === "dringend" ? "⚡ Dringend · " : "";
    const parts = [`${what} von ${o.orderer} angefordert`];
    if (o.summary) parts.push(o.summary);
    parts.push(`du hast ${mmss(left)} Min.`);
    return { title: `${prefix}Neuer Auftrag ${no}`, body: parts.join(" – ") };
  }
  if (type === "accepted") return { title: `✅ Angenommen · ${no}`, body: `Dein ${what} wurde angenommen. Der Lieferant legt los!` };
  if (type === "enroute") return { title: `🛵 Unterwegs · ${no}`, body: `Dein ${what} ist auf dem Weg zu dir.` };
  if (type === "delivered") {
    const late = (new Date(o.delivered_at).getTime() - new Date(o.deadline).getTime()) / 1000;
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
