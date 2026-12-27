// lib/client/push-client.ts
"use client";

import {
  getVapidPublicKeyAction,
  savePushSubscriptionAction,
} from "@/app/actions/push";

async function resolveVapidPublicKey(override?: string): Promise<string | null> {
  const fromOverride = override?.trim();
  if (fromOverride) return fromOverride;

  const fromEnv = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  if (fromEnv) return fromEnv;

  try {
    const res = await getVapidPublicKeyAction();
    return res.publicKey?.trim() || null;
  } catch (err) {
    console.warn("[Push] Falha ao buscar chave VAPID pública do servidor:", err);
    return null;
  }
}

/**
 * Converte a chave pública VAPID (base64url) para Uint8Array aceito pelo pushManager.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export interface BrowserPushSubscribeResult {
  ok: boolean;
  subscription?: PushSubscriptionJSON;
  permission?: NotificationPermission;
  error?: string;
}

/**
 * Verifica se o navegador/aparelho suporta Notificações e Service Worker.
 */
export function isBrowserPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator
  );
}

/**
 * Solicita permissão ao usuário, registra o Service Worker e inscreve o dispositivo
 * no pushManager usando NEXT_PUBLIC_VAPID_PUBLIC_KEY.
 */
export async function subscribeBrowserToPush(): Promise<BrowserPushSubscribeResult> {
  if (!isBrowserPushSupported()) {
    return {
      ok: false,
      error: "UNSUPPORTED",
    };
  }

  let registration = await navigator.serviceWorker.getRegistration();
  if (!registration) {
    try {
      registration = await navigator.serviceWorker.register("/sw.js");
    } catch (err) {
      console.warn("[Push] Não foi possível registrar /sw.js:", err);
    }
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return {
      ok: false,
      permission,
      error: permission === "denied" ? "PERMISSION_DENIED" : "PERMISSION_DISMISSED",
    };
  }

  const vapidPublicKey = await resolveVapidPublicKey();

  try {
    const swReady = await navigator.serviceWorker.ready;
    if (!("pushManager" in swReady)) {
      return {
        ok: true,
        permission: "granted",
        error: "PUSH_MANAGER_UNAVAILABLE",
      };
    }

    let sub = await swReady.pushManager.getSubscription();

    if (!sub && vapidPublicKey) {
      const appServerKey = urlBase64ToUint8Array(
        vapidPublicKey,
      ) as unknown as BufferSource;
      sub = await swReady.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey,
      });
    }

    if (sub) {
      return {
        ok: true,
        subscription: sub.toJSON(),
        permission: "granted",
      };
    }

    return {
      ok: true,
      permission: "granted",
      error: vapidPublicKey ? "SUBSCRIBE_FAILED" : "VAPID_NOT_CONFIGURED",
    };
  } catch (err: any) {
    console.warn("[Push] Erro ao inscrever no pushManager:", err);
    return {
      ok: false,
      permission: "granted",
      error: err?.message || "SUBSCRIBE_ERROR",
    };
  }
}

/**
 * Se a permissão já estiver concedida e houver chave VAPID configurada,
 * garante silenciosamente que o dispositivo tenha subscrição salva no servidor.
 */
export async function syncExistingPushSubscription(): Promise<boolean> {
  if (!isBrowserPushSupported()) return false;
  if (Notification.permission !== "granted") return false;

  const vapidPublicKey = await resolveVapidPublicKey();
  if (!vapidPublicKey) return false;

  try {
    let registration = await navigator.serviceWorker.getRegistration();
    if (!registration) {
      registration = await navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    const swReady = await navigator.serviceWorker.ready;
    if (!("pushManager" in swReady)) return false;

    let sub = await swReady.pushManager.getSubscription();
    if (!sub) {
      const appServerKey = urlBase64ToUint8Array(
        vapidPublicKey,
      ) as unknown as BufferSource;
      sub = await swReady.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey,
      });
    }

    if (!sub) return false;
    const json = sub.toJSON();
    if (!json.endpoint) return false;

    const res = await savePushSubscriptionAction({
      endpoint: json.endpoint,
      keys: {
        p256dh: json.keys?.p256dh,
        auth: json.keys?.auth,
      },
      userAgent: navigator.userAgent,
    });
    return res.success;
  } catch (err) {
    console.warn("[Push] Sync silencioso falhou:", err);
    return false;
  }
}

/**
 * Cancela a subscrição push do dispositivo atual no navegador.
 */
export async function unsubscribeBrowserFromPush(): Promise<{
  ok: boolean;
  endpoint?: string;
}> {
  if (!isBrowserPushSupported()) {
    return { ok: false };
  }

  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const sub = await registration?.pushManager?.getSubscription();
    if (!sub) {
      return { ok: true };
    }
    const endpoint = sub.endpoint;
    await sub.unsubscribe();
    return { ok: true, endpoint };
  } catch (err) {
    console.warn("[Push] Erro ao cancelar subscrição:", err);
    return { ok: false };
  }
}
