import type { WhatsAppAutomationEventKey } from "./types";

export const META_GRAPH_API_VERSION = process.env.WHATSAPP_API_VERSION || "v22.0";

export type MetaTemplateCategory = "UTILITY" | "MARKETING";

export interface MetaTemplateDefinition {
  event: WhatsAppAutomationEventKey;
  templateName: string;
  category: MetaTemplateCategory;
  languageCode: string;
  hasInteractiveButtons?: boolean;
  paramKeys: string[];
  description: string;
}

/**
 * Normaliza um parâmetro para envio na API de templates da Meta.
 * A Meta rejeita quebras de linha, tabs, múltiplos espaços seguidos ou strings vazias.
 */
export function sanitizeMetaTemplateParam(
  value: string | null | undefined,
  fallback = "-"
): string {
  if (!value) return fallback;
  const normalized = value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (!normalized) return fallback;
  return normalized.length > 120 ? `${normalized.slice(0, 117)}...` : normalized;
}

export const META_TEMPLATE_CATALOG: Record<
  WhatsAppAutomationEventKey,
  MetaTemplateDefinition
> = {
  client_confirmation: {
    event: "client_confirmation",
    templateName: "totten_confirmacao_agendamento",
    category: "UTILITY",
    languageCode: "pt_BR",
    paramKeys: [
      "nome_cliente",
      "nome_servicos",
      "data_agendamento",
      "hora_agendamento",
      "nome_empresa",
    ],
    description: "Confirmação automática quando um agendamento é criado ou confirmado.",
  },
  client_reminder: {
    event: "client_reminder",
    templateName: "totten_lembrete_agendamento",
    category: "UTILITY",
    languageCode: "pt_BR",
    hasInteractiveButtons: true,
    paramKeys: [
      "nome_cliente",
      "nome_servicos",
      "data_agendamento",
      "hora_agendamento",
      "nome_empresa",
    ],
    description:
      "Lembrete com botões de resposta rápida (Confirmar presença e Preciso remarcar).",
  },
  client_rescheduled: {
    event: "client_rescheduled",
    templateName: "totten_remarcacao_agendamento",
    category: "UTILITY",
    languageCode: "pt_BR",
    paramKeys: [
      "nome_cliente",
      "nome_servicos",
      "data_agendamento",
      "hora_agendamento",
      "nome_empresa",
    ],
    description: "Aviso automático quando data ou horário do agendamento mudam.",
  },
  client_cancelled: {
    event: "client_cancelled",
    templateName: "totten_cancelamento_agendamento",
    category: "UTILITY",
    languageCode: "pt_BR",
    paramKeys: [
      "nome_cliente",
      "data_agendamento",
      "hora_agendamento",
      "nome_empresa",
    ],
    description: "Confirmação de cancelamento do horário.",
  },
  client_completed: {
    event: "client_completed",
    templateName: "totten_pos_atendimento",
    category: "UTILITY",
    languageCode: "pt_BR",
    paramKeys: ["nome_cliente", "nome_servicos", "nome_empresa"],
    description: "Mensagem de agradecimento após conclusão do atendimento.",
  },
  client_no_show: {
    event: "client_no_show",
    templateName: "totten_ausencia_agendamento",
    category: "UTILITY",
    languageCode: "pt_BR",
    paramKeys: [
      "nome_cliente",
      "nome_servicos",
      "data_agendamento",
      "nome_empresa",
    ],
    description: "Aviso cordial caso o cliente não compareça ao atendimento.",
  },
  client_reactivation: {
    event: "client_reactivation",
    templateName: "totten_reativacao_cliente",
    category: "MARKETING",
    languageCode: "pt_BR",
    paramKeys: ["nome_cliente", "nome_empresa", "link_agendamento"],
    description: "Convite periódico para retorno após dias sem agendar.",
  },
  client_birthday: {
    event: "client_birthday",
    templateName: "totten_feliz_aniversario",
    category: "MARKETING",
    languageCode: "pt_BR",
    paramKeys: ["nome_cliente", "nome_empresa"],
    description: "Felicitação automática na data de aniversário do cliente.",
  },
  pro_new_booking: {
    event: "pro_new_booking",
    templateName: "totten_equipe_novo_agendamento",
    category: "UTILITY",
    languageCode: "pt_BR",
    paramKeys: [
      "nome_cliente",
      "nome_servicos",
      "data_agendamento",
      "hora_agendamento",
    ],
    description: "Aviso para o estabelecimento quando um novo horário é agendado.",
  },
  pro_rescheduled: {
    event: "pro_rescheduled",
    templateName: "totten_equipe_remarcacao",
    category: "UTILITY",
    languageCode: "pt_BR",
    paramKeys: [
      "nome_cliente",
      "nome_servicos",
      "data_agendamento",
      "hora_agendamento",
    ],
    description: "Aviso para o estabelecimento quando um horário é remarcado.",
  },
  pro_cancelled: {
    event: "pro_cancelled",
    templateName: "totten_equipe_cancelamento",
    category: "UTILITY",
    languageCode: "pt_BR",
    paramKeys: ["nome_cliente", "data_agendamento", "hora_agendamento"],
    description: "Aviso para o estabelecimento quando um horário é cancelado.",
  },
};

export function buildMetaTemplateBodyParams(
  event: WhatsAppAutomationEventKey,
  variables?: Record<string, string>
): string[] {
  const def = META_TEMPLATE_CATALOG[event];
  if (!def) return [];
  return def.paramKeys.map((key) =>
    sanitizeMetaTemplateParam(variables?.[key], "-")
  );
}
