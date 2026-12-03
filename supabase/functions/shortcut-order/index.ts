// Lucky Industries – Edge Function "shortcut-order" (Siri & iPhone-Kurzbefehle)
//
//   POST  { "key": "lucky_…" }        (oder Header  Authorization: Bearer lucky_…)
//
// Antwort ist ein kurzer deutscher Satz (text/plain), damit Siri ihn direkt vorlesen kann.
// Der Schluessel gehoert fest zu einem Profil; was bestellt wird, steht in der Datenbank.
// Begrenzung (3 pro Minute und Person) prueft public.shortcut_order().

const env = (n) => globalThis.Deno?.env.get(n) || "";
const say = (text, status = 200) => new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

async function readKey(req) {
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (bearer.startsWith("lucky_")) return bearer;
  const raw = (await req.text()).slice(0, 2000);
  try { return String(JSON.parse(raw)?.key || "").trim(); } catch {}
  return String(new URLSearchParams(raw).get("key") || "").trim();
}

export async function handler(req) {
  if (req.method !== "POST") return say("Bitte im Kurzbefehl die Methode POST einstellen.", 405);
  try {
    const key = await readKey(req);
    if (!/^lucky_[a-f0-9]{64}$/.test(key)) return say("Der Schlüssel fehlt oder ist unvollständig. Bitte im Kurzbefehl prüfen.", 401);
    const svc = env("SUPABASE_SERVICE_ROLE_KEY");
    const headers = { apikey: svc, "Content-Type": "application/json" };
    if (svc.startsWith("eyJ")) headers.Authorization = `Bearer ${svc}`;
    const res = await fetch(`${env("SUPABASE_URL")}/rest/v1/rpc/shortcut_order`, { method: "POST", headers, body: JSON.stringify({ p_key: key }) });
    if (!res.ok) { console.error("shortcut_order", res.status, await res.text()); return say("Das hat leider nicht geklappt. Bitte in der App bestellen.", 500); }
    const r = await res.json();
    return say(r.text, r.status);
  } catch (e) {
    console.error(e);
    return say("Das hat leider nicht geklappt. Bitte in der App bestellen.", 500);
  }
}

globalThis.Deno?.serve?.(handler);
