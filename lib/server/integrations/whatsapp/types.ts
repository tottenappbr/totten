export type WhatsAppConnectionStatus = "DISCONNECTED" | "COMING_SOON" | "CONNECTED";

export type WhatsAppAutomationEventKey =
  | "client_confirmation"
  | "client_rescheduled"
  | "client_cancelled"
  | "client_reminder"
  | "client_no_show"
  | "client_completed"
  | "client_reactivation"
  | "client_birthday"
  | "pro_new_booking"
  | "pro_rescheduled"
  | "pro_cancelled";

export interface WhatsAppClientRuleConfig {
  enabled: boolean;
  template: string;
}

export interface WhatsAppClientReminderConfig extends WhatsAppClientRuleConfig {
  hoursBefore: number;
}

export interface WhatsAppClientReactivationConfig extends WhatsAppClientRuleConfig {
  daysAfterLastAppointment: number;
}

export interface WhatsAppAutomationConfig {
  connection: {
    status: WhatsAppConnectionStatus;
    providerHint?: "zernio" | "meta_cloud" | "custom" | null;
    connectedPhone?: string | null;
  };
  client: {
    confirmation: WhatsAppClientRuleConfig;
    rescheduled: WhatsAppClientRuleConfig;
    cancelled: WhatsAppClientRuleConfig;
    reminder: WhatsAppClientReminderConfig;
    noShow: WhatsAppClientRuleConfig;
    completed: WhatsAppClientRuleConfig;
    reactivationInvite: WhatsAppClientReactivationConfig;
    birthday: WhatsAppClientRuleConfig;
  };
  professional: {
    newBooking: WhatsAppClientRuleConfig;
    rescheduled: WhatsAppClientRuleConfig;
    cancelled: WhatsAppClientRuleConfig;
  };
}

export const DEFAULT_WHATSAPP_AUTOMATION_CONFIG: WhatsAppAutomationConfig = {
  connection: {
    status: "COMING_SOON",
    providerHint: null,
    connectedPhone: null,
  },
  client: {
    confirmation: {
      enabled: false,
      template:
        "Olá {nome_cliente}! Seu agendamento de {nome_servicos} foi confirmado para {data_agendamento} às {hora_agendamento} com {nome_profissional} em {nome_empresa}.",
    },
    rescheduled: {
      enabled: false,
      template:
        "Olá {nome_cliente}, seu agendamento de {nome_servicos} foi remarcado para {data_agendamento} às {hora_agendamento} com {nome_profissional}.",
    },
    cancelled: {
      enabled: false,
      template:
        "Olá {nome_cliente}, informamos que seu agendamento do dia {data_agendamento} às {hora_agendamento} em {nome_empresa} foi cancelado.",
    },
    reminder: {
      enabled: false,
      hoursBefore: 2,
      template:
        "Olá {nome_cliente}! Lembramos do seu atendimento de {nome_servicos} hoje às {hora_agendamento} com {nome_profissional}. Endereço: {endereco_empresa}.",
    },
    noShow: {
      enabled: false,
      template:
        "Olá {nome_cliente}, notamos que você não pôde comparecer ao atendimento de {nome_servicos} em {data_agendamento}. Caso queira remarcar, estamos à disposição!",
    },
    completed: {
      enabled: false,
      template:
        "Obrigado pela visita, {nome_cliente}! Esperamos que tenha gostado do atendimento de {nome_servicos} em {nome_empresa}.",
    },
    reactivationInvite: {
      enabled: false,
      daysAfterLastAppointment: 15,
      template:
        "Olá {nome_cliente}, sentimos sua falta em {nome_empresa}! Que tal agendar seu próximo horário? Acesse: {link_agendamento}",
    },
    birthday: {
      enabled: false,
      template:
        "Olá {nome_cliente}! Hoje é um dia especial, e não poderíamos deixar de desejar um *Feliz Aniversário!* — {nome_empresa}",
    },
  },
  professional: {
    newBooking: {
      enabled: false,
      template:
        "Novo agendamento: {nome_cliente} ({whatsapp_cliente}) marcou {nome_servicos} para {data_agendamento} às {hora_agendamento}.",
    },
    rescheduled: {
      enabled: false,
      template:
        "Agendamento remarcado: {nome_cliente} alterou {nome_servicos} para {data_agendamento} às {hora_agendamento}.",
    },
    cancelled: {
      enabled: false,
      template:
        "Agendamento cancelado: {nome_cliente} cancelou o horário de {data_agendamento} às {hora_agendamento}.",
    },
  },
};

export interface WhatsAppSendPayload {
  organizationId: string;
  event: WhatsAppAutomationEventKey | "test_hello_world" | "auto_reply";
  recipientPhone: string;
  message: string;
  templateVariables?: Record<string, string>;
  appointmentId?: string;
  clientId?: string;
  deliveryMode?: "template" | "text" | "hello_world";
  metadata?: Record<string, unknown>;
}

export interface WhatsAppSendResult {
  queued: boolean;
  provider: string;
  externalId?: string;
  error?: string;
}

export interface WhatsAppProvider {
  readonly name: string;
  isConfigured(organizationId: string): Promise<boolean>;
  sendMessage(payload: WhatsAppSendPayload): Promise<WhatsAppSendResult>;
}

export function mergeWhatsAppAutomationConfig(
  raw: Partial<WhatsAppAutomationConfig> | null | undefined
): WhatsAppAutomationConfig {
  if (!raw || typeof raw !== "object") {
    return structuredClone(DEFAULT_WHATSAPP_AUTOMATION_CONFIG);
  }

  return {
    connection: {
      ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.connection,
      ...(raw.connection || {}),
    },
    client: {
      confirmation: {
        ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.client.confirmation,
        ...(raw.client?.confirmation || {}),
      },
      rescheduled: {
        ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.client.rescheduled,
        ...(raw.client?.rescheduled || {}),
      },
      cancelled: {
        ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.client.cancelled,
        ...(raw.client?.cancelled || {}),
      },
      reminder: {
        ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.client.reminder,
        ...(raw.client?.reminder || {}),
      },
      noShow: {
        ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.client.noShow,
        ...(raw.client?.noShow || {}),
      },
      completed: {
        ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.client.completed,
        ...(raw.client?.completed || {}),
      },
      reactivationInvite: {
        ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.client.reactivationInvite,
        ...(raw.client?.reactivationInvite || {}),
      },
      birthday: {
        ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.client.birthday,
        ...(raw.client?.birthday || {}),
      },
    },
    professional: {
      newBooking: {
        ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.professional.newBooking,
        ...(raw.professional?.newBooking || {}),
      },
      rescheduled: {
        ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.professional.rescheduled,
        ...(raw.professional?.rescheduled || {}),
      },
      cancelled: {
        ...DEFAULT_WHATSAPP_AUTOMATION_CONFIG.professional.cancelled,
        ...(raw.professional?.cancelled || {}),
      },
    },
  };
}
