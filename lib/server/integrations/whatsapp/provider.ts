import {
  isMetaWhatsAppPlatformConfigured,
  MetaCloudWhatsAppProvider,
} from "./meta-cloud-provider";
import type {
  WhatsAppAutomationEventKey,
  WhatsAppProvider,
  WhatsAppSendPayload,
  WhatsAppSendResult,
} from "./types";

/**
 * Provider padrão enquanto a conexão externa da Meta Cloud API não está configurada.
 * Mantém o contrato desacoplado sem disparar mensagens reais.
 */
export class NoopWhatsAppProvider implements WhatsAppProvider {
  readonly name = "noop";

  async isConfigured(): Promise<boolean> {
    return false;
  }

  async sendMessage(
    _payload: WhatsAppSendPayload
  ): Promise<WhatsAppSendResult> {
    return {
      queued: false,
      provider: this.name,
    };
  }
}

export function getActiveWhatsAppProvider(): WhatsAppProvider {
  if (isMetaWhatsAppPlatformConfigured()) {
    return new MetaCloudWhatsAppProvider();
  }
  return new NoopWhatsAppProvider();
}

export async function dispatchWhatsAppAutomationEvent(params: {
  organizationId: string;
  event: WhatsAppAutomationEventKey | "test_hello_world" | "auto_reply";
  recipientPhone: string | null | undefined;
  message: string;
  templateVariables?: Record<string, string>;
  appointmentId?: string;
  clientId?: string;
  deliveryMode?: "template" | "text" | "hello_world";
  bypassConnectionCheck?: boolean;
  metadata?: Record<string, unknown>;
}): Promise<WhatsAppSendResult> {
  if (!params.recipientPhone || !params.message.trim()) {
    return { queued: false, provider: "none" };
  }

  const provider = getActiveWhatsAppProvider();
  if (!params.bypassConnectionCheck) {
    const configured = await provider.isConfigured(params.organizationId);
    if (!configured) {
      return { queued: false, provider: provider.name };
    }
  }

  return provider.sendMessage({
    organizationId: params.organizationId,
    event: params.event,
    recipientPhone: params.recipientPhone,
    message: params.message,
    templateVariables: params.templateVariables,
    appointmentId: params.appointmentId,
    clientId: params.clientId,
    deliveryMode: params.deliveryMode,
    metadata: params.metadata,
  });
}
