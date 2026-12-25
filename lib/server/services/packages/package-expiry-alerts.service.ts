// lib/server/services/packages/package-expiry-alerts.service.ts
import { prisma } from "@/lib/prisma";
import { PLATFORM_SUPPORT_EMAIL, sendPlatformEmail } from "@/lib/email";
import { sendPushToOrganizationAdmins } from "@/lib/server/services/notifications/web-push.service";
import {
  formatBrasiliaDate,
  getBrasiliaDateParts,
  getBrasiliaDayRange,
} from "@/lib/date-utils";

interface ClinicContact {
  to: string;
  recipientName: string;
  clinicName: string;
}

async function resolveClinicContact(
  organizationId: string,
): Promise<ClinicContact | null> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      name: true,
      settings: {
        select: {
          email_admin: true,
          responsible_display_name: true,
          responsible_first_name: true,
          responsible_name: true,
        },
      },
      admins: {
        where: { active: true },
        select: {
          email: true,
          display_name: true,
          first_name: true,
          role: true,
        },
        orderBy: { created_at: "asc" },
      },
    },
  });

  if (!org) return null;

  const owner =
    org.admins.find((a) => a.role === "OWNER") || org.admins[0] || null;
  const email = (org.settings?.email_admin || owner?.email || "").trim();
  if (!email || !email.includes("@")) {
    return null;
  }

  const recipientName =
    org.settings?.responsible_display_name ||
    org.settings?.responsible_first_name ||
    org.settings?.responsible_name ||
    owner?.display_name ||
    owner?.first_name ||
    "";

  return {
    to: email,
    recipientName,
    clinicName: org.name,
  };
}

/**
 * Dispara alerta imediato (E-mail + Web Push) quando um pacote/plano vence
 * e é bloqueado automaticamente. Deve ser chamado apenas uma vez após a
 * transição atômica active: true -> false.
 */
export async function notifyExpiredPackage(pkg: {
  id: string;
  name: string;
  organization_id: string;
  client_id: string;
  clientName: string;
  expires_at: Date | null;
  remainingSessions: number;
}): Promise<void> {
  const dateStr = pkg.expires_at
    ? formatBrasiliaDate(pkg.expires_at)
    : formatBrasiliaDate(new Date());

  const remainingLine =
    pkg.remainingSessions > 0
      ? `\n\nSaldo restante encerrado automaticamente: ${pkg.remainingSessions} sessão(ões).`
      : "";

  // 1. Web Push para os administradores da clínica (app instalado / navegador)
  await sendPushToOrganizationAdmins(pkg.organization_id, {
    title: "Plano/Pacote vencido e bloqueado",
    body: `${pkg.clientName} — "${pkg.name}" venceu em ${dateStr} e foi travado automaticamente.`,
    url: `/admin/clients/${pkg.client_id}`,
    tag: `pkg-expired-${pkg.id}`,
  }).catch((err) =>
    console.warn("[NOTIFY_EXPIRED_PACKAGE_PUSH]", pkg.id, err),
  );

  // 2. E-mail automático para a clínica
  try {
    const contact = await resolveClinicContact(pkg.organization_id);
    if (!contact) return;

    const body = `Olá, {{nome}}!

O plano/pacote "${pkg.name}" da cliente ${pkg.clientName} venceu em ${dateStr} e foi bloqueado automaticamente pelo Totten para novos check-ins e agendamentos.${remainingLine}

Você pode acessar a ficha do cliente para renovar o próximo ciclo em poucos cliques ou prorrogar a data de validade, caso deseje.`;

    await sendPlatformEmail({
      to: contact.to,
      recipientName: contact.recipientName,
      clinicName: contact.clinicName,
      subject: `Plano/Pacote vencido e bloqueado — ${pkg.clientName}`,
      body,
      ctaLabel: "Ver cliente e renovar plano",
      ctaUrl: `/admin/clients/${pkg.client_id}`,
      replyTo: PLATFORM_SUPPORT_EMAIL,
    });
  } catch (err) {
    console.warn("[NOTIFY_EXPIRED_PACKAGE_EMAIL]", pkg.id, err);
  }
}

/**
 * Envia alertas (E-mail + Web Push) para pacotes/planos que vencem HOJE (até às 23h59 Brasília).
 * - Só dispara a partir das 08:00 no horário de Brasília.
 * - Deduplicado por pacote/dia em Admin.dashboard_layout.package_expiry_alerts_sent
 *   (sem exigir migration de banco de dados).
 */
export async function processPackagesExpiringTodayAlerts(
  organizationId?: string,
): Promise<{ alertedCount: number }> {
  const now = new Date();
  const brParts = getBrasiliaDateParts(now);

  // Evita acordar a clínica de madrugada
  if (brParts.hour < 8) {
    return { alertedCount: 0 };
  }

  const { startOfDay, endOfDay } = getBrasiliaDayRange(now);
  const dateKey = `${brParts.year}-${String(brParts.month).padStart(2, "0")}-${String(brParts.day).padStart(2, "0")}`;
  const dateBr = `${String(brParts.day).padStart(2, "0")}/${String(brParts.month).padStart(2, "0")}/${brParts.year}`;

  const candidatesRaw = await prisma.package.findMany({
    where: {
      ...(organizationId ? { organization_id: organizationId } : {}),
      active: true,
      expires_at: {
        gte: startOfDay,
        lte: endOfDay,
      },
    },
    include: {
      client: { select: { name: true } },
    },
    orderBy: { expires_at: "asc" },
    take: organizationId ? 100 : 300,
  });

  const candidates = candidatesRaw.filter(
    (p) => p.used_sessions < p.total_sessions,
  );

  if (candidates.length === 0) {
    return { alertedCount: 0 };
  }

  // Agrupa por organização para deduplicar e enviar resumo por e-mail
  const byOrg = new Map<string, typeof candidates>();
  for (const pkg of candidates) {
    const list = byOrg.get(pkg.organization_id) || [];
    list.push(pkg);
    byOrg.set(pkg.organization_id, list);
  }

  let alertedCount = 0;

  for (const [orgId, orgPackages] of byOrg.entries()) {
    try {
      const orgAdmins = await prisma.admin.findMany({
        where: {
          active: true,
          organizations: { some: { id: orgId } },
        },
        select: {
          id: true,
          role: true,
          dashboard_layout: true,
        },
        orderBy: { created_at: "asc" },
      });

      const primaryAdmin =
        orgAdmins.find((a) => a.role === "OWNER") || orgAdmins[0];
      if (!primaryAdmin) continue;

      const currentLayout =
        primaryAdmin.dashboard_layout &&
        typeof primaryAdmin.dashboard_layout === "object" &&
        !Array.isArray(primaryAdmin.dashboard_layout)
          ? (primaryAdmin.dashboard_layout as Record<string, any>)
          : {};

      const existingSent: Record<string, string> =
        currentLayout.package_expiry_alerts_sent &&
        typeof currentLayout.package_expiry_alerts_sent === "object" &&
        !Array.isArray(currentLayout.package_expiry_alerts_sent)
          ? { ...currentLayout.package_expiry_alerts_sent }
          : {};

      const toAlert = orgPackages.filter(
        (pkg) => !existingSent[`${pkg.id}:${dateKey}`],
      );

      if (toAlert.length === 0) continue;

      // Marca as chaves ANTES de enviar para impedir duplicidade em execuções concorrentes
      const sentIso = now.toISOString();
      for (const pkg of toAlert) {
        existingSent[`${pkg.id}:${dateKey}`] = sentIso;
      }

      // Mantém no máximo as 200 chaves mais recentes para não inflar o JSON
      const entries = Object.entries(existingSent).sort((a, b) =>
        String(a[1]).localeCompare(String(b[1])),
      );
      const trimmedSent = Object.fromEntries(entries.slice(-200));

      await prisma.admin.update({
        where: { id: primaryAdmin.id },
        data: {
          dashboard_layout: {
            ...currentLayout,
            package_expiry_alerts_sent: trimmedSent,
          } as any,
        },
      });

      // 1. Web Push (um aviso por plano/pacote com tag distinta)
      for (const pkg of toAlert) {
        const clientName = pkg.client?.name || "Cliente";
        await sendPushToOrganizationAdmins(orgId, {
          title: "Plano/Pacote vence hoje",
          body: `${clientName} — "${pkg.name}" encerra hoje (${dateBr}) às 23h59.`,
          url: `/admin/clients/${pkg.client_id}`,
          tag: `pkg-expiring-${pkg.id}-${dateKey}`,
        }).catch((err) =>
          console.warn("[ALERT_EXPIRING_TODAY_PUSH]", pkg.id, err),
        );
      }

      // 2. E-mail (individual se 1 pacote; resumo se vários no mesmo dia)
      const contact = await resolveClinicContact(orgId);
      if (contact) {
        if (toAlert.length === 1) {
          const pkg = toAlert[0];
          const clientName = pkg.client?.name || "Cliente";
          const remaining = Math.max(0, pkg.total_sessions - pkg.used_sessions);

          await sendPlatformEmail({
            to: contact.to,
            recipientName: contact.recipientName,
            clinicName: contact.clinicName,
            subject: `Plano/Pacote vence hoje — ${clientName}`,
            body: `Olá, {{nome}}!

O plano/pacote "${pkg.name}" da cliente ${clientName} vence hoje (${dateBr}) às 23h59.

Sessões utilizadas: ${pkg.used_sessions} de ${pkg.total_sessions} (${remaining} restante(s)).

Após o fim do dia, ele será bloqueado automaticamente para novos check-ins e agendamentos.`,
            ctaLabel: "Ver cliente / Renovar",
            ctaUrl: `/admin/clients/${pkg.client_id}`,
            replyTo: PLATFORM_SUPPORT_EMAIL,
          }).catch((err) =>
            console.warn("[ALERT_EXPIRING_TODAY_EMAIL]", pkg.id, err),
          );
        } else {
          const lines = toAlert
            .map((pkg) => {
              const clientName = pkg.client?.name || "Cliente";
              return `• ${clientName} — ${pkg.name} (${pkg.used_sessions}/${pkg.total_sessions} sessões)`;
            })
            .join("\n");

          await sendPlatformEmail({
            to: contact.to,
            recipientName: contact.recipientName,
            clinicName: contact.clinicName,
            subject: `${toAlert.length} planos/pacotes vencem hoje (${dateBr})`,
            body: `Olá, {{nome}}!

Os seguintes planos/pacotes vencem hoje (${dateBr}) às 23h59 e serão bloqueados automaticamente ao fim do dia:

${lines}

Acesse o painel de Pacotes para acompanhar ou renovar cada ciclo.`,
            ctaLabel: "Abrir Gestão de Pacotes",
            ctaUrl: "/admin/packages",
            replyTo: PLATFORM_SUPPORT_EMAIL,
          }).catch((err) =>
            console.warn("[ALERT_EXPIRING_TODAY_EMAIL_BATCH]", orgId, err),
          );
        }
      }

      alertedCount += toAlert.length;
    } catch (err) {
      console.warn("[PROCESS_EXPIRING_TODAY_ORG]", orgId, err);
    }
  }

  return { alertedCount };
}
