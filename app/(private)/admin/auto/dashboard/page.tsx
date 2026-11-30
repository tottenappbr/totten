import { requireAuth } from "@/lib/auth";
import { getTenantPrisma, prisma as basePrisma } from "@/lib/prisma";
import { AdminHeader } from "@/app/(private)/admin/_components/admin-header";
import { AutoDashboardClient } from "./auto-dashboard-client";
import { AppointmentStatus } from "@prisma/client";
import { getOrganizationEntitlements } from "@/lib/server/services/subscription/entitlements";
import { PlanUpgradeGate } from "@/app/(private)/admin/_components/plan-upgrade-gate";
import { runAppointmentLifecycleChecks } from "@/lib/server/services/appointments/appointment-lifecycle.service";
import {
  mergeWhatsAppAutomationConfig,
  type WhatsAppAutomationConfig,
} from "@/lib/server/integrations/whatsapp/types";
import { hasValidBioLinks, hasValidProSite } from "@/lib/custom-page-utils";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Dashboard de Autoatendimento | Totten",
};

export default async function AutoDashboardPage() {
  const admin = await requireAuth();
  const entitlements = await getOrganizationEntitlements(admin.organizationId);

  if (!entitlements.hasSelfService) {
    return (
      <>
        <AdminHeader title="Dashboard de Autoatendimento" />
        <PlanUpgradeGate
          feature="self_service"
          currentPlan={entitlements.effectivePlan}
          isTrial={entitlements.isTrial}
        />
      </>
    );
  }

  await runAppointmentLifecycleChecks(admin.organizationId).catch((err) =>
    console.error("[AutoDashboardPage] Erro ao executar lifecycle:", err)
  );

  const prisma = getTenantPrisma(admin.organizationId);
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [
    totalSelfService,
    pendingRequests,
    approvedSelfService,
    paidPixAppointments,
    recentPending,
    orgSettings,
    organization,
    onlineServicesCount,
    onlinePackagesCount,
    openWorkingHoursCount,
    activeProfessionalsCount,
  ] = await Promise.all([
    prisma.appointment.count({
      where: {
        organization_id: admin.organizationId,
        client: {
          source: "SELF_SERVICE",
        },
      },
    }),
    prisma.appointment.count({
      where: {
        organization_id: admin.organizationId,
        status: AppointmentStatus.SOLICITADO,
      },
    }),
    prisma.appointment.count({
      where: {
        organization_id: admin.organizationId,
        client: {
          source: "SELF_SERVICE",
        },
        status: { in: [AppointmentStatus.CONFIRMADO, AppointmentStatus.REALIZADO] },
      },
    }),
    prisma.appointment.aggregate({
      where: {
        organization_id: admin.organizationId,
        created_at: { gte: startOfMonth },
        mp_payment_status: "approved",
      },
      _sum: {
        snapshot_service_price: true,
      },
    }),
    prisma.appointment.findMany({
      where: {
        organization_id: admin.organizationId,
        status: AppointmentStatus.SOLICITADO,
      },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            phone_whatsapp: true,
          },
        },
        service: {
          select: {
            name: true,
          },
        },
        professional: {
          select: {
            display_name: true,
          },
        },
      },
      orderBy: { date_time: "asc" },
      take: 6,
    }),
    prisma.settings.findUnique({
      where: { organization_id: admin.organizationId },
      select: {
        pix_payment_type: true,
        mp_user_id: true,
        mp_access_token: true,
        require_prepayment: true,
        pix_key: true,
        pix_expiration_minutes: true,
        show_packages: true,
        whatsapp_automation_config: true,
      },
    }),
    basePrisma.organization.findUnique({
      where: { id: admin.organizationId },
      select: {
        slug: true,
        name: true,
        link_bio: {
          select: {
            profile_image_url: true,
            logo_url: true,
            profile_config: true,
            social_links: true,
            professional_site_config: true,
          },
        },
      },
    }),
    prisma.service.count({
      where: { active: true, available_online: true },
    }),
    prisma.packageTemplate.count({
      where: { active: true, available_online: true },
    }),
    prisma.workingHour.count({
      where: { is_open: true },
    }),
    basePrisma.admin.count({
      where: {
        active: true,
        organizations: { some: { id: admin.organizationId } },
      },
    }),
  ]);

  const totalPixDepositsMonth =
    Number(paidPixAppointments._sum.snapshot_service_price || 0) / 2;

  const conversionRate =
    totalSelfService > 0
      ? Math.round((approvedSelfService / totalSelfService) * 100)
      : 0;

  const linkBio = organization?.link_bio;
  const profileConfig = (linkBio?.profile_config as any) || {};
  const socialLinks = (linkBio?.social_links as any) || {};
  const proSiteConfig = (linkBio?.professional_site_config as any) || {};

  const globalReady = Boolean(
    organization?.name &&
      organization.name.trim().length >= 3 &&
      (linkBio?.profile_image_url?.trim() || linkBio?.logo_url?.trim())
  );
  const showPackages = orgSettings?.show_packages ?? true;
  const bookingReady =
    globalReady &&
    onlineServicesCount > 0 &&
    !(showPackages && onlinePackagesCount === 0) &&
    activeProfessionalsCount > 0;
  const bioReady = globalReady && hasValidBioLinks(socialLinks?.links);
  const siteReady =
    globalReady && hasValidProSite(proSiteConfig, profileConfig?.bannerImage);

  const waConfig = mergeWhatsAppAutomationConfig(
    (orgSettings?.whatsapp_automation_config as Partial<WhatsAppAutomationConfig> | null) || null
  );
  const clientRules = Object.values(waConfig.client);
  const proRules = Object.values(waConfig.professional);

  const data = {
    metrics: {
      totalSelfService,
      pendingRequests,
      approvedSelfService,
      conversionRate,
      totalPixDepositsMonth,
    },
    settings: {
      isMercadoPagoActive: Boolean(
        (orgSettings?.mp_user_id || orgSettings?.mp_access_token) &&
          orgSettings?.pix_payment_type === "MERCADO_PAGO"
      ),
      requirePrepayment: orgSettings?.require_prepayment ?? true,
      pixKey: orgSettings?.pix_key || "",
      pixExpirationMinutes: orgSettings?.pix_expiration_minutes ?? 20,
    },
    channels: {
      slug: organization?.slug || "",
      globalReady,
      bookingReady,
      bioReady,
      siteReady,
      hasOpenSchedule: openWorkingHoursCount > 0,
      onlineServicesCount,
      onlinePackagesCount,
    },
    whatsappAuto: {
      connectionStatus: waConfig.connection.status,
      clientActiveCount: clientRules.filter((r) => r.enabled).length,
      clientTotalCount: clientRules.length,
      professionalActiveCount: proRules.filter((r) => r.enabled).length,
      professionalTotalCount: proRules.length,
      reminderEnabled: waConfig.client.reminder.enabled,
      reminderHoursBefore: waConfig.client.reminder.hoursBefore,
      confirmationEnabled: waConfig.client.confirmation.enabled,
      birthdayEnabled: waConfig.client.birthday.enabled,
    },
    recentPending: JSON.parse(JSON.stringify(recentPending)),
  };

  return (
    <>
      <AdminHeader title="Dashboard de Autoatendimento" />
      <div className="flex flex-col gap-6 p-4 md:p-6 max-w-400 mx-auto w-full pb-24 md:pb-6 relative animate-in fade-in duration-500 min-h-[calc(100vh-100px)]">
        <AutoDashboardClient initialData={data} />
      </div>
    </>
  );
}
