import { prisma } from "@/lib/prisma";
import {
  SUBSCRIPTION_AUTO_CANCEL_DAYS,
  SUBSCRIPTION_GRACE_DAYS,
  computeDueStatus,
  resolvePlanEntitlements,
  type PlanEntitlements,
} from "@/lib/plans";
import {
  notifySubscriptionCancelled,
  notifySubscriptionPastDue,
} from "./subscription-emails";

export type SubscriptionAccess = {
  isBlocked: boolean;
  status: "TRIAL" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "CANCELLED" | "INACTIVE";
  plan: string;
  reason?: string;
  daysRemaining?: number;
  isMasterExempt?: boolean;
  isMemberDeactivated?: boolean;
  entitlements?: PlanEntitlements;
  currentPeriodEnd?: string | null;
  isOverdue?: boolean;
  isExpiringSoon?: boolean;
  overdueDays?: number;
  graceDaysLeft?: number | null;
  daysUntilDue?: number | null;
};

const MASTER_ORG_ID = "cmw6jrh6t0000cgxgwi7hi285";

/**
 * Sincroniza automaticamente a régua de inadimplência no banco sem apagar dados:
 * - Dias 1..3 após vencimento: mantém ACTIVE (tolerância com banner laranja)
 * - Dias 4..9 após vencimento: muda para PAST_DUE (bloqueia acesso)
 * - Dia 10+ após vencimento: muda para CANCELLED (bloqueia acesso mantendo dados preservados)
 */
export async function syncOrganizationDelinquencyStatus(org: {
  id: string;
  subscription_status: string | null;
  current_period_end: Date | null;
  mp_subscription_id: string | null;
}): Promise<SubscriptionAccess["status"]> {
  const current = (org.subscription_status || "TRIAL").toUpperCase().trim();

  if (
    org.id === MASTER_ORG_ID ||
    org.mp_subscription_id === "MASTER_EXEMPT_LIFETIME"
  ) {
    return "ACTIVE";
  }

  if (!org.current_period_end || (current !== "ACTIVE" && current !== "PAST_DUE")) {
    return current as SubscriptionAccess["status"];
  }

  const diffMs = Date.now() - org.current_period_end.getTime();
  if (diffMs <= 0) {
    return current as SubscriptionAccess["status"];
  }

  const dayMs = 24 * 60 * 60 * 1000;
  const overdueDays = Math.max(1, Math.ceil(diffMs / dayMs));

  let target = current;
  if (overdueDays >= SUBSCRIPTION_AUTO_CANCEL_DAYS) {
    target = "CANCELLED";
  } else if (diffMs > SUBSCRIPTION_GRACE_DAYS * dayMs) {
    target = "PAST_DUE";
  }

  if (target !== current) {
    try {
      const updated = await prisma.organization.updateMany({
        where: {
          id: org.id,
          subscription_status: org.subscription_status ?? current,
        },
        data: { subscription_status: target },
      });

      if (updated.count > 0) {
        if (target === "CANCELLED") {
          await notifySubscriptionCancelled(org.id, "overdue_10d").catch((err) =>
            console.warn("[NOTIFY_AUTO_CANCEL]", org.id, err),
          );
        } else if (target === "PAST_DUE") {
          await notifySubscriptionPastDue(org.id, "overdue_4d").catch((err) =>
            console.warn("[NOTIFY_AUTO_PAST_DUE]", org.id, err),
          );
        }
      }
    } catch (err) {
      console.warn("[SYNC_DELINQUENCY_STATUS]", org.id, err);
    }
  }

  return target as SubscriptionAccess["status"];
}

export async function checkOrganizationSubscription(organizationId: string): Promise<SubscriptionAccess> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      id: true,
      plan: true,
      access_plan_override: true,
      subscription_status: true,
      current_period_end: true,
      trial_ends_at: true,
      created_at: true,
      mp_subscription_id: true,
    },
  });

  if (!org) {
    return {
      isBlocked: true,
      status: "SUSPENDED",
      plan: "TRIAL",
      reason: "Organização não encontrada.",
      isMasterExempt: false,
      entitlements: resolvePlanEntitlements({ plan: "BASIC", status: "SUSPENDED" }),
    };
  }

  // 👑 ISENÇÃO VITALÍCIA (Dono do Sistema / Conta Master):
  // A organização do dono possui acesso irrestrito e isenção permanente de pagamento.
  const isMasterExempt =
    organizationId === MASTER_ORG_ID ||
    org.mp_subscription_id === "MASTER_EXEMPT_LIFETIME";

  if (isMasterExempt) {
    return {
      isBlocked: false,
      status: "ACTIVE",
      plan: "ADVANCED",
      daysRemaining: 99999,
      isMasterExempt: true,
      entitlements: resolvePlanEntitlements({
        plan: "ADVANCED",
        status: "ACTIVE",
        isMasterExempt: true,
      }),
    };
  }

  const status = await syncOrganizationDelinquencyStatus(org);
  const plan = org.plan || "ADVANCED";
  const now = new Date();
  const entitlements = resolvePlanEntitlements({
    plan,
    status,
    isMasterExempt: false,
    accessPlanOverride: org.access_plan_override,
  });

  // 1. Assinatura ativa com pagamento confirmado (ou dentro da carência de 3 dias)
  if (status === "ACTIVE") {
    const due = computeDueStatus(org.current_period_end, status, false);
    const currentPeriodEndIso = org.current_period_end
      ? org.current_period_end.toISOString()
      : null;

    if (org.current_period_end) {
      const gracePeriod = new Date(
        org.current_period_end.getTime() + SUBSCRIPTION_GRACE_DAYS * 24 * 60 * 60 * 1000,
      );
      if (now > gracePeriod) {
        return {
          isBlocked: true,
          status: "PAST_DUE",
          plan,
          reason: "Renovação pendente de pagamento.",
          isMasterExempt: false,
          entitlements,
          currentPeriodEnd: currentPeriodEndIso,
          isOverdue: due.isOverdue,
          isExpiringSoon: due.isExpiringSoon,
          overdueDays: due.overdueDays,
          graceDaysLeft: 0,
          daysUntilDue: due.daysUntilDue,
        };
      }
    }
    return {
      isBlocked: false,
      status: "ACTIVE",
      plan,
      isMasterExempt: false,
      entitlements,
      currentPeriodEnd: currentPeriodEndIso,
      isOverdue: due.isOverdue,
      isExpiringSoon: due.isExpiringSoon,
      overdueDays: due.overdueDays,
      graceDaysLeft: due.graceDaysLeft,
      daysUntilDue: due.daysUntilDue,
    };
  }

  // 2. Em Trial (14 dias grátis a contar da data de criação ou trial_ends_at)
  if (status === "TRIAL") {
    const trialEnd =
      org.trial_ends_at ||
      new Date(org.created_at.getTime() + 14 * 24 * 60 * 60 * 1000);

    const diffMs = trialEnd.getTime() - now.getTime();
    const daysRemaining = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));

    if (now > trialEnd) {
      return {
        isBlocked: true,
        status: "SUSPENDED",
        plan,
        daysRemaining: 0,
        reason: "Seu período de teste de 14 dias expirou. Escolha um plano para continuar utilizando o Totten.",
        isMasterExempt: false,
        entitlements,
      };
    }

    return {
      isBlocked: false,
      status: "TRIAL",
      plan,
      daysRemaining,
      isMasterExempt: false,
      entitlements,
    };
  }

  // 3. Suspenso, Cancelado, Inativo ou em Atraso
  if (
    status === "SUSPENDED" ||
    status === "CANCELLED" ||
    status === "PAST_DUE" ||
    status === "INACTIVE"
  ) {
    const due = computeDueStatus(org.current_period_end, status, false);
    const currentPeriodEndIso = org.current_period_end
      ? org.current_period_end.toISOString()
      : null;

    const reasonByStatus: Record<"PAST_DUE" | "CANCELLED" | "SUSPENDED" | "INACTIVE", string> = {
      PAST_DUE:
        "Identificamos uma pendência no pagamento da sua assinatura. Regularize para reativar o acesso.",
      CANCELLED:
        "Sua assinatura foi cancelada por falta de renovação. Seus dados continuam preservados — escolha um plano para reativar sua conta.",
      SUSPENDED:
        "O acesso da sua conta está temporariamente suspenso. Regularize sua assinatura ou fale com o suporte para reativar.",
      INACTIVE:
        "Sua assinatura está inativa no momento. Escolha um plano para voltar a utilizar o Totten.",
    };

    return {
      isBlocked: true,
      status,
      plan,
      reason: reasonByStatus[status],
      isMasterExempt: false,
      entitlements,
      currentPeriodEnd: currentPeriodEndIso,
      isOverdue: due.isOverdue,
      isExpiringSoon: due.isExpiringSoon,
      overdueDays: due.overdueDays,
      graceDaysLeft: status === "PAST_DUE" ? 0 : due.graceDaysLeft,
      daysUntilDue: due.daysUntilDue,
    };
  }

  return {
    isBlocked: false,
    status: "ACTIVE",
    plan,
    isMasterExempt: false,
    entitlements,
  };
}

