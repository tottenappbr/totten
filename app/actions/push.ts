// app/actions/push.ts
"use server";

import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  isWebPushConfigured,
  sendPushToAdmin,
} from "@/lib/server/services/notifications/web-push.service";

export interface PushSubscriptionItem {
  endpoint: string;
  expirationTime?: number | null;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
  userAgent?: string;
  updatedAt: string;
}

/**
 * Salva ou atualiza a subscrição de Notificação Push (Web/PWA) do dispositivo do usuário.
 * Armazena no campo JSON do Admin para persistência segura sem risco de quebra de banco.
 */
export async function savePushSubscriptionAction(subscription: {
  endpoint: string;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
  userAgent?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const admin = await requireAuth();

    if (!subscription || !subscription.endpoint) {
      return { success: false, error: "Subscrição inválida." };
    }

    const currentAdmin = await prisma.admin.findUnique({
      where: { id: admin.id },
      select: { dashboard_layout: true },
    });

    const currentLayout =
      currentAdmin?.dashboard_layout &&
      typeof currentAdmin.dashboard_layout === "object" &&
      !Array.isArray(currentAdmin.dashboard_layout)
        ? (currentAdmin.dashboard_layout as Record<string, any>)
        : {};

    const existingSubscriptions: PushSubscriptionItem[] = Array.isArray(
      currentLayout.push_subscriptions,
    )
      ? currentLayout.push_subscriptions
      : [];

    // Remove subscription existente com o mesmo endpoint se houver
    const filtered = existingSubscriptions.filter(
      (s) => s.endpoint !== subscription.endpoint,
    );

    filtered.push({
      endpoint: subscription.endpoint,
      keys: subscription.keys,
      userAgent: subscription.userAgent || "",
      updatedAt: new Date().toISOString(),
    });

    // Mantém no máximo os 10 dispositivos mais recentes por segurança
    const trimmed = filtered.slice(-10);

    await prisma.admin.update({
      where: { id: admin.id },
      data: {
        dashboard_layout: {
          ...currentLayout,
          push_subscriptions: trimmed,
        } as any,
      },
    });

    return { success: true };
  } catch (error: any) {
    console.error("[savePushSubscriptionAction] Erro ao salvar subscrição push:", error);
    return { success: false, error: error?.message || "Erro ao salvar subscrição." };
  }
}

/**
 * Remove uma subscrição Push pelo endpoint (quando o usuário desativa o aparelho).
 */
export async function removePushSubscriptionAction(
  endpoint: string,
): Promise<{ success: boolean }> {
  try {
    const admin = await requireAuth();

    const currentAdmin = await prisma.admin.findUnique({
      where: { id: admin.id },
      select: { dashboard_layout: true },
    });

    const currentLayout =
      currentAdmin?.dashboard_layout &&
      typeof currentAdmin.dashboard_layout === "object" &&
      !Array.isArray(currentAdmin.dashboard_layout)
        ? (currentAdmin.dashboard_layout as Record<string, any>)
        : {};

    const existingSubscriptions: PushSubscriptionItem[] = Array.isArray(
      currentLayout.push_subscriptions,
    )
      ? currentLayout.push_subscriptions
      : [];

    const updated = existingSubscriptions.filter((s) => s.endpoint !== endpoint);

    await prisma.admin.update({
      where: { id: admin.id },
      data: {
        dashboard_layout: {
          ...currentLayout,
          push_subscriptions: updated,
        } as any,
      },
    });

    return { success: true };
  } catch (error) {
    console.error("[removePushSubscriptionAction] Erro:", error);
    return { success: false };
  }
}

/**
 * Retorna a chave pública VAPID a partir do runtime do servidor.
 * Permite que a chave funcione mesmo quando configurada apenas como
 * Segredo de Runtime no Cloudflare Workers (sem existir no build).
 */
export async function getVapidPublicKeyAction(): Promise<{
  success: boolean;
  publicKey: string | null;
}> {
  try {
    await requireAuth();
    return {
      success: true,
      publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null,
    };
  } catch (error) {
    console.error("[getVapidPublicKeyAction] Erro:", error);
    return {
      success: false,
      publicKey: null,
    };
  }
}

/**
 * Retorna se o servidor possui chaves VAPID configuradas e quantos aparelhos
 * o administrador logado possui inscritos para Push.
 */
export async function getPushStatusAction(): Promise<{
  success: boolean;
  configured: boolean;
  deviceCount: number;
  publicKey: string | null;
}> {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null;

  try {
    const admin = await requireAuth();
    const currentAdmin = await prisma.admin.findUnique({
      where: { id: admin.id },
      select: { dashboard_layout: true },
    });

    const currentLayout =
      currentAdmin?.dashboard_layout &&
      typeof currentAdmin.dashboard_layout === "object" &&
      !Array.isArray(currentAdmin.dashboard_layout)
        ? (currentAdmin.dashboard_layout as Record<string, any>)
        : {};

    const existingSubscriptions: PushSubscriptionItem[] = Array.isArray(
      currentLayout.push_subscriptions,
    )
      ? currentLayout.push_subscriptions
      : [];

    return {
      success: true,
      configured: isWebPushConfigured(),
      deviceCount: existingSubscriptions.length,
      publicKey,
    };
  } catch (error) {
    console.error("[getPushStatusAction] Erro:", error);
    return {
      success: false,
      configured: isWebPushConfigured(),
      deviceCount: 0,
      publicKey,
    };
  }
}

/**
 * Dispara uma notificação Push real de teste para todos os dispositivos do admin logado.
 */
export async function sendTestPushAction(): Promise<{
  success: boolean;
  sent?: number;
  error?: string;
}> {
  try {
    const admin = await requireAuth();

    if (!isWebPushConfigured()) {
      return {
        success: false,
        error: "Chaves VAPID não configuradas no servidor.",
      };
    }

    const res = await sendPushToAdmin(admin.id, {
      title: "Teste de Notificação Totten",
      body: "Tudo certo! Seu aparelho receberá avisos de vencimento de planos e check-ins.",
      url: "/admin/packages",
      tag: "totten-test-push",
    });

    if (res.sent === 0) {
      return {
        success: false,
        sent: 0,
        error:
          "Nenhum aparelho ativo recebeu o teste. Ative as notificações neste dispositivo e tente novamente.",
      };
    }

    return { success: true, sent: res.sent };
  } catch (error: any) {
    console.error("[sendTestPushAction] Erro:", error);
    return {
      success: false,
      error: error?.message || "Erro ao enviar notificação de teste.",
    };
  }
}
