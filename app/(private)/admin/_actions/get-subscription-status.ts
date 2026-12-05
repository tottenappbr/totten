"use server";

import { getCurrentAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolvePlanEntitlements } from "@/lib/plans";
import { checkOrganizationSubscription, type SubscriptionAccess } from "@/lib/server/services/subscription/subscription-guard";

export async function getSubscriptionStatusAction(): Promise<SubscriptionAccess> {
  const admin = await getCurrentAdmin();
  if (!admin || !admin.organizationId) {
    return {
      isBlocked: false,
      status: "ACTIVE",
      plan: "UNKNOWN",
      isMasterExempt: false,
      entitlements: resolvePlanEntitlements({ plan: "BASIC", status: "ACTIVE" }),
    };
  }

  const shouldCheckMemberActive =
    admin.role !== "OWNER" && !admin.isSystemOwner;

  const [access, dbAdmin] = await Promise.all([
    checkOrganizationSubscription(admin.organizationId),
    shouldCheckMemberActive
      ? prisma.admin.findUnique({
          where: { id: admin.id },
          select: { active: true },
        })
      : Promise.resolve(null),
  ]);

  if (dbAdmin && !dbAdmin.active) {
    return {
      ...access,
      isBlocked: true,
      isMemberDeactivated: true,
      reason:
        "Seu acesso está pausado no momento (desativado ou fora do limite de profissionais do plano atual). Fale com o administrador da clínica.",
    };
  }

  return access;
}

