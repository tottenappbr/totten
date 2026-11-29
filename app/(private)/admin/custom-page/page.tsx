import { requireAuth } from "@/lib/auth";
import { getOrganizationEntitlements } from "@/lib/server/services/subscription/entitlements";
import { AdminHeader } from "@/app/(private)/admin/_components/admin-header";
import { PlanUpgradeGate } from "@/app/(private)/admin/_components/plan-upgrade-gate";
import { CustomPageClient } from "./_components/custom-page-client";

export const dynamic = "force-dynamic";

export default async function CustomPage() {
  const admin = await requireAuth();
  const entitlements = await getOrganizationEntitlements(admin.organizationId);

  if (!entitlements.hasSelfService) {
    return (
      <>
        <AdminHeader title="Página Personalizada" />
        <PlanUpgradeGate
          feature="self_service"
          currentPlan={entitlements.effectivePlan}
          isTrial={entitlements.isTrial}
        />
      </>
    );
  }

  return <CustomPageClient />;
}
