import type {
  WhatsAppAutomationEventKey,
  WhatsAppProvider,
  WhatsAppSendPayload,
} from "./types";

/**
 * Provider padrão enquanto a conexão externa (Zernio, Meta Cloud API ou API nacional)
 * não está ativa em produção. Mantém o contrato desacoplado sem disparar mensagens reais.
 */
export class NoopWhatsAppProvider implements WhatsAppProvider {
  readonly name = "noop";

  async isConfigured(): Promise<boolean> {
    return false;
  }

  async sendMessage(_payload: WhatsAppSendPayload): Promise<{ queued: boolean; provider: string }> {
    return {
      queued: false,
      provider: this.name,
    };
  }
}

export function getActiveWhatsAppProvider(): WhatsAppProvider {
  return new NoopWhatsAppProvider();
}

export async function dispatchWhatsAppAutomationEvent(params: {
  organizationId: string;
  event: WhatsAppAutomationEventKey;
  recipientPhone: string | null | undefined;
  message: string;
  metadata?: Record<string, unknown>;
}) {
  if (!params.recipientPhone || !params.message.trim()) {
    return { queued: false, provider: "none" };
  }

  const provider = getActiveWhatsAppProvider();
  const configured = await provider.isConfigured(params.organizationId);
  if (!configured) {
    return { queued: false, provider: provider.name };
  }

  return provider.sendMessage({
    organizationId: params.organizationId,
    event: params.event,
    recipientPhone: params.recipientPhone,
    message: params.message,
    metadata: params.metadata,
  });
}
