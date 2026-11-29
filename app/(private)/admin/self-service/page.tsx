// app/(private)/admin/self-service/page.tsx
import { getSelfServiceSettingsAction } from "@/app/actions/settings";
import { requireAuth } from "@/lib/auth";
import { getOrganizationEntitlements } from "@/lib/server/services/subscription/entitlements";
import { RulesAndHoursForm } from "./_components/rules-form";
import { AdminHeader } from "@/app/(private)/admin/_components/admin-header";

export const dynamic = "force-dynamic";

export default async function SelfServicePage() {
  const admin = await requireAuth();
  const [response, entitlements] = await Promise.all([
    getSelfServiceSettingsAction(),
    getOrganizationEntitlements(admin.organizationId),
  ]);

  // Extrai os dados se a requisição for bem-sucedida
  const initialData =
    response.success && response.data ? response.data : undefined;

  return (
    <>
      <AdminHeader title="Regras e Horários" />

      <div className="flex flex-col gap-6 p-4 md:p-6 max-w-400 mx-auto w-full pb-24 md:pb-6 animate-in fade-in duration-500 min-h-[calc(100vh-100px)]">
        <RulesAndHoursForm
          initialData={initialData}
          hasSelfService={entitlements.hasSelfService}
        />
      </div>
    </>
  );
}
