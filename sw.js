// Lucky Industries Lieferservice – Service Worker (Offline-Cache + Web Push)
const CACHE = "lucky-v6.0.0";
const ASSETS = [
  "./", "./index.html", "./styles.css", "./config.js", "./manifest.webmanifest",
  "./js/app.js", "./js/data.js", "./js/catalog.js", "./js/effects.js", "./js/push.js", "./js/stats.js", "./js/messages.js", "./js/tips.js", "./js/v3.js", "./js/logic.js", "./js/themes.js", "./js/v4.js", "./js/v5.js", "./js/v6.js", "./js/v7.js", "./js/v8.js", "./js/v9.js", "./js/pdf.js",
  "./icons/logo.svg", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/badge-72.png", "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Supabase-API nie cachen
  if (url.hostname.endsWith("supabase.co") || url.hostname.endsWith("supabase.in")) return;
  if (url.origin === location.origin) {
    // Netzwerk zuerst (immer aktuell), offline aus dem Cache
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("./index.html")))
    );
  } else if (url.hostname === "cdn.jsdelivr.net") {
    // Bibliotheken: Cache zuerst
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }))
    );
  }
});

self.addEventListener("push", (e) => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch { p = { title: "Lucky Industries", body: e.data?.text() || "" }; }
  const title = p.title || "Lucky Industries";
  const opts = {
    body: p.body || "",
    icon: "./icons/icon-192.png",
    badge: "./icons/badge-72.png",
    tag: p.tag || "lucky",
    renotify: true,
    requireInteraction: !!p.requireInteraction,
    vibrate: p.priority === "sofort" ? [500, 120, 500, 120, 500, 120, 900] : [120, 60, 120],
    actions: Array.isArray(p.actions) ? p.actions.slice(0, 2) : [],
    timestamp: Date.now(),
    data: { url: p.url || "./", orderId: p.orderId, type: p.type },
  };
  e.waitUntil((async () => {
    // Mehrere gleichartige Ereignisse zu EINER Nachricht zusammenfassen ("3 neue Auftraege")
    let showTitle = title;
    if (p.group && p.priority !== "sofort") {
      const tag = "grp-" + p.group;
      const old = (await self.registration.getNotifications({ tag }))[0];
      const items = [...(old?.data?.items || []), { title, body: p.body || "", url: p.url, orderId: p.orderId }].slice(-20);
      opts.tag = tag;
      opts.data = { ...opts.data, items };
      if (items.length > 1) {
        const n = items.length;
        showTitle = { new: `🛎️ ${n} neue Aufträge`, delivered: `✅ ${n} Lieferungen sind da – jetzt bewerten`, chat: `💬 ${n} neue Nachrichten`, tip: `💰 ${n}× Trinkgeld bekommen`, reminder: `⏰ ${n} Erinnerungen` }[p.group] || `${n} Neuigkeiten`;
        opts.body = items.slice(-5).map((i) => "• " + (i.body.split(" – ")[0] || i.title)).join("\n");
        opts.data.url = p.group === "chat" ? "./?tab=chat" : "./";
        opts.data.orderId = null;
        opts.actions = [];
      }
    }
    await self.registration.showNotification(showTitle, opts);
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    clients.forEach((c) => c.postMessage({ type: "push", payload: p }));
    if (p.type === "new" && self.navigator.setAppBadge) {
      const list = await self.registration.getNotifications();
      self.navigator.setAppBadge(list.length).catch(() => {});
    }
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const accept = e.action === "accept" && e.notification.data?.orderId;
  const target = new URL(accept ? `./?accept=${e.notification.data.orderId}` : e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of clients) {
      if (c.url.startsWith(self.registration.scope)) {
        await c.focus();
        c.postMessage(accept ? { type: "accept", orderId: e.notification.data.orderId } : { type: "open-order", orderId: e.notification.data?.orderId, url: e.notification.data?.url });
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
