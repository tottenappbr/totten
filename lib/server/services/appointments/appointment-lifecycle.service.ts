import { AppointmentStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { PackageService } from "@/lib/server/services/packages/package.service";
import { processPackagesExpiringTodayAlerts } from "@/lib/server/services/packages/package-expiry-alerts.service";

/**
 * Cancela automaticamente agendamentos SOLICITADO cujo PIX expirou sem pagamento
 * e devolve o horário para a agenda.
 */
export async function expirePendingPixAppointments(
  organizationId?: string,
): Promise<{ expiredCount: number }> {
  const now = new Date();

  const expiredCandidates = await prisma.appointment.findMany({
    where: {
      ...(organizationId ? { organization_id: organizationId } : {}),
      status: AppointmentStatus.SOLICITADO,
      mp_payment_id: { not: null },
      OR: [
        { mp_payment_status: null },
        { mp_payment_status: { not: "approved" } },
      ],
      pix_expires_at: { lte: now },
    },
    select: {
      id: true,
      observations: true,
    },
    take: 200,
  });

  if (expiredCandidates.length === 0) {
    return { expiredCount: 0 };
  }

  let expiredCount = 0;
  for (const appt of expiredCandidates) {
    const note = "[Cancelado automaticamente: PIX não pago dentro do prazo]";
    const newObservations = appt.observations
      ? `${appt.observations}\n${note}`
      : note;

    const updated = await prisma.appointment.updateMany({
      where: {
        id: appt.id,
        status: AppointmentStatus.SOLICITADO,
      },
      data: {
        status: AppointmentStatus.CANCELADO,
        mp_payment_status: "expired",
        observations: newObservations,
      },
    });
    expiredCount += updated.count;
  }

  return { expiredCount };
}

/**
 * Marca automaticamente agendamentos CONFIRMADO como REALIZADO quando ultrapassam
 * o horário final programado — apenas em organizações onde `auto_complete_after_end` está ativo.
 */
export async function autoCompleteElapsedAppointments(
  organizationId?: string,
): Promise<{ completedCount: number }> {
  const enabledOrgs = await prisma.settings.findMany({
    where: {
      ...(organizationId ? { organization_id: organizationId } : {}),
      auto_complete_after_end: true,
    },
    select: { organization_id: true },
  });

  if (enabledOrgs.length === 0) {
    return { completedCount: 0 };
  }

  const now = new Date();
  const lookbackStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const orgIds = enabledOrgs.map((s) => s.organization_id);

  const candidates = await prisma.appointment.findMany({
    where: {
      organization_id: { in: orgIds },
      status: AppointmentStatus.CONFIRMADO,
      date_time: {
        gte: lookbackStart,
        lte: now,
      },
    },
    select: {
      id: true,
      date_time: true,
      observations: true,
      snapshot_service_duration: true,
      service: { select: { duration: true } },
    },
    take: 300,
  });

  let completedCount = 0;
  for (const appt of candidates) {
    const durationMin = Number(
      appt.snapshot_service_duration ?? appt.service?.duration ?? 60,
    );
    const endTime = new Date(appt.date_time.getTime() + durationMin * 60000);
    if (now <= endTime) continue;

    const note = "[Concluído automaticamente após o horário final]";
    const newObservations = appt.observations
      ? `${appt.observations}\n${note}`
      : note;

    const updated = await prisma.appointment.updateMany({
      where: {
        id: appt.id,
        status: AppointmentStatus.CONFIRMADO,
      },
      data: {
        status: AppointmentStatus.REALIZADO,
        observations: newObservations,
      },
    });
    completedCount += updated.count;
  }

  return { completedCount };
}

/**
 * Executa as verificações de ciclo de vida de agendamentos de forma não-bloqueante.
 */
export async function runAppointmentLifecycleChecks(
  organizationId?: string,
): Promise<{
  expiredCount: number;
  completedCount: number;
  resumedPackagesCount: number;
  expiredPackagesCount: number;
  expiringTodayAlertsCount: number;
}> {
  let expiredCount = 0;
  let completedCount = 0;
  let resumedPackagesCount = 0;
  let expiredPackagesCount = 0;
  let expiringTodayAlertsCount = 0;

  try {
    const pixRes = await expirePendingPixAppointments(organizationId);
    expiredCount = pixRes.expiredCount;
  } catch (err) {
    console.error("[LIFECYCLE expirePendingPixAppointments]", err);
  }

  try {
    const completeRes = await autoCompleteElapsedAppointments(organizationId);
    completedCount = completeRes.completedCount;
  } catch (err) {
    console.error("[LIFECYCLE autoCompleteElapsedAppointments]", err);
  }

  try {
    const resumeRes =
      await PackageService.processScheduledPackageResumes(organizationId);
    resumedPackagesCount = resumeRes.resumedPackagesCount;
  } catch (err) {
    console.error("[LIFECYCLE processScheduledPackageResumes]", err);
  }

  try {
    const pkgRes = await PackageService.processExpiredPackages(organizationId);
    expiredPackagesCount = pkgRes.expiredPackagesCount;
  } catch (err) {
    console.error("[LIFECYCLE processExpiredPackages]", err);
  }

  try {
    const alertRes = await processPackagesExpiringTodayAlerts(organizationId);
    expiringTodayAlertsCount = alertRes.alertedCount;
  } catch (err) {
    console.error("[LIFECYCLE processPackagesExpiringTodayAlerts]", err);
  }

  return {
    expiredCount,
    completedCount,
    resumedPackagesCount,
    expiredPackagesCount,
    expiringTodayAlertsCount,
  };
}
