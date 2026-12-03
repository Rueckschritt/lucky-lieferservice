// Datenschicht: Supabase (echt, Echtzeit) oder Demo (lokal, BroadcastChannel zwischen Tabs)
const DEFAULT_SETTINGS = { names: ["Mama", "Papa"], pinHash: null };

function cfg() {
  return window.LUCKY_CONFIG || {};
}

export function isDemo() {
  const c = cfg();
  return !(c.supabaseUrl && c.supabaseKey);
}

// ------------------------------------------------------------------ Demo
class DemoBackend {
  constructor() {
    this.mode = "demo";
    this.listeners = new Set();
    this.settingsListeners = new Set();
    this.notifyListeners = new Set();
    this.statusListeners = new Set();
    this.ch = "BroadcastChannel" in window ? new BroadcastChannel("lucky-demo") : null;
    if (this.ch) this.ch.onmessage = (e) => this._onMsg(e.data);
    window.addEventListener("storage", (e) => {
      if (e.key === "lucky.demo.orders") this.listeners.forEach((cb) => cb(null, "reload"));
    });
  }
  _load() {
    try { return JSON.parse(localStorage.getItem("lucky.demo.orders")) || []; } catch { return []; }
  }
  _save(list) { localStorage.setItem("lucky.demo.orders", JSON.stringify(list)); }
  _onMsg(m) {
    if (m.kind === "order") this.listeners.forEach((cb) => cb(m.order));
    if (m.kind === "settings") this.settingsListeners.forEach((cb) => cb(m.settings));
    if (m.kind === "notify") this.notifyListeners.forEach((cb) => cb(m.type, m.order));
  }
  _emit(order) {
    this.ch?.postMessage({ kind: "order", order });
    this.listeners.forEach((cb) => cb(order));
  }
  async init() { this.statusListeners.forEach((cb) => cb("demo")); }
  onStatus(cb) { this.statusListeners.add(cb); cb("demo"); }
  async listOrders() { return this._load().sort((a, b) => b.id - a.id); }
  async createOrder(o) {
    const list = this._load();
    const id = list.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    const now = new Date();
    const order = {
      ...o, id, created_at: now.toISOString(),
      deadline: new Date(now.getTime() + o.time_limit_sec * 1000).toISOString(),
      status: "angefordert", accepted_at: null, en_route_at: null, delivered_at: null, cancelled_at: null,
      rating: null, rating_comment: null, rated_at: null, notified: [],
    };
    list.push(order);
    this._save(list);
    this._emit(order);
    return order;
  }
  async updateOrder(id, patch) {
    const list = this._load();
    const o = list.find((x) => x.id === id);
    if (!o) throw new Error("Auftrag nicht gefunden");
    const now = new Date().toISOString();
    if (patch.status && patch.status !== o.status) {
      if (patch.status === "angenommen") o.accepted_at = now;
      if (patch.status === "unterwegs") { o.en_route_at = now; o.accepted_at ||= now; }
      if (patch.status === "abgeliefert") { o.delivered_at = now; o.accepted_at ||= now; o.en_route_at ||= now; }
      if (patch.status === "storniert") o.cancelled_at = now;
    }
    if (patch.rating != null) o.rated_at = now;
    Object.assign(o, patch);
    this._save(list);
    this._emit(o);
    return o;
  }
  onChange(cb) { this.listeners.add(cb); }
  async getSettings() {
    try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem("lucky.demo.settings")) }; }
    catch { return { ...DEFAULT_SETTINGS }; }
  }
  async saveSettings(s) {
    localStorage.setItem("lucky.demo.settings", JSON.stringify(s));
    this.ch?.postMessage({ kind: "settings", settings: s });
    return s;
  }
  onSettings(cb) { this.settingsListeners.add(cb); }
  async registerPush() { return true; }
  async unregisterPush() { return true; }
  async pushDevices() { return []; }
  // Im Demo-Modus "benachrichtigen" sich die Tabs gegenseitig
  async notify(type, order) {
    this.ch?.postMessage({ kind: "notify", type, order });
    return { demo: true };
  }
  onNotify(cb) { this.notifyListeners.add(cb); }
  async testPush() { return { demo: true }; }
  // Profile & Trinkgeld gibt es nur mit Server
  async rpc() { throw new Error("Im Demo-Modus nicht verfügbar – dafür braucht es den Server."); }
  async listTips() { return []; }
  async listProfiles() { return []; }
  onTips() {}
  onProfiles() {}
  async notifyTip() { return { demo: true }; }
  async list() { return []; }
  onTable() {}
  async photo() { throw new Error("Fotos gibt es nur mit Server."); }
  async notifyRaw() { return { demo: true }; }
}

// ------------------------------------------------------------------ Supabase
class SupabaseBackend {
  constructor() {
    this.mode = "supabase";
    this.listeners = new Set();
    this.settingsListeners = new Set();
    this.statusListeners = new Set();
    this.tipListeners = new Set();
    this.profileListeners = new Set();
    this.status = "connecting";
    this.token = null; // Geraete-Token (verknuepftes Profil)
  }
  /** Sichere Server-Funktion aufrufen. Fehler behalten den Code (z. B. 28000 = Geraet nicht verknuepft) */
  async rpc(name, args = {}) {
    const { data, error } = await this.sb.rpc(name, args);
    if (error) {
      const e = new Error(error.message || "Serverfehler");
      e.code = error.code;
      throw e;
    }
    // "weiche" Fehler (z. B. falscher Code) kommen als { error } zurueck, damit der Versuch gezaehlt wird
    if (data && typeof data === "object" && !Array.isArray(data) && typeof data.error === "string" && Object.keys(data).length === 1) {
      const e = new Error(data.error);
      e.code = "soft";
      throw e;
    }
    return data;
  }
  async listTips() {
    return this._check(await this.sb.from("tips").select("*").order("created_at", { ascending: false }).limit(2000));
  }
  async listProfiles() {
    return this._check(await this.sb.from("profiles").select("*").order("created_at"));
  }
  onTips(cb) { this.tipListeners.add(cb); }
  onProfiles(cb) { this.profileListeners.add(cb); }
  /** Beliebige (lesbare) Tabelle laden */
  async list(table, orderCol = "id", asc = false, limit = 1000) {
    return this._check(await this.sb.from(table).select("*").order(orderCol, { ascending: asc }).limit(limit));
  }
  /** Alle Zeilen eines Zeitraums (seitenweise, ohne 1000er-Grenze) */
  async range(table, col, from, to) {
    const out = [];
    for (let i = 0; ; i += 1000) {
      const page = this._check(await this.sb.from(table).select("*").gte(col, from).lt(col, to).order(col).order("id").range(i, i + 999));
      out.push(...page);
      if (page.length < 1000) return out;
    }
  }
  onTable(cb) { (this.tableListeners ||= new Set()).add(cb); }
  /** Edge Function family-photo (signierte Upload-/Ansichts-Links) */
  async photo(body) {
    const { data, error } = await this.sb.functions.invoke("family-photo", { body: { ...body, token: this.token } });
    if (error) {
      let msg = error.message;
      try { msg = (await error.context.json()).error || msg; } catch {}
      throw new Error(msg);
    }
    return data;
  }
  async uploadPhoto(path, signedToken, blob) {
    const { error } = await this.sb.storage.from("delivery-photos").uploadToSignedUrl(path, signedToken, blob, { contentType: "image/jpeg" });
    if (error) throw new Error(error.message || "Upload fehlgeschlagen");
  }
  async notifyRaw(body) {
    try {
      const { data, error } = await this.sb.functions.invoke("send-push", { body });
      if (error) throw error;
      return data;
    } catch (e) {
      console.warn("Push-Versand fehlgeschlagen", e);
      return { error: String(e?.message || e) };
    }
  }
  async notifyTip(tip) {
    try {
      const { data, error } = await this.sb.functions.invoke("send-push", { body: { type: "tip", tipId: tip.id } });
      if (error) throw error;
      return data;
    } catch (e) {
      console.warn("Push-Versand fehlgeschlagen", e);
      return { error: String(e?.message || e) };
    }
  }
  _setStatus(s) {
    this.status = s;
    this.statusListeners.forEach((cb) => cb(s));
  }
  async init() {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    const c = cfg();
    // Unsichtbare Anmeldung: jedes Geraet bekommt ein anonymes Konto (bleibt gespeichert, erneuert sich selbst).
    // Damit trennt die Datenbank die Familien sicher (RLS). Kein Passwort, keine E-Mail.
    this.sb = createClient(c.supabaseUrl, c.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "lucky.auth" },
    });
    await this.ensureAuth();
    this._subscribe();
  }
  async ensureAuth() {
    try {
      const { data } = await this.sb.auth.getSession();
      let session = data?.session;
      if (!session) {
        const r = await this.sb.auth.signInAnonymously();
        if (r.error) throw r.error;
        session = r.data.session;
      }
      if (session?.access_token) this.sb.realtime.setAuth(session.access_token);
      this.authed = !!session;
    } catch (e) {
      console.warn("Anmeldung im Hintergrund fehlgeschlagen", e);
      this.authed = false;
    }
    return this.authed;
  }
  _subscribe() {
    if (this.channel) this.sb.removeChannel(this.channel);
    this._setStatus("connecting");
    this.channel = this.sb
      .channel("lucky-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, (p) => {
        if (p.new && p.new.id) this.listeners.forEach((cb) => cb(p.new));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "tips" }, (p) => {
        if (p.new && p.new.id) this.tipListeners.forEach((cb) => cb(p.new));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, (p) => {
        this.profileListeners.forEach((cb) => cb(p.new));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "points_ledger" }, (p) => this.tableListeners?.forEach((cb) => cb("points_ledger", p)))
      .on("postgres_changes", { event: "*", schema: "public", table: "rewards" }, (p) => this.tableListeners?.forEach((cb) => cb("rewards", p)))
      .on("postgres_changes", { event: "*", schema: "public", table: "vouchers" }, (p) => this.tableListeners?.forEach((cb) => cb("vouchers", p)))
      .on("postgres_changes", { event: "*", schema: "public", table: "recurring_orders" }, (p) => this.tableListeners?.forEach((cb) => cb("recurring_orders", p)))
      .on("postgres_changes", { event: "*", schema: "public", table: "weekly_reports" }, (p) => this.tableListeners?.forEach((cb) => cb("weekly_reports", p)))
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_messages" }, (p) => this.tableListeners?.forEach((cb) => cb("chat_messages", p)))
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_reads" }, (p) => this.tableListeners?.forEach((cb) => cb("chat_reads", p)))
      .on("postgres_changes", { event: "*", schema: "public", table: "menu_items" }, (p) => this.tableListeners?.forEach((cb) => cb("menu_items", p)))
      .on("postgres_changes", { event: "*", schema: "public", table: "menu_specials" }, (p) => this.tableListeners?.forEach((cb) => cb("menu_specials", p)))
      .on("postgres_changes", { event: "*", schema: "public", table: "recipes" }, (p) => this.tableListeners?.forEach((cb) => cb("recipes", p)))
      .on("postgres_changes", { event: "*", schema: "public", table: "family_notes" }, (p) => this.tableListeners?.forEach((cb) => cb("family_notes", p)))
      .on("postgres_changes", { event: "*", schema: "public", table: "app_settings" }, (p) => {
        if (p.new?.key === "family") this.settingsListeners.forEach((cb) => cb({ ...DEFAULT_SETTINGS, ...p.new.value }));
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") this._setStatus("live");
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") this._setStatus("offline");
      });
  }
  // Nach dem Aufwachen (z. B. iPhone-Sperrbildschirm) neu verbinden
  reconnect() {
    if (this.status !== "live") this._subscribe();
    this.listeners.forEach((cb) => cb(null, "reload"));
  }
  onStatus(cb) { this.statusListeners.add(cb); cb(this.status); }
  _check({ data, error }) {
    if (error) throw new Error(error.message || "Serverfehler");
    return data;
  }
  async listOrders() {
    return this._check(await this.sb.from("orders").select("*").order("id", { ascending: false }).limit(1000));
  }
  async createOrder(o) {
    return this._check(await this.sb.from("orders").insert(o).select().single());
  }
  async updateOrder(id, patch) {
    return this._check(await this.sb.from("orders").update(patch).eq("id", id).select().single());
  }
  onChange(cb) { this.listeners.add(cb); }
  async getSettings() {
    const data = this._check(await this.sb.from("app_settings").select("value").eq("key", "family").maybeSingle());
    // ohne Familie (noch nicht angemeldet) keine fremden Standard-Namen anzeigen
    return { ...DEFAULT_SETTINGS, names: [], ...(data?.value || {}) };
  }
  async saveSettings(s) {
    this._check(await this.sb.from("app_settings").update({ value: s, updated_at: new Date().toISOString() }).eq("key", "family"));
    return s;
  }
  onSettings(cb) { this.settingsListeners.add(cb); }
  async registerPush(sub, role, device) {
    if (this.token) {
      await this.rpc("register_push_device", { p_token: this.token, p_endpoint: sub.endpoint, p_p256dh: sub.keys.p256dh, p_auth: sub.keys.auth });
      return true;
    }
    this._check(await this.sb.rpc("register_push", {
      p_endpoint: sub.endpoint, p_p256dh: sub.keys.p256dh, p_auth: sub.keys.auth, p_role: role, p_device: device,
    }));
    return true;
  }
  async unregisterPush(endpoint) {
    this._check(await this.sb.rpc("unregister_push", { p_endpoint: endpoint }));
    return true;
  }
  async pushDevices() {
    return this._check(await this.sb.rpc("push_devices"));
  }
  async notify(type, order) {
    try {
      const { data, error } = await this.sb.functions.invoke("send-push", { body: { type, orderId: order.id } });
      if (error) throw error;
      return data;
    } catch (e) {
      console.warn("Push-Versand fehlgeschlagen", e);
      return { error: String(e?.message || e) };
    }
  }
  onNotify() {}
  async testPush(endpoint) {
    const { data, error } = await this.sb.functions.invoke("send-push", { body: { type: "test", endpoint } });
    if (error) {
      let msg = error.message;
      try { msg = (await error.context.json()).error || msg; } catch {}
      throw new Error(msg);
    }
    return data;
  }
}

export function createBackend() {
  return isDemo() ? new DemoBackend() : new SupabaseBackend();
}
