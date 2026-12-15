import { apiFetch } from "@/lib/api";

export interface VapidPublicKeyResponse {
  enabled: boolean;
  public_key: string | null;
  subscribed_count: number;
}

export interface PushStatusSummary {
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  serverEnabled: boolean;
  subscribed: boolean;
  subscribedCount: number;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isWebPushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function getBrowserNotificationPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  return reg;
}

async function saveSubscriptionToBackend(sub: PushSubscription): Promise<void> {
  const json = sub.toJSON();
  const endpoint = sub.endpoint || json.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!endpoint || !p256dh || !auth) {
    throw new Error("Kunci langganan notifikasi browser tidak lengkap.");
  }
  await apiFetch(
    "/api/v1/notifications/subscribe",
    {
      method: "POST",
      body: JSON.stringify({
        endpoint,
        keys: { p256dh, auth },
      }),
    },
    true
  );
}

export async function getWebPushStatus(): Promise<PushStatusSummary> {
  const supported = isWebPushSupported();
  const permission = getBrowserNotificationPermission();
  if (!supported) {
    return {
      supported: false,
      permission,
      serverEnabled: false,
      subscribed: false,
      subscribedCount: 0,
    };
  }

  try {
    const serverMeta = await apiFetch<VapidPublicKeyResponse>(
      "/api/v1/notifications/vapid-public-key",
      {},
      true
    );
    const reg = await navigator.serviceWorker.getRegistration("/");
    const existingSub = reg ? await reg.pushManager.getSubscription() : null;
    return {
      supported: true,
      permission,
      serverEnabled: serverMeta.enabled,
      subscribed: Boolean(existingSub && permission === "granted"),
      subscribedCount: serverMeta.subscribed_count || 0,
    };
  } catch {
    return {
      supported: true,
      permission,
      serverEnabled: false,
      subscribed: false,
      subscribedCount: 0,
    };
  }
}

export async function enableAndSubscribeWebPush(): Promise<{
  ok: boolean;
  permission: NotificationPermission | "unsupported";
  message: string;
}> {
  if (!isWebPushSupported()) {
    return {
      ok: false,
      permission: "unsupported",
      message: "Browser atau perangkat ini belum mendukung notifikasi push langsung.",
    };
  }

  let perm: NotificationPermission = Notification.permission;
  if (perm === "default") {
    perm = await Notification.requestPermission();
  }

  if (perm !== "granted") {
    return {
      ok: false,
      permission: perm,
      message:
        perm === "denied"
          ? "Izin notifikasi diblokir browser. Buka pengaturan ikon gembok di bilah alamat untuk mengizinkannya."
          : "Izin notifikasi belum diberikan.",
    };
  }

  const vapid = await apiFetch<VapidPublicKeyResponse>(
    "/api/v1/notifications/vapid-public-key",
    {},
    true
  );
  if (!vapid.enabled || !vapid.public_key) {
    return {
      ok: false,
      permission: perm,
      message: "Layanan notifikasi belum siap di server.",
    };
  }

  const reg = await registerPushServiceWorker();
  let sub = await reg.pushManager.getSubscription();
  const expectedKey = urlBase64ToUint8Array(vapid.public_key);

  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKey,
    });
  }

  try {
    await saveSubscriptionToBackend(sub);
  } catch {
    // Re-subscribe cleanly if VAPID key changed on server
    await sub.unsubscribe().catch(() => {});
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKey,
    });
    await saveSubscriptionToBackend(sub);
  }

  return {
    ok: true,
    permission: perm,
    message: "Notifikasi langsung browser berhasil diaktifkan.",
  };
}

export async function syncExistingPushSubscription(): Promise<void> {
  if (!isWebPushSupported()) return;
  if (Notification.permission !== "granted") return;
  try {
    const vapid = await apiFetch<VapidPublicKeyResponse>(
      "/api/v1/notifications/vapid-public-key",
      {},
      true
    );
    if (!vapid.enabled || !vapid.public_key) return;
    const reg = await registerPushServiceWorker();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.public_key),
      });
    }
    await saveSubscriptionToBackend(sub);
  } catch {
    // Non-fatal silent background sync
  }
}

export async function unsubscribeWebPush(): Promise<void> {
  if (!isWebPushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  const endpoint = sub?.endpoint ?? null;
  if (sub) {
    await sub.unsubscribe().catch(() => {});
  }
  await apiFetch(
    "/api/v1/notifications/subscribe",
    {
      method: "DELETE",
      body: JSON.stringify({ endpoint }),
    },
    true
  );
}

export async function sendTestWebPush(): Promise<{ sent: number; message: string }> {
  return apiFetch<{ sent: number; message: string }>(
    "/api/v1/notifications/test",
    { method: "POST" },
    true
  );
}
