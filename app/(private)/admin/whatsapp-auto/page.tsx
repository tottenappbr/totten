import { requireAuth } from "@/lib/auth";
import { getOrganizationEntitlements } from "@/lib/server/services/subscription/entitlements";
import { AdminHeader } from "@/app/(private)/admin/_components/admin-header";
import { PlanUpgradeGate } from "@/app/(private)/admin/_components/plan-upgrade-gate";
import { WhatsAppAutomationView } from "./_components/whatsapp-automation-view";

export const dynamic = "force-dynamic";

export default async function WhatsAppAutoPage() {
  const admin = await requireAuth();
  const entitlements = await getOrganizationEntitlements(admin.organizationId);

  if (!entitlements.hasSelfService) {
    return (
      <>
        <AdminHeader title="WhatsApp Automático" />
        <PlanUpgradeGate
          feature="self_service"
          currentPlan={entitlements.effectivePlan}
          isTrial={entitlements.isTrial}
        />
      </>
    );
  }

  return (
    <>
      <AdminHeader title="WhatsApp Automático" />
      <div className="flex flex-col gap-6 p-4 md:p-6 max-w-400 mx-auto w-full pb-36 md:pb-12 relative animate-in fade-in duration-500 min-h-[calc(100vh-100px)]">
        <WhatsAppAutomationView useMobileBottomNav />
      </div>
    </>
  );
}
