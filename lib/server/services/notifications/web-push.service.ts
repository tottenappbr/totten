// lib/server/services/notifications/web-push.service.ts
// Implementação Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID ES256)
// usando exclusivamente Web Crypto API + fetch para compatibilidade total
// com Cloudflare Workers (@opennextjs/cloudflare) e Node.js.

import { prisma } from "@/lib/prisma";
import type { PushSubscriptionItem } from "@/app/actions/push";

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  icon?: string;
  badge?: string;
  tag?: string;
}

const DEFAULT_VAPID_SUBJECT =
  process.env.VAPID_SUBJECT || "mailto:tottenappbr@gmail.com";

function getVapidKeys(): { publicKey: string; privateKey: string } | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey };
}

export function isWebPushConfigured(): boolean {
  return getVapidKeys() !== null;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const normalized = base64Url.trim().replace(/-/g, "+").replace(/_/g, "/");
  const padding = "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(normalized + padding);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const totalLength = arrays.reduce((acc, arr) => acc + arr.length, 0);
  const buffer = new ArrayBuffer(totalLength);
  const result = new Uint8Array(buffer);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.length;
  }
  return result;
}

async function hkdfExpand(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey(
    "raw",
    ikm,
    { name: "HKDF" },
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt,
      info,
    },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/**
 * Gera o cabeçalho Authorization VAPID (RFC 8292) assinado com ES256.
 */
export async function buildVapidAuthorizationHeader(
  endpoint: string,
  publicKeyB64: string,
  privateKeyB64: string,
  subject: string = DEFAULT_VAPID_SUBJECT,
): Promise<string> {
  const pubBytes = base64UrlToBytes(publicKeyB64);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error("Chave pública VAPID inválida (esperado ponto P-256 não comprimido de 65 bytes).");
  }

  const x = bytesToBase64Url(pubBytes.slice(1, 33));
  const y = bytesToBase64Url(pubBytes.slice(33, 65));

  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x,
    y,
    d: privateKeyB64.trim(),
    ext: true,
    key_ops: ["sign"],
  };

  const signingKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const encoder = new TextEncoder();
  const origin = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;

  const headerB64 = bytesToBase64Url(
    encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const payloadB64 = bytesToBase64Url(
    encoder.encode(
      JSON.stringify({
        aud: origin,
        exp,
        sub: subject,
      }),
    ),
  );

  const signingInput = encoder.encode(`${headerB64}.${payloadB64}`);
  const signatureBuffer = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    signingKey,
    signingInput,
  );
  const signatureB64 = bytesToBase64Url(new Uint8Array(signatureBuffer));

  return `vapid t=${headerB64}.${payloadB64}.${signatureB64}, k=${publicKeyB64.trim()}`;
}

/**
 * Criptografa o payload JSON no formato RFC 8291 / Content-Encoding: aes128gcm.
 */
export async function encryptWebPushPayload(
  payloadText: string,
  p256dhB64: string,
  authB64: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder();
  const uaPublicBytes = base64UrlToBytes(p256dhB64);
  const authSecretBytes = base64UrlToBytes(authB64);

  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error("Chave p256dh do navegador inválida.");
  }

  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    uaPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  const asKeyPair = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;

  const asPublicRaw = await crypto.subtle.exportKey("raw", asKeyPair.publicKey);
  const asPublicBytes = new Uint8Array(asPublicRaw);

  const sharedSecretBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: uaPublicKey },
    asKeyPair.privateKey,
    256,
  );
  const sharedSecretBytes = new Uint8Array(sharedSecretBits);

  // RFC 8291 Section 3.3: IKM = HKDF(salt=auth_secret, ikm=ecdh_secret, info="WebPush: info\0" || ua_public || as_public, 32)
  const keyInfo = concatBytes(
    encoder.encode("WebPush: info\0"),
    uaPublicBytes,
    asPublicBytes,
  );
  const ikm = await hkdfExpand(authSecretBytes, sharedSecretBytes, keyInfo, 32);

  // RFC 8188 Section 2: salt(16) aleatório + CEK(16) + nonce(12)
  const saltBuffer = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuffer);
  crypto.getRandomValues(salt);

  const cek = await hkdfExpand(
    salt,
    ikm,
    concatBytes(encoder.encode("Content-Encoding: aes128gcm\0")),
    16,
  );
  const nonce = await hkdfExpand(
    salt,
    ikm,
    concatBytes(encoder.encode("Content-Encoding: nonce\0")),
    12,
  );

  const contentKey = await crypto.subtle.importKey(
    "raw",
    cek,
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );

  // Delimitador de último registro (0x02) conforme RFC 8188
  const paddedPlaintext = concatBytes(
    encoder.encode(payloadText),
    new Uint8Array([0x02]),
  );

  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, tagLength: 128 },
    contentKey,
    paddedPlaintext,
  );
  const ciphertext = new Uint8Array(ciphertextBuffer);

  // Cabeçalho aes128gcm: salt(16) || rs(4 big-endian = 4096) || idlen(1 = 65) || asPublic(65)
  const rsBuffer = new ArrayBuffer(4);
  new DataView(rsBuffer).setUint32(0, 4096, false);
  const rsBytes = new Uint8Array(rsBuffer);
  const idlenBytes = new Uint8Array([asPublicBytes.length]);

  return concatBytes(salt, rsBytes, idlenBytes, asPublicBytes, ciphertext);
}

/**
 * Envia uma notificação Web Push para uma única subscrição de dispositivo.
 */
export async function sendWebPushNotification(
  subscription: PushSubscriptionItem,
  payload: WebPushPayload,
): Promise<{
  ok: boolean;
  expired?: boolean;
  status?: number;
  error?: string;
}> {
  const keys = getVapidKeys();
  if (!keys) {
    return { ok: false, error: "VAPID_NOT_CONFIGURED" };
  }

  if (
    !subscription?.endpoint ||
    !subscription?.keys?.p256dh ||
    !subscription?.keys?.auth
  ) {
    return { ok: false, expired: true, error: "INVALID_SUBSCRIPTION" };
  }

  try {
    const bodyObject = {
      title: payload.title,
      body: payload.body,
      url: payload.url || "/admin/dashboard",
      icon: payload.icon || "/android-chrome-192x192.png",
      badge: payload.badge || "/favicon-32x32.png",
      tag: payload.tag || "totten-push-notification",
    };

    const [authorization, encryptedBody] = await Promise.all([
      buildVapidAuthorizationHeader(
        subscription.endpoint,
        keys.publicKey,
        keys.privateKey,
      ),
      encryptWebPushPayload(
        JSON.stringify(bodyObject),
        subscription.keys.p256dh,
        subscription.keys.auth,
      ),
    ]);

    const res = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "normal",
      },
      body: encryptedBody,
    });

    if (res.ok) {
      return { ok: true, status: res.status };
    }

    if (res.status === 404 || res.status === 410) {
      return { ok: false, expired: true, status: res.status };
    }

    const errText = await res.text().catch(() => "");
    return {
      ok: false,
      expired: false,
      status: res.status,
      error: errText || `HTTP_${res.status}`,
    };
  } catch (err: any) {
    console.warn("[WEB_PUSH] Falha ao enviar notificação:", err?.message || err);
    return {
      ok: false,
      expired: false,
      error: err?.message || "NETWORK_ERROR",
    };
  }
}

async function dispatchToAdminRecord(
  adminRecord: { id: string; dashboard_layout: unknown },
  payload: WebPushPayload,
): Promise<{ sent: number; failed: number; removed: number }> {
  const layout =
    adminRecord.dashboard_layout &&
    typeof adminRecord.dashboard_layout === "object" &&
    !Array.isArray(adminRecord.dashboard_layout)
      ? (adminRecord.dashboard_layout as Record<string, any>)
      : {};

  const subscriptions: PushSubscriptionItem[] = Array.isArray(
    layout.push_subscriptions,
  )
    ? layout.push_subscriptions
    : [];

  if (subscriptions.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const results = await Promise.allSettled(
    subscriptions.map((sub) => sendWebPushNotification(sub, payload)),
  );

  let sent = 0;
  let failed = 0;
  const expiredEndpoints = new Set<string>();

  results.forEach((result, idx) => {
    const sub = subscriptions[idx];
    if (result.status === "fulfilled" && result.value.ok) {
      sent += 1;
    } else if (result.status === "fulfilled" && result.value.expired) {
      expiredEndpoints.add(sub.endpoint);
    } else {
      failed += 1;
    }
  });

  if (expiredEndpoints.size > 0) {
    const freshAdmin = await prisma.admin.findUnique({
      where: { id: adminRecord.id },
      select: { dashboard_layout: true },
    });
    const freshLayout =
      freshAdmin?.dashboard_layout &&
      typeof freshAdmin.dashboard_layout === "object" &&
      !Array.isArray(freshAdmin.dashboard_layout)
        ? (freshAdmin.dashboard_layout as Record<string, any>)
        : {};
    const freshSubs: PushSubscriptionItem[] = Array.isArray(
      freshLayout.push_subscriptions,
    )
      ? freshLayout.push_subscriptions
      : [];

    const cleanedSubs = freshSubs.filter(
      (s) => !expiredEndpoints.has(s.endpoint),
    );

    await prisma.admin
      .update({
        where: { id: adminRecord.id },
        data: {
          dashboard_layout: {
            ...freshLayout,
            push_subscriptions: cleanedSubs,
          } as any,
        },
      })
      .catch((err) =>
        console.warn("[WEB_PUSH] Falha ao limpar subscrições expiradas:", err),
      );
  }

  return { sent, failed, removed: expiredEndpoints.size };
}

/**
 * Envia Web Push para todos os administradores ativos de uma organização.
 */
export async function sendPushToOrganizationAdmins(
  organizationId: string,
  payload: WebPushPayload,
): Promise<{ sent: number; failed: number; removed: number }> {
  if (!isWebPushConfigured()) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  try {
    const admins = await prisma.admin.findMany({
      where: {
        active: true,
        organizations: { some: { id: organizationId } },
      },
      select: {
        id: true,
        dashboard_layout: true,
      },
    });

    let sent = 0;
    let failed = 0;
    let removed = 0;

    for (const admin of admins) {
      const res = await dispatchToAdminRecord(admin, payload);
      sent += res.sent;
      failed += res.failed;
      removed += res.removed;
    }

    return { sent, failed, removed };
  } catch (err) {
    console.warn("[WEB_PUSH] Erro ao disparar para organização:", organizationId, err);
    return { sent: 0, failed: 0, removed: 0 };
  }
}

/**
 * Envia Web Push para os dispositivos cadastrados de um administrador específico.
 */
export async function sendPushToAdmin(
  adminId: string,
  payload: WebPushPayload,
): Promise<{ sent: number; failed: number; removed: number }> {
  if (!isWebPushConfigured()) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  try {
    const admin = await prisma.admin.findUnique({
      where: { id: adminId },
      select: {
        id: true,
        dashboard_layout: true,
      },
    });

    if (!admin) {
      return { sent: 0, failed: 0, removed: 0 };
    }

    return await dispatchToAdminRecord(admin, payload);
  } catch (err) {
    console.warn("[WEB_PUSH] Erro ao disparar para admin:", adminId, err);
    return { sent: 0, failed: 0, removed: 0 };
  }
}
