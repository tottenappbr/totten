import { AppointmentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrganizationEntitlements } from "@/lib/server/services/subscription/entitlements";
import {
  interpolateTemplate,
  sanitizeWhatsAppNumber,
} from "@/lib/whatsapp-utils";
import { isMetaWhatsAppPlatformConfigured } from "./meta-cloud-provider";
import { dispatchWhatsAppAutomationEvent } from "./provider";
import {
  mergeWhatsAppAutomationConfig,
  type WhatsAppAutomationConfig,
  type WhatsAppAutomationEventKey,
  type WhatsAppClientRuleConfig,
} from "./types";

export function formatAppointmentBrazilDateTime(date: Date) {
  const dateStr = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);

  const timeStr = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);

  const weekday = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
  }).format(date);

  return { dateStr, timeStr, weekday };
}

function getRuleForEvent(
  config: WhatsAppAutomationConfig,
  event: WhatsAppAutomationEventKey
): WhatsAppClientRuleConfig | null {
  switch (event) {
    case "client_confirmation":
      return config.client.confirmation;
    case "client_reminder":
      return config.client.reminder;
    case "client_rescheduled":
      return config.client.rescheduled;
    case "client_cancelled":
      return config.client.cancelled;
    case "client_completed":
      return config.client.completed;
    case "client_no_show":
      return config.client.noShow;
    case "client_reactivation":
      return config.client.reactivationInvite;
    case "client_birthday":
      return config.client.birthday;
    case "pro_new_booking":
      return config.professional.newBooking;
    case "pro_rescheduled":
      return config.professional.rescheduled;
    case "pro_cancelled":
      return config.professional.cancelled;
    default:
      return null;
  }
}

export function buildAppointmentTemplateVariables(params: {
  appointment: {
    date_time: Date;
    observations?: string | null;
    snapshot_service_name?: string | null;
    snapshot_service_price?: unknown;
    additional_services?: unknown;
    service?: { name: string; price?: unknown } | null;
    client: {
      name: string;
      phone_whatsapp: string;
      email?: string | null;
      birth_date?: Date | null;
    };
    professional?: {
      display_name?: string | null;
      first_name?: string | null;
    } | null;
  };
  organization: {
    name: string;
    slug: string;
  };
  settings?: {
    company_name?: string | null;
    trade_name?: string | null;
    phone_whatsapp?: string | null;
    address?: string | null;
    pix_key?: string | null;
    payment_instructions?: string | null;
  } | null;
}): Record<string, string> {
  const { appointment, organization, settings } = params;
  const { dateStr, timeStr, weekday } = formatAppointmentBrazilDateTime(
    new Date(appointment.date_time)
  );

  const additionalList = Array.isArray(appointment.additional_services)
    ? (appointment.additional_services as Array<{ name?: string }>)
        .map((s) => s?.name?.trim())
        .filter((name): name is string => Boolean(name))
    : [];

  const mainServiceName =
    appointment.snapshot_service_name ||
    appointment.service?.name ||
    "Atendimento";

  const servicesSummary =
    additionalList.length > 0 && !mainServiceName.includes("+")
      ? `${mainServiceName}, ${additionalList.join(", ")}`
      : mainServiceName;

  const companyName =
    settings?.trade_name?.trim() ||
    settings?.company_name?.trim() ||
    organization.name;

  const professionalName =
    appointment.professional?.display_name?.trim() ||
    appointment.professional?.first_name?.trim() ||
    companyName;

  const totalValue = Number(
    appointment.snapshot_service_price ?? appointment.service?.price ?? 0
  );

  return {
    nome_cliente: appointment.client.name || "Cliente",
    whatsapp_cliente: appointment.client.phone_whatsapp || "",
    email_cliente: appointment.client.email || "",
    data_nascimento: appointment.client.birth_date
      ? new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(
          new Date(appointment.client.birth_date)
        )
      : "",
    observacoes_cliente: "",
    nome_servicos: servicesSummary,
    adicionais: additionalList.join(", "),
    data_agendamento: dateStr,
    dia_semana: weekday,
    hora_agendamento: timeStr,
    hora_fim: "",
    valor_agendamento:
      totalValue > 0 ? `R$ ${totalValue.toFixed(2).replace(".", ",")}` : "",
    valor_sinal: "",
    pix_instrucoes: settings?.payment_instructions || "",
    pix_chave: settings?.pix_key || "",
    observacao: appointment.observations || "",
    nome_profissional: professionalName,
    whatsapp_profissional: settings?.phone_whatsapp || "",
    nome_empresa: companyName,
    whatsapp_empresa: settings?.phone_whatsapp || "",
    endereco_empresa: settings?.address || "",
    link_agendamento: `https://www.totten.com.br/${organization.slug}`,
    link_cliente: `https://www.totten.com.br/${organization.slug}/cliente`,
  };
}

/**
 * Dispara uma automação oficial via Meta Cloud API para um evento do agendamento.
 * Nunca propaga exceção para não bloquear criação, remarcação ou cancelamento.
 */
export async function triggerAppointmentWhatsAppEvent(params: {
  organizationId: string;
  appointmentId: string;
  event: WhatsAppAutomationEventKey;
}): Promise<{ queued: boolean; reason?: string }> {
  try {
    if (!isMetaWhatsAppPlatformConfigured()) {
      return { queued: false, reason: "platform_not_configured" };
    }

    const entitlements = await getOrganizationEntitlements(params.organizationId);
    if (!entitlements.hasSelfService) {
      return { queued: false, reason: "plan_not_eligible" };
    }

    const [org, settings, appointment] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: params.organizationId },
        select: { id: true, name: true, slug: true },
      }),
      prisma.settings.findUnique({
        where: { organization_id: params.organizationId },
        select: {
          company_name: true,
          trade_name: true,
          phone_whatsapp: true,
          address: true,
          pix_key: true,
          payment_instructions: true,
          whatsapp_automation_config: true,
        },
      }),
      prisma.appointment.findFirst({
        where: {
          id: params.appointmentId,
          organization_id: params.organizationId,
        },
        include: {
          client: {
            select: {
              id: true,
              name: true,
              phone_whatsapp: true,
              email: true,
              birth_date: true,
            },
          },
          service: {
            select: { name: true, price: true },
          },
          professional: {
            select: { display_name: true, first_name: true },
          },
        },
      }),
    ]);

    if (!org || !settings || !appointment) {
      return { queued: false, reason: "record_not_found" };
    }

    const config = mergeWhatsAppAutomationConfig(
      (settings.whatsapp_automation_config as Partial<WhatsAppAutomationConfig> | null) ||
        null
    );

    if (config.connection.status !== "CONNECTED") {
      return { queued: false, reason: "org_disconnected" };
    }

    const rule = getRuleForEvent(config, params.event);
    if (!rule || !rule.enabled) {
      return { queued: false, reason: "rule_disabled" };
    }

    const isProfessionalNotification = params.event.startsWith("pro_");
    const targetPhone = isProfessionalNotification
      ? settings.phone_whatsapp
      : appointment.client.phone_whatsapp;

    if (!sanitizeWhatsAppNumber(targetPhone)) {
      return { queued: false, reason: "invalid_phone" };
    }

    const variables = buildAppointmentTemplateVariables({
      appointment,
      organization: org,
      settings,
    });

    const renderedBody = interpolateTemplate(rule.template, variables);

    const res = await dispatchWhatsAppAutomationEvent({
      organizationId: params.organizationId,
      event: params.event,
      recipientPhone: targetPhone,
      message: renderedBody || `${params.event} - ${variables.nome_cliente}`,
      templateVariables: variables,
      appointmentId: appointment.id,
      clientId: appointment.client.id,
      deliveryMode: "template",
      bypassConnectionCheck: true,
    });

    return {
      queued: res.queued,
      reason: res.queued ? undefined : res.error || "send_failed",
    };
  } catch (err) {
    console.warn("[WhatsApp triggerAppointmentWhatsAppEvent]", err);
    return { queued: false, reason: "unexpected_error" };
  }
}

/**
 * Busca e dispara lembretes de agendamento na janela configurada por cada clínica ativa.
 * Utiliza trava atômica (whatsapp_reminder_sent_at IS NULL) para evitar envios duplicados.
 */
export async function sendDueWhatsAppReminders(): Promise<{
  sentCount: number;
  skippedCount: number;
  failedCount: number;
  reason?: string;
}> {
  if (!isMetaWhatsAppPlatformConfigured()) {
    return {
      sentCount: 0,
      skippedCount: 0,
      failedCount: 0,
      reason: "platform_not_configured",
    };
  }

  const now = new Date();
  let sentCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  const settingsRows = await prisma.settings.findMany({
    select: {
      organization_id: true,
      company_name: true,
      trade_name: true,
      phone_whatsapp: true,
      address: true,
      pix_key: true,
      payment_instructions: true,
      whatsapp_automation_config: true,
      organization: {
        select: { id: true, name: true, slug: true },
      },
    },
  });

  const MAX_SENDS_PER_RUN = 50;

  for (const row of settingsRows) {
    if (sentCount >= MAX_SENDS_PER_RUN) break;

    const config = mergeWhatsAppAutomationConfig(
      (row.whatsapp_automation_config as Partial<WhatsAppAutomationConfig> | null) ||
        null
    );

    if (
      config.connection.status !== "CONNECTED" ||
      !config.client.reminder.enabled
    ) {
      continue;
    }

    const entitlements = await getOrganizationEntitlements(row.organization_id);
    if (!entitlements.hasSelfService) {
      continue;
    }

    const rawHours = Number(config.client.reminder.hoursBefore || 2);
    const hoursBefore = Math.min(48, Math.max(1, Number.isFinite(rawHours) ? rawHours : 2));
    const windowEnd = new Date(now.getTime() + hoursBefore * 60 * 60 * 1000);

    const dueAppointments = await prisma.appointment.findMany({
      where: {
        organization_id: row.organization_id,
        status: {
          in: [AppointmentStatus.PENDENTE, AppointmentStatus.CONFIRMADO],
        },
        whatsapp_reminder_sent_at: null,
        date_time: {
          gte: now,
          lte: windowEnd,
        },
      },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            phone_whatsapp: true,
            email: true,
            birth_date: true,
          },
        },
        service: {
          select: { name: true, price: true },
        },
        professional: {
          select: { display_name: true, first_name: true },
        },
      },
      orderBy: { date_time: "asc" },
      take: MAX_SENDS_PER_RUN - sentCount,
    });

    for (const appt of dueAppointments) {
      const cleanPhone = sanitizeWhatsAppNumber(appt.client.phone_whatsapp);
      if (!cleanPhone) {
        skippedCount += 1;
        continue;
      }

      const claimed = await prisma.appointment.updateMany({
        where: {
          id: appt.id,
          whatsapp_reminder_sent_at: null,
        },
        data: {
          whatsapp_reminder_sent_at: new Date(),
        },
      });

      if (claimed.count === 0) {
        skippedCount += 1;
        continue;
      }

      const variables = buildAppointmentTemplateVariables({
        appointment: appt,
        organization: row.organization,
        settings: row,
      });
      const renderedBody = interpolateTemplate(
        config.client.reminder.template,
        variables
      );

      const res = await dispatchWhatsAppAutomationEvent({
        organizationId: row.organization_id,
        event: "client_reminder",
        recipientPhone: cleanPhone,
        message: renderedBody || `Lembrete de agendamento em ${variables.data_agendamento} às ${variables.hora_agendamento}`,
        templateVariables: variables,
        appointmentId: appt.id,
        clientId: appt.client.id,
        deliveryMode: "template",
        bypassConnectionCheck: true,
      });

      if (res.queued) {
        sentCount += 1;
      } else {
        failedCount += 1;
        await prisma.appointment
          .update({
            where: { id: appt.id },
            data: { whatsapp_reminder_sent_at: null },
          })
          .catch(() => {});
      }
    }
  }

  return { sentCount, skippedCount, failedCount };
}
