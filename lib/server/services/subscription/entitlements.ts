import { ForbiddenError } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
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

/**
 * Garante de forma não-destrutiva que os acessos ativos da organização
 * respeitem o limite de profissionais do plano vigente.
 * Nunca desativa o OWNER nem exclui dados/histórico: apenas marca colaboradores excedentes como active=false.
 */
export async function enforceOrganizationProfessionalLimit(
  organizationId: string,
): Promise<{
  deactivatedCount: number;
  activeCount: number;
  maxProfessionals: number;
}> {
  const entitlements = await getOrganizationEntitlements(organizationId);

  if (entitlements.isMasterExempt) {
    return {
      deactivatedCount: 0,
      activeCount: 0,
      maxProfessionals: entitlements.maxProfessionals,
    };
  }

  const activeAdmins = await prisma.admin.findMany({
    where: {
      active: true,
      organizations: { some: { id: organizationId } },
    },
    orderBy: { created_at: "asc" },
    select: {
      id: true,
      role: true,
    },
  });

  if (activeAdmins.length <= entitlements.maxProfessionals) {
    return {
      deactivatedCount: 0,
      activeCount: activeAdmins.length,
      maxProfessionals: entitlements.maxProfessionals,
    };
  }

  const owners = activeAdmins.filter((m) => m.role === "OWNER");
  const collaborators = activeAdmins.filter((m) => m.role !== "OWNER");
  const allowedCollaborators = Math.max(
    0,
    entitlements.maxProfessionals - owners.length,
  );
  const excessIds = collaborators.slice(allowedCollaborators).map((m) => m.id);

  if (excessIds.length > 0) {
    await prisma.admin.updateMany({
      where: { id: { in: excessIds } },
      data: { active: false },
    });
  }

  return {
    deactivatedCount: excessIds.length,
    activeCount: activeAdmins.length - excessIds.length,
    maxProfessionals: entitlements.maxProfessionals,
  };
}
