import { prisma } from "@/lib/prisma";
import {
  SUBSCRIPTION_GRACE_DAYS,
  computeDueStatus,
  resolvePlanEntitlements,
  type PlanEntitlements,
} from "@/lib/plans";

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
    organizationId === "cmw6jrh6t0000cgxgwi7hi285" ||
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

  const status = (org.subscription_status || "TRIAL") as SubscriptionAccess["status"];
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
    return {
      isBlocked: true,
      status,
      plan,
      reason: "Identificamos uma pendência no pagamento da sua assinatura. Regularize para reativar o acesso.",
      isMasterExempt: false,
      entitlements,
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

