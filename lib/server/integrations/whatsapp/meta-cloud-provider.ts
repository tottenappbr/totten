import { prisma } from "@/lib/prisma";
import { getOrganizationEntitlements } from "@/lib/server/services/subscription/entitlements";
import { sanitizeWhatsAppNumber } from "@/lib/whatsapp-utils";
import {
  buildMetaTemplateBodyParams,
  META_GRAPH_API_VERSION,
  META_TEMPLATE_CATALOG,
} from "./meta-templates";
import {
  mergeWhatsAppAutomationConfig,
  type WhatsAppAutomationConfig,
  type WhatsAppAutomationEventKey,
  type WhatsAppProvider,
  type WhatsAppSendPayload,
  type WhatsAppSendResult,
} from "./types";

export interface MetaWhatsAppEnvConfig {
  accessToken: string;
  phoneNumberId: string;
  apiVersion: string;
  verifyToken: string;
  appSecret: string;
}

export function getMetaWhatsAppConfig(): MetaWhatsAppEnvConfig {
  return {
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN?.trim() || "",
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || "",
    apiVersion: META_GRAPH_API_VERSION,
    verifyToken: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim() || "",
    appSecret: process.env.WHATSAPP_APP_SECRET?.trim() || "",
  };
}

export function isMetaWhatsAppPlatformConfigured(): boolean {
  const cfg = getMetaWhatsAppConfig();
  return Boolean(cfg.accessToken && cfg.phoneNumberId);
}

/**
 * Gera variações com e sem o 9º dígito para números brasileiros (DDI 55),
 * já que webhooks da Meta podem entregar números celulares no formato legado de 12 dígitos.
 */
export function buildBrazilPhoneVariants(phone: string | null | undefined): string[] {
  const normalized = sanitizeWhatsAppNumber(phone);
  if (!normalized) return [];

  const variants = new Set<string>([normalized]);
  if (normalized.startsWith("55")) {
    if (normalized.length === 13 && normalized[4] === "9") {
      // 55 + DDD (2) + 9 + 8 dígitos -> também inclui sem o 9
      variants.add(`${normalized.slice(0, 4)}${normalized.slice(5)}`);
    } else if (normalized.length === 12) {
      // 55 + DDD (2) + 8 dígitos -> também inclui com o 9
      variants.add(`${normalized.slice(0, 4)}9${normalized.slice(4)}`);
    }
  }
  return Array.from(variants);
}

export async function postToMetaWhatsAppApi(
  body: Record<string, unknown>
): Promise<{ ok: boolean; messageId?: string; error?: string; status?: number }> {
  const cfg = getMetaWhatsAppConfig();
  if (!cfg.accessToken || !cfg.phoneNumberId) {
    return {
      ok: false,
      error: "Credenciais da Meta WhatsApp Cloud API não configuradas.",
      status: 503,
    };
  }

  const endpoint = `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });

    const data = (await response.json().catch(() => null)) as
      | {
          messages?: Array<{ id?: string }>;
          error?: { message?: string; code?: number; error_subcode?: number };
        }
      | null;

    if (!response.ok) {
      const metaMessage =
        data?.error?.message || `Meta Cloud API HTTP ${response.status}`;
      return {
        ok: false,
        error: metaMessage,
        status: response.status,
      };
    }

    const messageId = data?.messages?.[0]?.id;
    return { ok: true, messageId, status: response.status };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || "Falha de conexão com a Meta Cloud API.",
    };
  }
}

export async function sendMetaTemplateMessage(params: {
  to: string;
  templateName: string;
  languageCode?: string;
  bodyParams?: string[];
}) {
  const cleanPhone = sanitizeWhatsAppNumber(params.to);
  if (!cleanPhone) {
    return { ok: false, error: "Número de WhatsApp inválido." };
  }

  const templatePayload: Record<string, unknown> = {
    name: params.templateName,
    language: { code: params.languageCode || "pt_BR" },
  };

  if (params.bodyParams && params.bodyParams.length > 0) {
    templatePayload.components = [
      {
        type: "body",
        parameters: params.bodyParams.map((text) => ({
          type: "text",
          text,
        })),
      },
    ];
  }

  return postToMetaWhatsAppApi({
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: cleanPhone,
    type: "template",
    template: templatePayload,
  });
}

export async function sendMetaTextMessage(params: {
  to: string;
  text: string;
  previewUrl?: boolean;
}) {
  const cleanPhone = sanitizeWhatsAppNumber(params.to);
  if (!cleanPhone) {
    return { ok: false, error: "Número de WhatsApp inválido." };
  }

  return postToMetaWhatsAppApi({
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: cleanPhone,
    type: "text",
    text: {
      preview_url: Boolean(params.previewUrl),
      body: params.text,
    },
  });
}

export class MetaCloudWhatsAppProvider implements WhatsAppProvider {
  readonly name = "meta_cloud";

  async isConfigured(organizationId: string): Promise<boolean> {
    if (!isMetaWhatsAppPlatformConfigured()) {
      return false;
    }

    const [entitlements, settings] = await Promise.all([
      getOrganizationEntitlements(organizationId),
      prisma.settings.findUnique({
        where: { organization_id: organizationId },
        select: { whatsapp_automation_config: true },
      }),
    ]);

    if (!entitlements.hasSelfService) {
      return false;
    }

    const config = mergeWhatsAppAutomationConfig(
      (settings?.whatsapp_automation_config as Partial<WhatsAppAutomationConfig> | null) ||
        null
    );

    return config.connection.status === "CONNECTED";
  }

  async sendMessage(payload: WhatsAppSendPayload): Promise<WhatsAppSendResult> {
    const cleanPhone = sanitizeWhatsAppNumber(payload.recipientPhone);
    if (!cleanPhone) {
      return {
        queued: false,
        provider: this.name,
        error: "Telefone do destinatário inválido para WhatsApp.",
      };
    }

    const deliveryMode = payload.deliveryMode || "template";
    let templateName: string | undefined;
    let apiResult: { ok: boolean; messageId?: string; error?: string };

    if (deliveryMode === "hello_world") {
      templateName = "hello_world";
      apiResult = await sendMetaTemplateMessage({
        to: cleanPhone,
        templateName,
        languageCode: "en_US",
      });
    } else if (deliveryMode === "text") {
      apiResult = await sendMetaTextMessage({
        to: cleanPhone,
        text: payload.message,
      });
    } else {
      const eventKey = payload.event as WhatsAppAutomationEventKey;
      const definition = META_TEMPLATE_CATALOG[eventKey];
      if (!definition) {
        return {
          queued: false,
          provider: this.name,
          error: `Evento ${payload.event} sem modelo oficial mapeado.`,
        };
      }

      templateName = definition.templateName;
      const bodyParams = buildMetaTemplateBodyParams(
        eventKey,
        payload.templateVariables
      );

      apiResult = await sendMetaTemplateMessage({
        to: cleanPhone,
        templateName: definition.templateName,
        languageCode: definition.languageCode,
        bodyParams,
      });
    }

    try {
      await prisma.whatsAppMessageLog.create({
        data: {
          organization_id: payload.organizationId,
          appointment_id: payload.appointmentId || null,
          client_id: payload.clientId || null,
          event: payload.event,
          direction: "OUTBOUND",
          recipient_phone: cleanPhone,
          template_name: templateName || null,
          body: payload.message,
          external_message_id: apiResult.messageId || null,
          status: apiResult.ok ? "SENT" : "FAILED",
          error_message: apiResult.ok ? null : apiResult.error || "Erro desconhecido",
        },
      });
    } catch (logErr) {
      console.warn("[WhatsApp] Falha ao gravar log de envio:", logErr);
    }

    if (!apiResult.ok) {
      console.error("[WhatsApp Meta Cloud Error]", {
        organizationId: payload.organizationId,
        event: payload.event,
        templateName,
        error: apiResult.error,
      });
    }

    return {
      queued: apiResult.ok,
      provider: this.name,
      externalId: apiResult.messageId,
      error: apiResult.ok ? undefined : apiResult.error,
    };
  }
}
