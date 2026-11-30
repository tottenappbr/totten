export const MP_SUBSCRIPTION_PLANS = {
  monthly: {
    basic: {
      name: "Plano Básico",
      planId: "basic",
      cycle: "monthly",
      price: 29.9,
      preapprovalPlanId: "dc195b1e2c1647eea28781279b3c3d80",
    },
    medium: {
      name: "Plano Padrão",
      planId: "medium",
      cycle: "monthly",
      price: 49.9,
      preapprovalPlanId: "52c880180792452f8b2f574a7563b66a",
    },
    advanced: {
      name: "Plano Avançado",
      planId: "advanced",
      cycle: "monthly",
      price: 89.9,
      preapprovalPlanId: "9e27233c2d194258bd92a263b2707e6d",
    },
  },
  yearly: {
    basic: {
      name: "Plano Básico Anual",
      planId: "basic",
      cycle: "yearly",
      price: 299.0,
      preapprovalPlanId: "3da5f8375e664650b096546dd7d2c1b7",
    },
    medium: {
      name: "Plano Padrão Anual",
      planId: "medium",
      cycle: "yearly",
      price: 499.0,
      preapprovalPlanId: "4c3b566593d345728e9da8ceb008fea5",
    },
    advanced: {
      name: "Plano Avançado Anual",
      planId: "advanced",
      cycle: "yearly",
      price: 899.0,
      preapprovalPlanId: "cf8d434ea7424dcebe64ed34ec3b620a",
    },
  },
} as const;

export type PlanType = "basic" | "medium" | "advanced";
export type BillingCycle = "monthly" | "yearly";

/**
 * Localiza o plano oficial e o ciclo de cobrança a partir do preapproval_plan_id do Mercado Pago.
 */
export function findPlanByPreapprovalId(preapprovalPlanId?: string | null): {
  plan: "BASIC" | "MEDIUM" | "ADVANCED";
  planId: PlanType;
  cycle: BillingCycle;
} | null {
  if (!preapprovalPlanId) return null;

  const cycles: BillingCycle[] = ["monthly", "yearly"];
  const planKeys: PlanType[] = ["basic", "medium", "advanced"];

  for (const cycle of cycles) {
    for (const planKey of planKeys) {
      const cfg = MP_SUBSCRIPTION_PLANS[cycle][planKey];
      if (cfg.preapprovalPlanId === preapprovalPlanId) {
        return {
          plan: planKey.toUpperCase() as "BASIC" | "MEDIUM" | "ADVANCED",
          planId: planKey,
          cycle,
        };
      }
    }
  }

  return null;
}

/**
 * Interpreta o external_reference enviado no checkout do Mercado Pago.
 * Suporta tanto o formato composto "orgId|PLAN|cycle" quanto o formato legado "orgId".
 */
export function parseSubscriptionExternalReference(ref?: string | null): {
  organizationId: string;
  plan?: "BASIC" | "MEDIUM" | "ADVANCED";
  cycle?: BillingCycle;
} | null {
  if (!ref || typeof ref !== "string") return null;
  const parts = ref.trim().split("|");
  const organizationId = parts[0]?.trim();
  if (!organizationId) return null;

  const rawPlan = parts[1]?.trim().toUpperCase();
  const plan =
    rawPlan === "BASIC" || rawPlan === "MEDIUM" || rawPlan === "ADVANCED"
      ? rawPlan
      : undefined;

  const rawCycle = parts[2]?.trim().toLowerCase();
  const cycle: BillingCycle | undefined =
    rawCycle === "yearly" ? "yearly" : rawCycle === "monthly" ? "monthly" : undefined;

  return { organizationId, plan, cycle };
}

