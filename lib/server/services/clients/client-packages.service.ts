// lib/server/services/clients/client-packages.service.ts
import { getTenantPrisma } from "@/lib/prisma";
import { isPackageExpired } from "@/lib/date-utils";
import { PackageService } from "@/lib/server/services/packages/package.service";

export class ClientPackagesService {
  /**
   * Busca e formata a lista de pacotes de um cliente específico.
   */
  static async getClientPackages(organizationId: string, clientId: string) {
    const prisma = getTenantPrisma(organizationId);

    // Retoma pausas agendadas e garante que pacotes vencidos estejam atualizados antes de listar
    await PackageService.processScheduledPackageResumes(organizationId).catch(
      console.error,
    );
    await PackageService.processExpiredPackages(organizationId).catch(
      console.error,
    );

    // Valida se o cliente pertence à organização do admin
    const client = await prisma.client.findFirst({
      where: {
        id: clientId,
        organization_id: organizationId,
      },
      select: { id: true },
    });

    if (!client) {
      throw new Error("CLIENT_NOT_FOUND");
    }

    const packages = await prisma.package.findMany({
      where: {
        client_id: clientId,
        organization_id: organizationId,
      },
      select: {
        id: true,
        name: true,
        total_sessions: true,
        used_sessions: true,
        price: true,
        active: true,
        service_id: true,
        created_at: true,
        expires_at: true,
        paused_at: true,
        pause_reason: true,
        pause_until: true,
        paused_remaining_days: true,
        package_template: {
          select: {
            name: true,
            validity_days: true,
          },
        },
        check_ins: {
          where: { deleted_at: null },
          select: {
            date_time: true,
          },
          orderBy: {
            date_time: "asc",
          },
        },
      },
      orderBy: {
        created_at: "desc",
      },
    });

    const formattedPackages = packages.map((pkg) => {
      const expiresAt = pkg.expires_at ? pkg.expires_at.toISOString() : null;
      const isExpired = isPackageExpired(pkg.expires_at);

      return {
        id: pkg.id,
        name: pkg.package_template?.name || pkg.name,
        total_sessions: pkg.total_sessions,
        used_sessions: pkg.used_sessions,
        price: pkg.price,
        active: pkg.active,
        service_id: pkg.service_id,
        created_at: pkg.created_at.toISOString(),
        expiresAt,
        isExpired,
        pausedAt: pkg.paused_at ? pkg.paused_at.toISOString() : null,
        pauseReason: pkg.pause_reason ?? null,
        pauseUntil: pkg.pause_until ? pkg.pause_until.toISOString() : null,
        pausedRemainingDays: pkg.paused_remaining_days ?? null,
        validityDays: pkg.package_template?.validity_days ?? null,
        sessionDates: pkg.check_ins.map((checkin) =>
          checkin.date_time.toISOString(),
        ),
      };
    });

    return formattedPackages;
  }
}
