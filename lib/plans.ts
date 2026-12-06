// lib/plans.ts

export type OfficialPlan = "BASIC" | "MEDIUM" | "ADVANCED";

export interface PlanConfig {
  id: OfficialPlan;
  key: "basic" | "medium" | "advanced";
  name: "Plano Básico" | "Plano Padrão" | "Plano Avançado";
  shortName: "Básico" | "Padrão" | "Avançado";
  badgeClass: string;
}

export const OFFICIAL_PLANS: Record<OfficialPlan, PlanConfig> = {
  BASIC: {
    id: "BASIC",
    key: "basic",
    name: "Plano Básico",
    shortName: "Básico",
    badgeClass: "border-blue-500/30 text-blue-700 dark:text-blue-300 bg-blue-500/10",
  },
  MEDIUM: {
    id: "MEDIUM",
    key: "medium",
    name: "Plano Padrão",
    shortName: "Padrão",
    badgeClass: "border-purple-500/30 text-purple-700 dark:text-purple-300 bg-purple-500/10",
  },
  ADVANCED: {
    id: "ADVANCED",
    key: "advanced",
    name: "Plano Avançado",
    shortName: "Avançado",
    badgeClass: "border-emerald-500/30 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10",
  },
};

export const PLAN_PRICES: Record<OfficialPlan, { monthly: number; yearly: number }> = {
  BASIC: { monthly: 29.9, yearly: 299.0 },
  MEDIUM: { monthly: 49.9, yearly: 499.0 },
  ADVANCED: { monthly: 89.9, yearly: 899.0 },
};

export const PLAN_RANK: Record<OfficialPlan, number> = {
  BASIC: 1,
  MEDIUM: 2,
  ADVANCED: 3,
};

export type PlanFeature = "finance" | "loyalty" | "self_service";

export interface PlanEntitlements {
  effectivePlan: OfficialPlan;
  accessPlanOverride?: OfficialPlan | null;
  isTrial: boolean;
  isMasterExempt: boolean;
  maxProfessionals: number;
  maxActivePackagesPerClient: number | null;
  hasFinance: boolean;
  hasLoyalty: boolean;
  hasSelfService: boolean;
}

export const PLAN_LIMITS: Record<
  OfficialPlan,
  {
    maxProfessionals: number;
    maxActivePackagesPerClient: number | null;
    hasFinance: boolean;
    hasLoyalty: boolean;
    hasSelfService: boolean;
  }
> = {
  BASIC: {
    maxProfessionals: 1,
    maxActivePackagesPerClient: 1,
    hasFinance: true,
    hasLoyalty: false,
    hasSelfService: false,
  },
  MEDIUM: {
    maxProfessionals: 4,
    maxActivePackagesPerClient: 3,
    hasFinance: true,
    hasLoyalty: true,
    hasSelfService: false,
  },
  ADVANCED: {
    maxProfessionals: 30,
    maxActivePackagesPerClient: null,
    hasFinance: true,
    hasLoyalty: true,
    hasSelfService: true,
  },
};

export const FEATURE_META: Record<
  PlanFeature,
  {
    requiredPlan: OfficialPlan;
    moduleName: string;
    title: string;
    description: string;
    highlights: string[];
  }
> = {
  finance: {
    requiredPlan: "BASIC",
    moduleName: "Financeiro",
    title: "Módulo Financeiro incluso a partir do Plano Básico",
    description:
      "Controle entradas, saídas, contas a receber, taxas de operadoras e resultados da sua clínica em um só lugar.",
    highlights: [
      "Dashboard financeiro com receitas, despesas e lucro líquido",
      "Extrato completo de movimentações e baixa rápida",
      "Contas a receber com controle de vencimentos",
      "Configuração de formas de pagamento, taxas e prazos D+X",
    ],
  },
  loyalty: {
    requiredPlan: "MEDIUM",
    moduleName: "Programa de Fidelidade",
    title: "Programa de Fidelidade disponível a partir do Plano Padrão",
    description:
      "Engaje e fidelize seus clientes com pontos automáticos por check-in ou agendamento e vouchers de recompensa.",
    highlights: [
      "Pontuação automática em check-ins e agendamentos",
      "Catálogo de recompensas e vouchers personalizados",
      "Painel de clientes participantes na Área do Cliente",
    ],
  },
  self_service: {
    requiredPlan: "ADVANCED",
    moduleName: "Autoatendimento",
    title: "Autoatendimento disponível no Plano Avançado",
    description:
      "Ofereça página personalizada, site profissional e agendamento online para seus clientes reservarem horários a qualquer hora.",
    highlights: [
      "Página Personalizada (Link na Bio) e Site Profissional exclusivos",
      "Autoagendamento online 24h integrado à sua agenda",
      "Dashboard de conversão e fila de solicitações pendentes",
      "Até 30 profissionais e pacotes ativos ilimitados por cliente",
    ],
  },
};

/**
 * Resolve as permissões e limites reais de uma organização.
 * - Master Exempt: acesso completo (ADVANCED)
 * - accessPlanOverride: libera recursos do plano definido como exceção sem alterar a cobrança
 * - TRIAL: acesso equivalente ao Plano Padrão (MEDIUM)
 * - Caso contrário: segue o plano contratado normalizado
 */
export function resolvePlanEntitlements(params: {
  plan?: string | null;
  status?: string | null;
  isMasterExempt?: boolean;
  accessPlanOverride?: string | null;
}): PlanEntitlements {
  if (params.isMasterExempt) {
    return {
      effectivePlan: "ADVANCED",
      accessPlanOverride: null,
      isTrial: false,
      isMasterExempt: true,
      ...PLAN_LIMITS.ADVANCED,
    };
  }

  const normalizedStatus = (params.status || "").toUpperCase().trim();
  const isTrialStatus = normalizedStatus === "TRIAL";

  if (params.accessPlanOverride && params.accessPlanOverride.trim() !== "") {
    const overridePlan = normalizePlan(params.accessPlanOverride);
    return {
      effectivePlan: overridePlan,
      accessPlanOverride: overridePlan,
      isTrial: isTrialStatus,
      isMasterExempt: false,
      ...PLAN_LIMITS[overridePlan],
    };
  }

  if (isTrialStatus) {
    return {
      effectivePlan: "MEDIUM",
      accessPlanOverride: null,
      isTrial: true,
      isMasterExempt: false,
      ...PLAN_LIMITS.MEDIUM,
    };
  }

  const effectivePlan = normalizePlan(params.plan);
  return {
    effectivePlan,
    accessPlanOverride: null,
    isTrial: false,
    isMasterExempt: false,
    ...PLAN_LIMITS[effectivePlan],
  };
}

/**
 * Normaliza qualquer valor armazenado (inclusive valores legados como "TRIAL", "ACTIVE", "FULL")
 * para um dos três planos oficiais: "BASIC", "MEDIUM" ou "ADVANCED".
 */
export function normalizePlan(plan?: string | null): OfficialPlan {
  if (!plan) return "ADVANCED";
  const upper = plan.toUpperCase().trim();
  if (upper === "BASIC" || upper === "BASICO" || upper === "BÁSICO") return "BASIC";
  if (upper === "MEDIUM" || upper === "PADRAO" || upper === "PADRÃO") return "MEDIUM";
  if (upper === "ADVANCED" || upper === "AVANCADO" || upper === "AVANÇADO") return "ADVANCED";
  // Casos legados ("TRIAL", "ACTIVE", "FULL", "MASTER", etc.)
  return "ADVANCED";
}

/**
 * Retorna o nome formatado oficial do plano: "Plano Básico", "Plano Padrão" ou "Plano Avançado".
 */
export function formatPlanName(plan?: string | null): string {
  const norm = normalizePlan(plan);
  return OFFICIAL_PLANS[norm].name;
}

/**
 * Retorna o nome curto do plano: "Básico", "Padrão" ou "Avançado".
 */
export function formatPlanShortName(plan?: string | null): string {
  const norm = normalizePlan(plan);
  return OFFICIAL_PLANS[norm].shortName;
}

export const SUBSCRIPTION_GRACE_DAYS = 3;
export const SUBSCRIPTION_AUTO_CANCEL_DAYS = 10;

export interface DueStatus {
  isOverdue: boolean;
  isExpiringSoon: boolean;
  overdueDays: number;
  daysUntilDue: number | null;
  graceDaysLeft: number | null;
}

/**
 * Calcula se uma assinatura ACTIVE já passou da data de vencimento (`currentPeriodEnd`),
 * quantos dias está em atraso e quantos dias restam dentro da carência de 3 dias.
 */
export function computeDueStatus(
  currentPeriodEnd?: Date | string | null,
  status?: string | null,
  isMasterExempt?: boolean,
): DueStatus {
  const empty: DueStatus = {
    isOverdue: false,
    isExpiringSoon: false,
    overdueDays: 0,
    daysUntilDue: null,
    graceDaysLeft: null,
  };

  if (isMasterExempt || !currentPeriodEnd) return empty;
  const normalizedStatus = (status || "").toUpperCase().trim();
  if (normalizedStatus !== "ACTIVE" && normalizedStatus !== "PAST_DUE") {
    return empty;
  }

  const endDate =
    currentPeriodEnd instanceof Date ? currentPeriodEnd : new Date(currentPeriodEnd);
  if (Number.isNaN(endDate.getTime())) return empty;

  const nowMs = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const diffMs = endDate.getTime() - nowMs;

  if (normalizedStatus === "PAST_DUE") {
    if (diffMs < 0) {
      const overdueDays = Math.max(1, Math.ceil(Math.abs(diffMs) / dayMs));
      return {
        isOverdue: true,
        isExpiringSoon: false,
        overdueDays,
        daysUntilDue: -overdueDays,
        graceDaysLeft: 0,
      };
    }
    return empty;
  }

  if (diffMs < 0) {
    const overdueDays = Math.max(1, Math.ceil(Math.abs(diffMs) / dayMs));
    const graceEndMs = endDate.getTime() + SUBSCRIPTION_GRACE_DAYS * dayMs;
    const graceDaysLeft = Math.max(0, Math.ceil((graceEndMs - nowMs) / dayMs));

    return {
      isOverdue: true,
      isExpiringSoon: false,
      overdueDays,
      daysUntilDue: -overdueDays,
      graceDaysLeft,
    };
  }

  const daysUntilDue = Math.floor(diffMs / dayMs);
  return {
    isOverdue: false,
    isExpiringSoon: daysUntilDue <= 3,
    overdueDays: 0,
    daysUntilDue,
    graceDaysLeft: null,
  };
}

/**
 * Retorna o status de assinatura formatado em português.
 */
export function formatSubscriptionStatus(
  status?: string | null,
  trialDaysLeft?: number | null,
  currentPeriodEnd?: string | null
) {
  const s = (status || "TRIAL").toUpperCase().trim();
  if (s === "ACTIVE") {
    const due = computeDueStatus(currentPeriodEnd, s, false);
    if (due.isOverdue) {
      if (due.graceDaysLeft === 0) {
        return {
          label: `Inadimplente (${due.overdueDays}d)`,
          isTrial: false,
          badgeClass: "border-red-500/30 text-red-700 dark:text-red-300 bg-red-500/10",
        };
      }
      return {
        label: `Vencida há ${due.overdueDays} ${due.overdueDays === 1 ? "dia" : "dias"}`,
        isTrial: false,
        badgeClass: "border-orange-500/40 text-orange-700 dark:text-orange-300 bg-orange-500/15",
      };
    }

    if (due.isExpiringSoon && due.daysUntilDue !== null) {
      return {
        label: due.daysUntilDue === 0 ? "Vence hoje" : `Vence em ${due.daysUntilDue}d`,
        isTrial: false,
        badgeClass: "border-amber-500/30 text-amber-700 dark:text-amber-300 bg-amber-500/10",
      };
    }

    let label = "Assinatura Ativa";
    if (currentPeriodEnd) {
      const d = new Date(currentPeriodEnd);
      if (!isNaN(d.getTime())) {
        const day = d.getUTCDate().toString().padStart(2, "0");
        const month = (d.getUTCMonth() + 1).toString().padStart(2, "0");
        label = `Ativa (Vence ${day}/${month})`;
      }
    }
    return {
      label,
      isTrial: false,
      badgeClass: "border-emerald-500/30 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10",
    };
  }
  if (s === "TRIAL") {
    const days = trialDaysLeft ?? 0;
    return {
      label: days > 0 ? `Em Teste (${days}d restantes)` : "Teste Expirado",
      isTrial: true,
      badgeClass:
        days > 0
          ? "border-amber-500/30 text-amber-700 dark:text-amber-300 bg-amber-500/10"
          : "border-destructive/30 text-destructive bg-destructive/10",
    };
  }
  if (s === "PAST_DUE") {
    const due = computeDueStatus(currentPeriodEnd, "PAST_DUE", false);
    return {
      label:
        due.isOverdue && due.overdueDays > 0
          ? `Pagamento Pendente (${due.overdueDays}d)`
          : "Pagamento Pendente",
      isTrial: false,
      badgeClass:
        due.isOverdue && due.overdueDays > 0
          ? "border-red-500/30 text-red-700 dark:text-red-300 bg-red-500/10"
          : "border-orange-500/30 text-orange-700 dark:text-orange-300 bg-orange-500/10",
    };
  }
  if (s === "SUSPENDED") {
    return {
      label: "Acesso Suspenso",
      isTrial: false,
      badgeClass: "border-red-500/30 text-red-700 dark:text-red-300 bg-red-500/10",
    };
  }
  if (s === "CANCELLED") {
    return {
      label: "Assinatura Cancelada",
      isTrial: false,
      badgeClass: "border-red-500/30 text-red-700 dark:text-red-300 bg-red-500/10",
    };
  }
  if (s === "INACTIVE") {
    return {
      label: "Inativo",
      isTrial: false,
      badgeClass: "border-zinc-500/30 text-zinc-700 dark:text-zinc-300 bg-zinc-500/10",
    };
  }
  return {
    label: s,
    isTrial: false,
    badgeClass: "border-muted text-muted-foreground bg-muted/20",
  };
}

