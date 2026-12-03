// Lucky Industries – Edge Function "family-photo"
// Fotos beim Abliefern: privat in Supabase Storage. Nur verknuepfte Geraete der Familie
// bekommen (zeitlich begrenzte) signierte Links zum Hochladen bzw. Ansehen.
// Jedes Foto ist einer Familie zugeordnet (Tabelle photo_uploads) – fremde Fotos gibt es nie.
//
//   { action: "upload", token, orderId }  -> { path, signedToken }   (nur Lieferanten-Geraete)
//   { action: "view",   token, orderIds } -> { urls: { [orderId]: url } }
//   { action: "purge" }                   -> loescht Fotos geloeschter Familien endgueltig

const BUCKET = "delivery-photos";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const env = (n) => globalThis.Deno?.env.get(n) || "";
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function headers(extra = {}) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const h = { apikey: key, "Content-Type": "application/json", ...extra };
  if (key.startsWith("eyJ")) h.Authorization = `Bearer ${key}`;
  return h;
}

async function call(path, body, method = "POST") {
  const res = await fetch(`${env("SUPABASE_URL")}${path}`, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

export async function handler(req) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const body = await req.json();
    const { action, token, orderId, orderIds } = body;

    if (action === "purge") {
      // Papierkorb (nur Pfade von geloeschten Familien) endgueltig leeren – harmlos, darf jeder anstossen
      const paths = await call("/rest/v1/rpc/photo_trash_list", {});
      if (paths?.length) {
        await call(`/storage/v1/object/${BUCKET}`, { prefixes: paths }, "DELETE");
        await call("/rest/v1/rpc/photo_trash_done", { p_paths: paths });
      }
      return json({ purged: paths?.length || 0 });
    }

    const who = await call("/rest/v1/rpc/token_profile", { p_token: String(token || "") });
    if (!who) return json({ error: "Dieses Gerät ist nicht verknüpft." }, 403);
    const fam = who.family_id;
    const register = (path) => call("/rest/v1/rpc/photo_register", { p_family: fam, p_path: path });

    if (action === "upload") {
      if (who.role !== "lieferant") return json({ error: "Nur der Lieferant lädt Fotos hoch." }, 403);
      const id = Number(orderId);
      const [o] = await call(`/rest/v1/orders?id=eq.${id}&family_id=eq.${fam}&select=id,status`, null, "GET");
      if (!o) return json({ error: "Auftrag nicht gefunden." }, 404);
      if (o.status === "abgeliefert" || o.status === "storniert") return json({ error: "Auftrag ist schon abgeschlossen." }, 409);
      const path = `orders/${id}/${crypto.randomUUID()}.jpg`;
      const r = await call(`/storage/v1/object/upload/sign/${BUCKET}/${path}`, {});
      await register(path);
      const signedToken = new URL(r.url, "http://x").searchParams.get("token");
      return json({ path, signedToken });
    }

    if (action === "attach-upload" || action === "chat-upload") {
      if (action === "attach-upload" && who.role !== "auftraggeber") return json({ error: "Nur Auftraggeber hängen Fotos an." }, 403);
      const path = `${action === "chat-upload" ? "chat" : "attach"}/${crypto.randomUUID()}.jpg`;
      const r = await call(`/storage/v1/object/upload/sign/${BUCKET}/${path}`, {});
      await register(path);
      const signedToken = new URL(r.url, "http://x").searchParams.get("token");
      return json({ path, signedToken });
    }

    // Fotos fuer Café-Karte (Lieferant), Rezepte und Ausweis
    if (action === "media-upload") {
      const kind = String(body.kind);
      if (!["menu", "recipe", "avatar"].includes(kind)) return json({ error: "Ungültiger Foto-Typ." }, 400);
      if (kind === "menu" && who.role !== "lieferant") return json({ error: "Die Karte pflegt der Lieferant." }, 403);
      const path = `${kind}/${crypto.randomUUID()}.jpg`;
      const r = await call(`/storage/v1/object/upload/sign/${BUCKET}/${path}`, {});
      await register(path);
      return json({ path, signedToken: new URL(r.url, "http://x").searchParams.get("token") });
    }

    if (action === "sign") {
      const wanted = (Array.isArray(body.paths) ? body.paths : []).map(String)
        .filter((p) => /^(orders\/\d+|attach|chat|menu|recipe|avatar)\/[a-f0-9-]+\.jpg$/.test(p)).slice(0, 60);
      // nur Fotos der eigenen Familie
      const paths = wanted.length ? await call("/rest/v1/rpc/photo_allowed", { p_family: fam, p_paths: wanted }) : [];
      if (!paths.length) return json({ urls: {} });
      const signed = await call(`/storage/v1/object/sign/${BUCKET}`, { expiresIn: 3600, paths });
      const urls = {};
      for (const s of signed) if (s?.signedURL) urls[s.path] = `${env("SUPABASE_URL")}/storage/v1${s.signedURL}`;
      return json({ urls });
    }

    if (action === "view") {
      const ids = (Array.isArray(orderIds) ? orderIds : [orderId]).map(Number).filter(Number.isFinite).slice(0, 50);
      if (!ids.length) return json({ urls: {} });
      const rows = await call(`/rest/v1/orders?id=in.(${ids.join(",")})&family_id=eq.${fam}&photo_path=not.is.null&select=id,photo_path`, null, "GET");
      const urls = {};
      if (rows.length) {
        const signed = await call(`/storage/v1/object/sign/${BUCKET}`, { expiresIn: 3600, paths: rows.map((r) => r.photo_path) });
        for (const r of rows) {
          const s = signed.find((x) => x.path === r.photo_path);
          if (s?.signedURL) urls[r.id] = `${env("SUPABASE_URL")}/storage/v1${s.signedURL}`;
        }
      }
      return json({ urls });
    }
    return json({ error: "Unbekannte Aktion" }, 400);
  } catch (e) {
    return json({ error: String(e?.message || e) }, 500);
  }
}

globalThis.Deno?.serve?.(handler);
