// Web Push: Plattform-Erkennung, Erlaubnis, Abo verwalten
export const platform = (() => {
  const ua = navigator.userAgent;
  const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const iosVersion = (() => { const m = ua.match(/OS (\d+)_(\d+)/); return m ? parseFloat(`${m[1]}.${m[2]}`) : null; })();
  return {
    iOS,
    standalone,
    iosVersion,
    android: /Android/.test(ua),
    edge: /Edg\//.test(ua),
    safari: /Safari/.test(ua) && !/Chrome|CriOS|FxiOS|EdgiOS/.test(ua),
    pushCapable: "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
    // iPhone: Push nur als installierte Home-Bildschirm-App (iOS 16.4+)
    needsInstallForPush: iOS && !standalone,
  };
})();

function urlB64ToUint8Array(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function permission() {
  return "Notification" in window ? Notification.permission : "unsupported";
}

export async function registerSW() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("./sw.js", { scope: "./" });
  } catch (e) {
    console.warn("Service Worker fehlgeschlagen", e);
    return null;
  }
}

export async function currentSubscription() {
  if (!platform.pushCapable) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

/** Fragt die Erlaubnis an und meldet das Geraet beim Server an. Muss durch einen Tipp ausgeloest werden. */
export async function enablePush(backend, role, device) {
  if (!platform.pushCapable) {
    throw new Error(platform.needsInstallForPush
      ? "Auf dem iPhone geht das nur in der installierten App (Teilen → Zum Home-Bildschirm)."
      : "Dieser Browser unterstützt keine Push-Benachrichtigungen.");
  }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Benachrichtigungen wurden nicht erlaubt.");
  const vapid = window.LUCKY_CONFIG?.vapidPublicKey;
  if (backend.mode === "demo" || !vapid) return { local: true };
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // Abo mit anderem Schluessel? Dann neu abonnieren
  if (sub) {
    const key = sub.options?.applicationServerKey;
    if (key) {
      const cur = btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      if (cur !== vapid) { await sub.unsubscribe(); sub = null; }
    }
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(vapid) });
  }
  await backend.registerPush(sub.toJSON(), role, device);
  localStorage.setItem("lucky.pushEndpoint", sub.endpoint);
  return { sub };
}

/** Beim Start: bestehendes Abo mit aktueller Rolle auffrischen */
export async function refreshPush(backend, role, device) {
  if (backend.mode === "demo" || permission() !== "granted") return false;
  try {
    const sub = await currentSubscription();
    if (!sub) return false;
    await backend.registerPush(sub.toJSON(), role, device);
    return true;
  } catch (e) {
    console.warn(e);
    return false;
  }
}

export async function disablePush(backend) {
  const sub = await currentSubscription();
  if (sub) {
    try { await backend.unregisterPush(sub.endpoint); } catch {}
    await sub.unsubscribe();
  }
  localStorage.removeItem("lucky.pushEndpoint");
}

/** Lokale Benachrichtigung (Demo-Modus / Test) ueber den Service Worker */
export async function localNotify(title, body, tag = "lucky") {
  if (permission() !== "granted") return false;
  const reg = await navigator.serviceWorker?.ready;
  if (!reg) return false;
  await reg.showNotification(title, { body, tag, icon: "./icons/icon-192.png", badge: "./icons/badge-72.png", data: { url: "./" } });
  return true;
}
