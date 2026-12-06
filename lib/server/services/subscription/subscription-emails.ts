import { prisma } from "@/lib/prisma";
import { PLATFORM_SUPPORT_EMAIL, sendPlatformEmail } from "@/lib/email";
import { formatPlanName, normalizePlan } from "@/lib/plans";

interface ResolvedOrganizationContact {
  to: string;
  recipientName: string;
  clinicName: string;
}

async function resolveOrganizationContact(
  organizationId: string,
): Promise<ResolvedOrganizationContact | null> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      name: true,
      settings: {
        select: {
          email_admin: true,
          responsible_display_name: true,
          responsible_first_name: true,
          responsible_name: true,
        },
      },
      admins: {
        where: { role: "OWNER" },
        select: {
          email: true,
          display_name: true,
          first_name: true,
        },
        orderBy: { created_at: "asc" },
        take: 1,
      },
    },
  });

  if (!org) return null;

  const owner = org.admins[0];
  const email = (org.settings?.email_admin || owner?.email || "").trim();
  if (!email || !email.includes("@")) {
    return null;
  }

  const recipientName =
    org.settings?.responsible_display_name ||
    org.settings?.responsible_first_name ||
    org.settings?.responsible_name ||
    owner?.display_name ||
    owner?.first_name ||
    "";

  return {
    to: email,
    recipientName,
    clinicName: org.name,
  };
}

function formatDateBr(date?: Date | null): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
}

function buildReactivationMailto(clinicName: string): string {
  const subject = encodeURIComponent(`Reativação de conta - ${clinicName}`);
  const body = encodeURIComponent(
    `Olá, equipe Totten!\n\nGostaria de regularizar e reativar a conta da ${clinicName}.\n`,
  );
  return `mailto:${PLATFORM_SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
}

export async function notifySubscriptionCancelled(
  organizationId: string,
  reason: "overdue_10d" | "manual" | "stripe_deleted",
): Promise<void> {
  try {
    const contact = await resolveOrganizationContact(organizationId);
    if (!contact) return;

    const reasonText =
      reason === "overdue_10d"
        ? "a falta de renovação da assinatura após 10 dias do vencimento"
        : reason === "stripe_deleted"
          ? "o encerramento da assinatura recorrente"
          : "um cancelamento administrativo registrado na conta";

    const body = `Olá, {{nome}}.

Informamos que a conta da {{empresa}} no Totten foi cancelada devido a ${reasonText}.

Por esse motivo, o login e o acesso ao sistema foram temporariamente bloqueados. Fique tranquilo(a): todos os seus clientes, agendamentos, histórico de atendimentos e registros financeiros continuam 100% salvos e preservados.

Para regularizar e solicitar a reativação da sua conta, responda diretamente a este e-mail ou envie uma mensagem para ${PLATFORM_SUPPORT_EMAIL}.`;

    await sendPlatformEmail({
      to: contact.to,
      recipientName: contact.recipientName,
      clinicName: contact.clinicName,
      subject: "Conta cancelada — {{empresa}} no Totten",
      body,
      ctaLabel: "Enviar e-mail para reativar",
      ctaUrl: buildReactivationMailto(contact.clinicName),
      replyTo: PLATFORM_SUPPORT_EMAIL,
    });
  } catch (err) {
    console.warn("[NOTIFY_SUBSCRIPTION_CANCELLED]", organizationId, err);
  }
}

export async function notifySubscriptionPastDue(
  organizationId: string,
  reason: "overdue_4d" | "manual" | "stripe_payment_failed",
): Promise<void> {
  try {
    const contact = await resolveOrganizationContact(organizationId);
    if (!contact) return;

    const reasonLine =
      reason === "stripe_payment_failed"
        ? "Não conseguimos processar a cobrança automática da mensalidade da {{empresa}}."
        : reason === "overdue_4d"
          ? "A assinatura da {{empresa}} ultrapassou o prazo de tolerância após o vencimento."
          : "A assinatura da {{empresa}} foi marcada como pendente de pagamento.";

    const body = `Olá, {{nome}}! Tudo bem?

${reasonLine}

Por conta dessa pendência, o acesso ao sistema foi pausado até a regularização. Você pode regularizar rapidamente via Cartão de Crédito ou Pix acessando a aba Meu Plano no seu painel.

Se precisar de ajuda ou já tiver feito o pagamento, responda este e-mail ou escreva para ${PLATFORM_SUPPORT_EMAIL}.`;

    await sendPlatformEmail({
      to: contact.to,
      recipientName: contact.recipientName,
      clinicName: contact.clinicName,
      subject: "Pagamento pendente — {{empresa}} no Totten",
      body,
      ctaLabel: "Regularizar assinatura",
      ctaUrl: "/admin/plan",
      replyTo: PLATFORM_SUPPORT_EMAIL,
    });
  } catch (err) {
    console.warn("[NOTIFY_SUBSCRIPTION_PAST_DUE]", organizationId, err);
  }
}

export async function notifySubscriptionActivated(
  organizationId: string,
  details: {
    daysAdded?: number;
    isBonus?: boolean;
    newPeriodEnd?: Date | null;
    plan?: string | null;
  },
): Promise<void> {
  try {
    const contact = await resolveOrganizationContact(organizationId);
    if (!contact) return;

    const planLabel = formatPlanName(details.plan);
    const dueDateStr = formatDateBr(details.newPeriodEnd);

    const subject =
      details.isBonus && details.daysAdded
        ? `Bonificação de +${details.daysAdded} dias liberada — {{empresa}} no Totten`
        : "Assinatura ativa — {{empresa}} no Totten";

    const introLine =
      details.isBonus && details.daysAdded
        ? `Acabamos de liberar uma bonificação de +${details.daysAdded} dias de acesso na assinatura da {{empresa}} (${planLabel}).`
        : `A assinatura da {{empresa}} no ${planLabel} está ativa e com acesso liberado.`;

    const validityLine = dueDateStr
      ? `Sua vigência atual é válida até ${dueDateStr}.`
      : "Sua conta já está pronta para uso normalmente.";

    const body = `Olá, {{nome}}!

${introLine}

${validityLine}

Qualquer dúvida, conte com a equipe do Totten respondendo este e-mail (${PLATFORM_SUPPORT_EMAIL}).`;

    await sendPlatformEmail({
      to: contact.to,
      recipientName: contact.recipientName,
      clinicName: contact.clinicName,
      subject,
      body,
      ctaLabel: "Acessar o Totten",
      ctaUrl: "/admin/agenda",
      replyTo: PLATFORM_SUPPORT_EMAIL,
    });
  } catch (err) {
    console.warn("[NOTIFY_SUBSCRIPTION_ACTIVATED]", organizationId, err);
  }
}

export async function notifyTrialExtended(
  organizationId: string,
  details: {
    additionalDays?: number;
    trialEndsAt?: Date | null;
    isManualStatusSwitch?: boolean;
  },
): Promise<void> {
  try {
    const contact = await resolveOrganizationContact(organizationId);
    if (!contact) return;

    const endStr = formatDateBr(details.trialEndsAt);
    const mainLine = details.additionalDays
      ? `Prorrogamos o período de teste da {{empresa}} no Totten por mais ${details.additionalDays} dias.`
      : "A conta da {{empresa}} no Totten foi colocada em Período de Teste (Trial).";
    const dateLine = endStr ? `Você pode testar até ${endStr}.` : "";

    const body = `Olá, {{nome}}!

${mainLine}${dateLine ? `\n\n${dateLine}` : ""}

Aproveite para explorar os recursos do sistema e, quando quiser assinar um plano oficial, acesse a aba Meu Plano.`;

    await sendPlatformEmail({
      to: contact.to,
      recipientName: contact.recipientName,
      clinicName: contact.clinicName,
      subject: "Período de teste atualizado — {{empresa}} no Totten",
      body,
      ctaLabel: "Acessar o Totten",
      ctaUrl: "/admin/agenda",
      replyTo: PLATFORM_SUPPORT_EMAIL,
    });
  } catch (err) {
    console.warn("[NOTIFY_TRIAL_EXTENDED]", organizationId, err);
  }
}

export async function notifyPlanOrSubscriptionUpdated(
  organizationId: string,
  diff: {
    previousPlan: string | null;
    newPlan: string;
    previousStatus: string | null;
    newStatus: string;
    previousPeriodEnd: Date | null;
    newPeriodEnd: Date | null;
  },
): Promise<void> {
  try {
    const prevStatus = (diff.previousStatus || "TRIAL").toUpperCase().trim();
    const nextStatus = (diff.newStatus || "TRIAL").toUpperCase().trim();
    const prevPlan = normalizePlan(diff.previousPlan);
    const nextPlan = normalizePlan(diff.newPlan);

    const statusChanged = prevStatus !== nextStatus;
    const planChanged = prevPlan !== nextPlan;
    const periodExtended = Boolean(
      diff.newPeriodEnd &&
        (!diff.previousPeriodEnd ||
          diff.newPeriodEnd.getTime() >
            diff.previousPeriodEnd.getTime() + 12 * 60 * 60 * 1000),
    );

    if (!statusChanged && !planChanged && !periodExtended) {
      return;
    }

    if (statusChanged && nextStatus === "CANCELLED") {
      await notifySubscriptionCancelled(organizationId, "manual");
      return;
    }

    if (statusChanged && nextStatus === "PAST_DUE") {
      await notifySubscriptionPastDue(organizationId, "manual");
      return;
    }

    if (statusChanged && nextStatus === "ACTIVE") {
      await notifySubscriptionActivated(organizationId, {
        isBonus: false,
        newPeriodEnd: diff.newPeriodEnd,
        plan: nextPlan,
      });
      return;
    }

    if (statusChanged && nextStatus === "TRIAL") {
      await notifyTrialExtended(organizationId, { isManualStatusSwitch: true });
      return;
    }

    const contact = await resolveOrganizationContact(organizationId);
    if (!contact) return;

    const dueDateStr = formatDateBr(diff.newPeriodEnd);

    if (planChanged) {
      const prevPlanName = formatPlanName(prevPlan);
      const nextPlanName = formatPlanName(nextPlan);
      const dateLine = dueDateStr ? `\n\nNova data de vencimento: ${dueDateStr}.` : "";

      await sendPlatformEmail({
        to: contact.to,
        recipientName: contact.recipientName,
        clinicName: contact.clinicName,
        subject: "Plano atualizado — {{empresa}} no Totten",
        body: `Olá, {{nome}}!

O plano da {{empresa}} no Totten foi atualizado de ${prevPlanName} para ${nextPlanName}.${dateLine}

Todos os recursos correspondentes ao novo plano já estão ajustados na sua conta. Em caso de dúvidas, responda este e-mail (${PLATFORM_SUPPORT_EMAIL}).`,
        ctaLabel: "Ver meu plano",
        ctaUrl: "/admin/plan",
        replyTo: PLATFORM_SUPPORT_EMAIL,
      });
      return;
    }

    if (periodExtended && nextStatus === "ACTIVE") {
      await sendPlatformEmail({
        to: contact.to,
        recipientName: contact.recipientName,
        clinicName: contact.clinicName,
        subject: "Vigência da assinatura atualizada — {{empresa}} no Totten",
        body: `Olá, {{nome}}!

Atualizamos a vigência da assinatura da {{empresa}} (${formatPlanName(nextPlan)}) no Totten.${
          dueDateStr ? `\n\nSua nova data de vencimento é ${dueDateStr}.` : ""
        }

Qualquer dúvida, responda este e-mail (${PLATFORM_SUPPORT_EMAIL}).`,
        ctaLabel: "Acessar o Totten",
        ctaUrl: "/admin/agenda",
        replyTo: PLATFORM_SUPPORT_EMAIL,
      });
    }
  } catch (err) {
    console.warn("[NOTIFY_PLAN_OR_SUB_UPDATED]", organizationId, err);
  }
}
