// Lucky Industries Lieferservice – Edge Function "send-push"
// Verschickt echte Web-Push-Nachrichten (RFC 8291 aes128gcm + VAPID, RFC 8292)
// ohne externe Abhaengigkeiten – nur WebCrypto. Der Code ist bewusst reines
// JavaScript (gueltiges TypeScript), damit er auch im Browser getestet werden kann.
//
// Aufruf (POST, JSON):
//   { "type": "new" | "accepted" | "enroute" | "delivered" | "rated" | "cancelled", "orderId": 42 }
//   { "type": "test", "endpoint": "https://..." }
//
// Benoetigte Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (optional)
// Automatisch vorhanden: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

const enc = new TextEncoder();

export function b64uEncode(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64uDecode(str) {
  let s = String(str).replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts) {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

/** VAPID-Authorization-Header (RFC 8292) */
export async function vapidAuthorization(endpoint, vapid) {
  const aud = new URL(endpoint).origin;
  const header = b64uEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64uEncode(enc.encode(JSON.stringify({
    aud,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: vapid.subject,
  })));
  const pub = b64uDecode(vapid.publicKey);
  const jwk = {
    kty: "EC", crv: "P-256", ext: true,
    d: vapid.privateKey,
    x: b64uEncode(pub.slice(1, 33)),
    y: b64uEncode(pub.slice(33, 65)),
  };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(header + "." + claims));
  return `vapid t=${header}.${claims}.${b64uEncode(sig)}, k=${vapid.publicKey}`;
}

/** Verschluesselt den Payload fuer eine Subscription (RFC 8291, aes128gcm) */
// `fixed` nur fuer Tests (RFC 8291 Anhang A): { asKeys, salt }
export async function encryptPayload(p256dh, auth, plaintext, fixed = null) {
  const uaPublic = b64uDecode(p256dh);
  const authSecret = b64uDecode(auth);
  const asKeys = fixed?.asKeys || await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, asKeys.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode("WebPush: info\u0000"), uaPublic, asPublic), 32);
  const salt = fixed?.salt || crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\u0000"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\u0000"), 12);
  const padded = concat(enc.encode(plaintext), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, padded));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // Record-Groesse 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, ct);
}

/** Baut den kompletten HTTP-Request an den Push-Dienst */
export async function buildPushRequest(sub, payload, vapid, opts = {}) {
  const body = await encryptPayload(sub.p256dh, sub.auth, JSON.stringify(payload));
  return {
    endpoint: sub.endpoint,
    headers: {
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      "TTL": String(opts.ttl ?? 3600),
      "Urgency": opts.urgency || "high",
      "Authorization": await vapidAuthorization(sub.endpoint, vapid),
    },
    body,
  };
}

// ---------------------------------------------------------------- Texte

// Auftragsnummer pro Familie (o.number); aeltere Aufrufe mit reiner id funktionieren weiter
export function orderNo(x) {
  const n = x && typeof x === "object" ? (x.number ?? x.id) : x;
  return "#LI-" + String(n).padStart(4, "0");
}

function mmss(sec) {
  sec = Math.max(0, Math.round(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}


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
  const base = { type, orderId: o.id, tag: `order-${o.id}`, url: `./?order=${o.id}`, priority: o.priority };
  if (type === "new") {
    const sofort = o.priority === "sofort";
    const prefix = sofort ? "🚨🚨 SOFORT!!! " : o.priority === "dringend" ? "⚡ Dringend · " : "";
    const parts = [`${what} von ${o.orderer} angefordert`];
    if (o.summary) parts.push(o.summary);
    if (o.photo_required) parts.push("📸 Foto nötig");
    parts.push(timingText(o, now));
    if ((o.checklist || []).length) parts.push(`☑️ ${o.checklist.length} Schritte`);
    if (o.study_minutes) parts.push(`📚 ${o.study_minutes} Min. Lernzeit`);
    if (o.recurring_id) parts.push("🔁 automatisch");
    if (o.starts_at && new Date(o.starts_at) - new Date(o.created_at) > 60000) parts.push("📅 geplant");
    return {
      ...base,
      title: sofort ? `${prefix}${what.toUpperCase()} – JETZT! ${no}` : `${prefix}Neuer Auftrag ${no}`,
      body: (sofort ? "‼️ " : "") + parts.join(" – "),
      requireInteraction: o.priority !== "normal",
      actions: [{ action: "accept", title: "✋ Annehmen" }],
    };
  }
  if (type === "accepted") return { ...base, title: `✅ Angenommen · ${no}`, body: `Dein ${what} wurde angenommen. Der Lieferant legt los!` };
  if (type === "enroute") return { ...base, title: `🛵 Unterwegs · ${no}`, body: `Dein ${what} ist auf dem Weg zu dir.` };
  if (type === "delivered") {
    const late = o.deadline ? (new Date(o.delivered_at).getTime() - new Date(o.deadline).getTime()) / 1000 : -1;
    const timing = late <= 0 ? "pünktlich ✅" : o.timer_kind === "frist" ? `${humanLeft(-late).replace("noch ", "")} zu spät ⏰` : `${mmss(late)} Min. zu spät ⏰`;
    return { ...base, title: `📦 Abgeliefert · ${no}`, body: `${what} ist da (${timing}). Jetzt bewerten ⭐` };
  }
  if (type === "rated") {
    const stars = "⭐".repeat(o.rating || 0);
    const c = o.rating_comment ? `: „${o.rating_comment}“` : "";
    return { ...base, title: `${stars} Neue Bewertung · ${no}`, body: `${o.orderer} hat ${what} mit ${o.rating} ${o.rating === 1 ? "Stern" : "Sternen"} bewertet${c}` };
  }
  if (type === "cancelled") return { ...base, title: `❌ Storniert · ${no}`, body: `${o.orderer} hat ${what} storniert. Pause! 😎` };
  throw new Error("Unbekannter Typ: " + type);
}

export function buildReminderMessage(kind, o, now = Date.now()) {
  const no = orderNo(o), what = `${o.icon} ${o.title}`;
  const base = { type: "reminder", orderId: o.id, tag: `remind-${o.id}`, url: `./?order=${o.id}` };
  if (kind === "overdue") return { ...base, title: `🔴 Überfällig · ${no}`, body: `${what}: Die Frist (${fmtDue(o.deadline)}) ist abgelaufen.`, requireInteraction: true };
  if (kind.startsWith("snz")) return { ...base, title: `⏰ Erinnerung · ${no}`, body: `Du wolltest erinnert werden: ${what}${o.deadline ? ` – ${humanLeft((new Date(o.deadline) - now) / 1000)}` : ""}` };
  return { ...base, title: `⏰ Frist-Erinnerung · ${no}`, body: `${what} – ${humanLeft((new Date(o.deadline) - now) / 1000)} (bis ${fmtDue(o.deadline)})` };
}

export function buildChatMessage(m, o) {
  const text = m.body ? (m.body.length > 120 ? m.body.slice(0, 117) + "…" : m.body) : "📷 Foto";
  return {
    type: "chat", messageId: m.id, tag: m.order_id ? `chat-o${m.order_id}` : "chat-family",
    url: m.order_id ? `./?tab=chat&thread=o${m.order_id}` : "./?tab=chat&thread=family",
    title: o ? `💬 ${m.author} · ${orderNo(o)} ${o.icon} ${o.title}` : `💬 ${m.author} im Familien-Chat`,
    body: text,
  };
}

export function buildNoteMessage(n) {
  return { type: "note", noteId: n.id, tag: `note-${n.id}`, url: "./?open=pinnwand", title: `📝 ${n.author} an der Pinnwand`, body: n.body.length > 120 ? n.body.slice(0, 117) + "…" : n.body };
}

export function buildVoucherMessage(event, v) {
  const base = { type: "voucher", voucherId: v.id, tag: `voucher-${v.id}`, url: "./?tab=belohnung&seg=gutscheine" };
  if (event === "request") return { ...base, title: `🎟️ ${v.owner_name} möchte einlösen`, body: `${v.emoji} ${v.title} (${v.code}) – jetzt bestätigen oder ablehnen.`, requireInteraction: true };
  if (event === "accepted") return { ...base, title: `✅ Gutschein eingelöst`, body: `${v.emoji} ${v.title} wurde von ${v.decided_by} bestätigt. Viel Spaß!` };
  if (event === "declined") return { ...base, title: `↩️ Gutschein abgelehnt`, body: `${v.emoji} ${v.title}: ${v.decided_by} hat abgelehnt.${v.price_paid ? ` Deine ${v.price_paid} Punkte sind zurück.` : ""}` };
  if (event === "gift") return { ...base, title: `🎁 Geschenk von ${v.given_by}!`, body: `Du hast einen Gutschein bekommen: ${v.emoji} ${v.title}` };
  if (event === "gift_parent") return { ...base, url: `./?tab=trinkgeld&seg=gutscheine&gift=${v.id}`, title: `🎁 ${v.given_by} hat dir einen Gutschein geschenkt!`, body: `${v.emoji} ${v.uses_total > 1 ? `${v.uses_total}× ` : ""}${v.title}${v.special ? ` – ${v.special}` : ""}${v.note ? ` · „${v.note}“` : ""}`, requireInteraction: true };
  throw new Error("Unbekanntes Gutschein-Ereignis");
}

export function buildReportMessage(r) {
  const w = r.data?.week || {};
  const avg = w.avg_rating != null ? `Ø ${String(w.avg_rating).replace(".", ",")} ⭐ · ` : "";
  return {
    type: "report", reportId: r.id, tag: `report-${r.id}`, url: `./?tab=statistik&report=${r.id}`,
    title: "📊 Dein Lucky-Industries-Wochenbericht ist da",
    body: `${w.delivered || 0} Lieferungen · ${avg}${w.on_time || 0} pünktlich · 💰 ${euro(w.tips_cents || 0)} Trinkgeld`,
  };
}

export function euro(cents) {
  return (cents / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}

export function buildTipMessage(t, order = null) {
  return {
    type: "tip", tipId: t.id, orderId: t.order_id, tag: `tip-${t.id}`, url: "./?tab=trinkgeld",
    title: `💰 ${t.from_name} hat dir ${euro(t.amount_cents)} Trinkgeld gegeben!`,
    body: (t.note ? `„${t.note}“ – ` : "") + (t.order_id ? `für ${orderNo(order || t.order_id)}. ` : "") + "Nur zum Mitschreiben – das Geld gibt es in bar. 💵",
  };
}

// ---------------------------------------------------------------- Server

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TARGET = { new: "lieferant", rated: "lieferant", cancelled: "lieferant", accepted: "auftraggeber", enroute: "auftraggeber", delivered: "auftraggeber" };
const VALID = {
  new: (o) => o.status === "angefordert",
  accepted: (o) => ["angenommen", "unterwegs", "abgeliefert"].includes(o.status),
  enroute: (o) => ["unterwegs", "abgeliefert"].includes(o.status),
  delivered: (o) => o.status === "abgeliefert",
  rated: (o) => o.rating != null,
  cancelled: (o) => o.status === "storniert",
};

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function env(name) {
  return globalThis.Deno?.env.get(name) || "";
}

async function rest(path, init = {}) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const headers = { apikey: key, "Content-Type": "application/json", ...(init.headers || {}) };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, { ...init, headers });
  const text = await res.text();
  if (!res.ok) throw new Error(`DB ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

// ---------------------------------------------------------------- Benachrichtigungs-Regeln
// "Nur das Wichtigste" (Standard): Eltern nur bei Lieferung, Lieferant bei neuem Auftrag,
// letzter Frist-Erinnerung, selbst gestellter Erinnerung, Trinkgeld und Gutschein.
export const DEFAULT_EVENTS = {
  auftraggeber: { delivered: true },
  lieferant: { new: true, reminder: true, snooze: true, tip: true, voucher_gift: true },
};
export function wants(prefs, role, ev) {
  const p = prefs || {};
  if (p.events && typeof p.events[ev] === "boolean") return p.events[ev];
  if (p.mode === "alles") return true;
  return !!DEFAULT_EVENTS[role]?.[ev];
}
async function filterByPrefs(subs, ev) {
  if (!subs?.length || !ev) return subs || [];
  const ids = [...new Set(subs.map((x) => x.device_id).filter(Boolean))];
  const rows = ids.length ? await rest("rpc/device_prefs", { method: "POST", body: JSON.stringify({ p_ids: ids }) }) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const seen = new Set();
  return subs.filter((x) => {
    if (seen.has(x.endpoint)) return false; // nie doppelt an dasselbe Geraet
    seen.add(x.endpoint);
    const d = byId.get(x.device_id);
    return wants(d?.notify_prefs, x.role, ev);
  });
}

// Push-Ziele immer nur innerhalb EINER Familie
function targets(role, profiles, family) {
  return rest("rpc/push_targets", { method: "POST", body: JSON.stringify({ p_role: role, p_profiles: profiles, p_family: family }) });
}
const nameFilter = (name) => encodeURIComponent(String(name || "").replace(/[%_*,()]/g, ""));

async function sendOne(sub, msg, vapid, opts) {
  try {
    const r = await buildPushRequest(sub, msg, vapid, opts);
    const res = await fetch(r.endpoint, { method: "POST", headers: r.headers, body: r.body });
    if (res.status === 404 || res.status === 410) {
      await rest(`push_subscriptions?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, { method: "DELETE" });
      return { ok: false, status: res.status, removed: true, device: sub.device };
    }
    const text = res.ok ? "" : await res.text();
    return { ok: res.ok, status: res.status, device: sub.device, error: text || undefined };
  } catch (e) {
    return { ok: false, status: 0, device: sub.device, error: String(e) };
  }
}

export async function handler(req) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { type, orderId, endpoint, tipId, reportId, voucherId, event, kind, messageId, noteId } = await req.json();
    const vapid = {
      publicKey: env("VAPID_PUBLIC_KEY"),
      privateKey: env("VAPID_PRIVATE_KEY"),
      subject: env("VAPID_SUBJECT") || "https://github.com/",
    };
    if (!vapid.publicKey || !vapid.privateKey) return json({ error: "VAPID-Schlüssel fehlen" }, 500);

    let subs, msg, opts, ev = null;
    if (type === "test") {
      if (!endpoint) return json({ error: "endpoint fehlt" }, 400);
      subs = await rest(`push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}&select=*`);
      msg = { type: "test", title: "🍀 Test erfolgreich", body: "Benachrichtigungen funktionieren auf diesem Gerät. Lucky Industries liefert!", tag: "test", url: "./" };
      opts = { ttl: 120, urgency: "high" };
    } else if (type === "reminder") {
      if (!/^(rem\d+|overdue|snz\d+)$/.test(String(kind))) return json({ error: "ungültige Anfrage" }, 400);
      const [o] = await rest(`orders?id=eq.${Number(orderId)}&select=*`);
      // nur Erinnerungen, die die Datenbank selbst vorgemerkt hat
      if (!o || !(o.notified || []).includes(kind) || !["angefordert", "angenommen", "unterwegs"].includes(o.status)) return json({ skipped: "nicht vorgemerkt" });
      const claimed = await rest("rpc/claim_order_kind", { method: "POST", body: JSON.stringify({ p_order_id: o.id, p_kind: "sent:" + kind }) });
      if (!claimed || !claimed.length) return json({ skipped: "schon benachrichtigt" });
      msg = buildReminderMessage(kind, o);
      if (kind === "overdue") ev = "overdue";
      else if (kind.startsWith("snz")) ev = "snooze";
      else {
        // nur die letzte (kuerzeste) Erinnerung gilt als "wichtig"
        const [fam] = await rest(`app_settings?key=eq.family&family_id=eq.${o.family_id}&select=value`);
        const rems = (fam?.value?.reminders || [1440, 60]).map(Number);
        ev = Number(kind.slice(3)) === Math.min(...rems) ? "reminder" : "reminder_extra";
      }
      subs = await targets("lieferant", o.courier_profile_id ? [o.courier_profile_id] : null, o.family_id);
      if (kind === "overdue") {
        const p = await rest(`profiles?role=eq.auftraggeber&family_id=eq.${o.family_id}&name=ilike.${nameFilter(o.orderer)}&select=id`);
        subs = subs.concat(await targets("auftraggeber", p.length ? p.map((x) => x.id) : null, o.family_id));
      }
      opts = { ttl: 6 * 3600, urgency: kind === "overdue" ? "high" : "normal" };
    } else if (type === "chat") {
      const claimed = await rest("rpc/claim_chat", { method: "POST", body: JSON.stringify({ p_id: Number(messageId) }) });
      if (!claimed || !claimed.length) return json({ skipped: "schon benachrichtigt" });
      const m = claimed[0];
      const [o] = m.order_id ? await rest(`orders?id=eq.${m.order_id}&family_id=eq.${m.family_id}&select=id,number,icon,title`) : [null];
      msg = buildChatMessage(m, o);
      ev = "chat";
      subs = await rest("rpc/chat_targets", { method: "POST", body: JSON.stringify({ p_exclude: m.profile_id, p_family: m.family_id }) });
      opts = { ttl: 12 * 3600, urgency: "normal" };
    } else if (type === "note") {
      const claimed = await rest("rpc/claim_note", { method: "POST", body: JSON.stringify({ p_id: Number(noteId) }) });
      if (!claimed || !claimed.length) return json({ skipped: "schon benachrichtigt" });
      const n = claimed[0];
      msg = buildNoteMessage(n);
      ev = "note"; // standardmaessig aus, pro Geraet einschaltbar
      subs = await rest("rpc/note_targets", { method: "POST", body: JSON.stringify({ p_exclude: n.profile_id, p_family: n.family_id }) });
      opts = { ttl: 12 * 3600, urgency: "normal" };
    } else if (type === "report") {
      const claimed = await rest("rpc/claim_report", { method: "POST", body: JSON.stringify({ p_id: Number(reportId) }) });
      if (!claimed || !claimed.length) return json({ skipped: "schon benachrichtigt" });
      msg = buildReportMessage(claimed[0]);
      ev = "report";
      subs = await rest("rpc/report_targets", { method: "POST", body: JSON.stringify({ p_family: claimed[0].family_id }) });
      opts = { ttl: 24 * 3600, urgency: "normal" };
    } else if (type === "voucher") {
      if (!["request", "accepted", "declined", "gift", "gift_parent"].includes(event)) return json({ error: "ungültige Anfrage" }, 400);
      const [v] = await rest(`vouchers?id=eq.${Number(voucherId)}&select=*`);
      const ok = v && ({ request: v.status === "angefragt", accepted: v.status === "eingeloest", declined: v.status === "abgelehnt", gift: v.source === "geschenk", gift_parent: v.direction === "an_eltern" })[event];
      if (!ok) return json({ skipped: "Status passt nicht" });
      const claimed = await rest("rpc/claim_voucher", { method: "POST", body: JSON.stringify({ p_id: v.id, p_kind: event }) });
      if (!claimed || !claimed.length) return json({ skipped: "schon benachrichtigt" });
      msg = buildVoucherMessage(event, claimed[0]);
      ev = event === "request" ? "voucher_request" : event === "gift" || event === "gift_parent" ? "voucher_gift" : "voucher_decision";
      subs = event === "request" ? await targets("auftraggeber", null, v.family_id)
        : event === "gift_parent" ? await targets("auftraggeber", v.to_profile_id ? [v.to_profile_id] : null, v.family_id)
        : await targets("lieferant", v.profile_id ? [v.profile_id] : null, v.family_id);
      opts = { ttl: 24 * 3600, urgency: event === "request" ? "high" : "normal" };
    } else if (type === "tip") {
      const claimed = await rest("rpc/claim_tip", { method: "POST", body: JSON.stringify({ p_tip_id: Number(tipId ?? orderId) }) });
      if (!claimed || !claimed.length) return json({ skipped: "schon benachrichtigt" });
      const tip = claimed[0];
      const [to] = tip.order_id ? await rest(`orders?id=eq.${tip.order_id}&family_id=eq.${tip.family_id}&select=id,number`) : [null];
      msg = buildTipMessage(tip, to);
      ev = "tip";
      subs = await targets("lieferant", tip.to_profile_id ? [tip.to_profile_id] : null, tip.family_id);
      opts = { ttl: 24 * 3600, urgency: "normal" };
    } else {
      const role = TARGET[type];
      if (!role || !Number.isFinite(Number(orderId))) return json({ error: "ungültige Anfrage" }, 400);
      const [order] = await rest(`orders?id=eq.${Number(orderId)}&select=*`);
      if (!order || !VALID[type](order)) return json({ skipped: "Status passt nicht" });
      const claimed = await rest("rpc/claim_notification", {
        method: "POST",
        body: JSON.stringify({ p_order_id: order.id, p_kind: type }),
      });
      if (!claimed || !claimed.length) return json({ skipped: "schon benachrichtigt" });
      const o = claimed[0];
      msg = buildMessage(type, o);
      ev = type;
      let profiles = null;
      if (role === "auftraggeber") {
        // nur an die Geraete der Person, die bestellt hat (falls es ein passendes Profil gibt)
        const p = await rest(`profiles?role=eq.auftraggeber&family_id=eq.${o.family_id}&name=ilike.${nameFilter(o.orderer)}&select=id`);
        if (p.length) profiles = p.map((x) => x.id);
      } else if (type !== "new" && o.courier_profile_id) {
        profiles = [o.courier_profile_id];
      }
      subs = await targets(role, profiles, o.family_id);
      opts = { ttl: type === "new" ? 6 * 3600 : 24 * 3600, urgency: type === "new" ? "high" : "normal", topic: type === "new" && o.priority === "sofort" ? "sofort" : undefined };
    }
    subs = await filterByPrefs(subs, ev);
    // Gruppe fuer das Zusammenfassen auf dem Geraet ("3 neue Auftraege")
    if (ev && ["new", "delivered", "chat", "tip", "reminder", "reminder_extra"].includes(ev)) msg.group = ev.startsWith("reminder") ? "reminder" : ev;
    const results = await Promise.all((subs || []).map((s) => sendOne(s, msg, vapid, opts)));
    return json({ sent: results.filter((r) => r.ok).length, total: results.length, results });
  } catch (e) {
    return json({ error: String(e?.message || e) }, 500);
  }
}

globalThis.Deno?.serve?.(handler);
