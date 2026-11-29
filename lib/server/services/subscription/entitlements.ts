import { ForbiddenError } from "@/lib/auth";
import {
  FEATURE_META,
  OFFICIAL_PLANS,
  resolvePlanEntitlements,
  type PlanEntitlements,
  type PlanFeature,
} from "@/lib/plans";
import {
  checkOrganizationSubscription,
  type SubscriptionAccess,
} from "@/lib/server/services/subscription/subscription-guard";

export type OrganizationEntitlements = PlanEntitlements & {
  isBlocked: boolean;
  status: SubscriptionAccess["status"];
};

export function hasFeatureInEntitlements(
  entitlements: PlanEntitlements,
  feature: PlanFeature,
): boolean {
  switch (feature) {
    case "finance":
      return entitlements.hasFinance;
    case "loyalty":
      return entitlements.hasLoyalty;
    case "self_service":
      return entitlements.hasSelfService;
    default:
      return false;
  }
}

export async function getOrganizationEntitlements(
  organizationId: string,
): Promise<OrganizationEntitlements> {
  const access = await checkOrganizationSubscription(organizationId);
  const resolved =
    access.entitlements ??
    resolvePlanEntitlements({
      plan: access.plan,
      status: access.status,
      isMasterExempt: access.isMasterExempt,
    });

  return {
    ...resolved,
    isBlocked: access.isBlocked,
    status: access.status,
  };
}

export async function organizationHasFeature(
  organizationId: string,
  feature: PlanFeature,
): Promise<boolean> {
  const entitlements = await getOrganizationEntitlements(organizationId);
  return hasFeatureInEntitlements(entitlements, feature);
}

export async function assertOrganizationFeature(
  organizationId: string,
  feature: PlanFeature,
): Promise<OrganizationEntitlements> {
  const entitlements = await getOrganizationEntitlements(organizationId);

  if (!hasFeatureInEntitlements(entitlements, feature)) {
    const meta = FEATURE_META[feature];
    const requiredPlanName = OFFICIAL_PLANS[meta.requiredPlan].name;
    const prefix =
      meta.requiredPlan === "ADVANCED" ? "está disponível no" : "está disponível a partir do";
    throw new ForbiddenError(
      `O módulo ${meta.moduleName} ${prefix} ${requiredPlanName}.`,
    );
  }

  return entitlements;
}
