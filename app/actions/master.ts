// app/actions/master.ts
"use server";

import { prisma } from "@/lib/prisma";
import { requireSystemOwner } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { sendVerificationEmail, sendPlatformEmail } from "@/lib/email";
import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import {
  computeDueStatus,
  normalizePlan,
  type OfficialPlan,
} from "@/lib/plans";
import { enforceOrganizationProfessionalLimit } from "@/lib/server/services/subscription/entitlements";
import { syncOrganizationDelinquencyStatus } from "@/lib/server/services/subscription/subscription-guard";
import {
  notifyPlanOrSubscriptionUpdated,
  notifySubscriptionActivated,
  notifySubscriptionCancelled,
  notifyTrialExtended,
} from "@/lib/server/services/subscription/subscription-emails";
import { getStripeClient } from "@/lib/stripe";

export type MasterPaymentMethod =
  | "stripe_card"
  | "stripe_pix"
  | "mercadopago"
  | "manual";

export interface MasterClinicItem {
  id: string;
  name: string;
  slug: string;
  plan: OfficialPlan;
  billing_cycle: "monthly" | "yearly";
  payment_method: MasterPaymentMethod;
  exclude_from_reports: boolean;
  access_plan_override: OfficialPlan | null;
  subscription_status: string;
  mp_subscription_id: string | null;
  is_overdue: boolean;
  is_expiring_soon: boolean;
  overdue_days: number;
  grace_days_left: number | null;
  trial_ends_at: string | null;
  trial_days_left: number | null;
  current_period_end: string | null;
  days_until_expiration: number | null;
  created_at: string;
  company_name: string;
  trade_name: string;
  document: string;
  responsible_name: string;
  responsible_first_name: string;
  responsible_last_name: string;
  responsible_display_name: string;
  phone_whatsapp: string;
  phone_landline: string;
  email_admin: string;
  address: string;
  owner: {
    id: string;
    email: string;
    email_verified: boolean;
    active: boolean;
    created_at: string;
  } | null;
  professionals_count: number;
  appointments_count: number;
  clients_count: number;
  services_count: number;
}

export interface MasterPlatformSummary {
  totalClinics: number;
  totalProfessionals: number;
  verifiedEmailsCount: number;
  pendingEmailsCount: number;
  trialCount: number;
  activeCount: number;
  overdueCount: number;
  basicCount: number;
  mediumCount: number;
  advancedCount: number;
}

export interface MasterInvoiceItem {
  id: string;
  organization_id: string;
  organization_name: string;
  plan: OfficialPlan;
  billing_cycle: "monthly" | "yearly";
  amount: number;
  status: string;
  paid_at: string;
  source: "stripe" | "mercadopago" | "manual";
  payment_method: MasterPaymentMethod;
}

export interface MasterPlatformData {
  summary: MasterPlatformSummary;
  clinics: MasterClinicItem[];
  invoices: MasterInvoiceItem[];
}

const MASTER_ORG_ID = "cmw6jrh6t0000cgxgwi7hi285";

/**
 * 📊 Busca os dados consolidados de todas as empresas clientes para o Dono do Sistema
 */
export async function getMasterPlatformData(): Promise<MasterPlatformData> {
  await requireSystemOwner();

  // Busca todas as organizações (exceto master) e faturas pagas em paralelo
  const [rawOrganizations, rawInvoices] = await Promise.all([
    prisma.organization.findMany({
      where: {
        id: { not: MASTER_ORG_ID },
      },
      include: {
        settings: true,
        admins: {
          select: {
            id: true,
            first_name: true,
            last_name: true,
            display_name: true,
            email: true,
            email_verified: true,
            role: true,
            active: true,
            created_at: true,
          },
          orderBy: { created_at: "asc" },
        },
        _count: {
          select: {
            admins: true,
            appointments: true,
            clients: true,
            services: true,
          },
        },
      },
      orderBy: { created_at: "desc" },
    }),
    prisma.subscriptionInvoice.findMany({
      where: {
        organization_id: { not: MASTER_ORG_ID },
        status: "PAID",
      },
      select: {
        id: true,
        organization_id: true,
        plan: true,
        billing_cycle: true,
        amount: true,
        status: true,
        paid_at: true,
        created_at: true,
        stripe_invoice_id: true,
        mp_payment_id: true,
        organization: {
          select: { name: true },
        },
      },
      orderBy: [{ paid_at: "desc" }, { created_at: "desc" }],
      take: 500,
    }),
  ]);

  const nowDate = new Date();
  const now = nowDate.getTime();

  const syncedStatuses = new Map<string, string>();
  const candidatesForDelinquencySync = rawOrganizations.filter(
    (org) =>
      org.current_period_end &&
      org.current_period_end < nowDate &&
      (org.subscription_status === "ACTIVE" || org.subscription_status === "PAST_DUE"),
  );
  if (candidatesForDelinquencySync.length > 0) {
    await Promise.all(
      candidatesForDelinquencySync.map(async (org) => {
        const synced = await syncOrganizationDelinquencyStatus(org);
        syncedStatuses.set(org.id, synced);
      }),
    );
  }

  const clinics: MasterClinicItem[] = rawOrganizations.map((org) => {
    const owner = org.admins.find((a) => a.role === "OWNER") || org.admins[0] || null;
    const settings = org.settings;
    const effectiveStatus = syncedStatuses.get(org.id) || org.subscription_status || "TRIAL";

    let trialDaysLeft: number | null = null;
    if (org.trial_ends_at) {
      const diffMs = new Date(org.trial_ends_at).getTime() - now;
      trialDaysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    }

    let currentPeriodEndStr: string | null = null;
    let daysUntilExpiration: number | null = null;
    if (org.current_period_end) {
      currentPeriodEndStr = org.current_period_end.toISOString();
      const diffMs = new Date(org.current_period_end).getTime() - now;
      daysUntilExpiration = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    }

    const respFirst = settings?.responsible_first_name || owner?.first_name || "";
    const respLast = settings?.responsible_last_name || owner?.last_name || "";
    const respDisplay = settings?.responsible_display_name || owner?.display_name || "";
    const respFull = settings?.responsible_name || [respFirst, respLast].filter(Boolean).join(" ") || "Não informado";

    const due = computeDueStatus(
      org.current_period_end,
      effectiveStatus,
      false,
    );

    const paymentMethod: MasterPaymentMethod = org.stripe_subscription_id
      ? "stripe_card"
      : org.stripe_customer_id
        ? "stripe_pix"
        : org.mp_subscription_id
          ? "mercadopago"
          : "manual";

    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      plan: normalizePlan(org.plan),
      billing_cycle: org.billing_cycle === "yearly" ? "yearly" : "monthly",
      payment_method: paymentMethod,
      exclude_from_reports: Boolean(org.exclude_from_reports),
      access_plan_override: null,
      subscription_status: effectiveStatus,
      mp_subscription_id: org.mp_subscription_id || null,
      is_overdue: due.isOverdue,
      is_expiring_soon: due.isExpiringSoon,
      overdue_days: due.overdueDays,
      grace_days_left: due.graceDaysLeft,
      trial_ends_at: org.trial_ends_at ? org.trial_ends_at.toISOString() : null,
      trial_days_left: trialDaysLeft,
      current_period_end: currentPeriodEndStr,
      days_until_expiration: daysUntilExpiration,
      created_at: org.created_at.toISOString(),
      company_name: settings?.company_name || org.name,
      trade_name: settings?.trade_name || org.name,
      document: settings?.document || "",
      responsible_name: respFull,
      responsible_first_name: respFirst,
      responsible_last_name: respLast,
      responsible_display_name: respDisplay,
      phone_whatsapp: settings?.phone_whatsapp || "",
      phone_landline: settings?.phone_landline || "",
      email_admin: settings?.email_admin || owner?.email || "",
      address: settings?.address || "",
      owner: owner
        ? {
            id: owner.id,
            email: owner.email,
            email_verified: owner.email_verified,
            active: owner.active,
            created_at: owner.created_at.toISOString(),
          }
        : null,
      professionals_count: org._count.admins,
      appointments_count: org._count.appointments,
      clients_count: org._count.clients,
      services_count: org._count.services,
    };
  });

  const totalClinics = clinics.length;
  const verifiedEmailsCount = clinics.filter((c) => c.owner?.email_verified).length;
  const pendingEmailsCount = totalClinics - verifiedEmailsCount;
  const totalProfessionals = clinics.reduce((acc, c) => acc + c.professionals_count, 0);
  const basicCount = clinics.filter((c) => c.plan === "BASIC").length;
  const mediumCount = clinics.filter((c) => c.plan === "MEDIUM").length;
  const advancedCount = clinics.filter((c) => c.plan === "ADVANCED").length;
  const trialCount = clinics.filter((c) => c.subscription_status === "TRIAL").length;
  const activeCount = clinics.filter(
    (c) =>
      c.subscription_status === "ACTIVE" &&
      !c.is_overdue &&
      !c.exclude_from_reports,
  ).length;
  const overdueCount = clinics.filter(
    (c) =>
      c.is_overdue ||
      c.subscription_status === "PAST_DUE" ||
      c.subscription_status === "SUSPENDED",
  ).length;

  const invoices: MasterInvoiceItem[] = rawInvoices.map((inv) => {
    const paymentMethod: MasterPaymentMethod = inv.stripe_invoice_id
      ? inv.stripe_invoice_id.startsWith("cs_")
        ? "stripe_pix"
        : "stripe_card"
      : inv.mp_payment_id
        ? "mercadopago"
        : "manual";

    return {
      id: inv.id,
      organization_id: inv.organization_id,
      organization_name: inv.organization.name,
      plan: normalizePlan(inv.plan),
      billing_cycle: inv.billing_cycle === "yearly" ? "yearly" : "monthly",
      amount: Number(inv.amount),
      status: inv.status,
      paid_at: (inv.paid_at || inv.created_at).toISOString(),
      source: inv.stripe_invoice_id
        ? "stripe"
        : inv.mp_payment_id
          ? "mercadopago"
          : "manual",
      payment_method: paymentMethod,
    };
  });

  return {
    summary: {
      totalClinics,
      totalProfessionals,
      verifiedEmailsCount,
      pendingEmailsCount,
      trialCount,
      activeCount,
      overdueCount,
      basicCount,
      mediumCount,
      advancedCount,
    },
    clinics,
    invoices,
  };
}

/**
 * ⚡ Permite ao Dono do Sistema ativar manualmente o e-mail de um cliente
 */
export async function manuallyVerifyAdminEmail(adminId: string) {
  await requireSystemOwner();

  if (!adminId) {
    return { success: false, error: "ID do administrador não fornecido." };
  }

  try {
    await prisma.admin.update({
      where: { id: adminId },
      data: {
        email_verified: true,
        verification_token: null,
      },
    });

    revalidatePath("/admin/master");
    return { success: true, message: "E-mail ativado com sucesso pelo administrador master!" };
  } catch (error: any) {
    console.error("[manuallyVerifyAdminEmail] Erro:", error);
    return { success: false, error: "Não foi possível verificar o e-mail." };
  }
}

/**
 * ✉️ Permite ao Dono do Sistema reenviar o e-mail de ativação para um cliente
 */
export async function resendClientActivationEmail(adminId: string) {
  await requireSystemOwner();

  try {
    const admin = await prisma.admin.findUnique({
      where: { id: adminId },
      select: { id: true, email: true, email_verified: true },
    });

    if (!admin) {
      return { success: false, error: "Administrador não encontrado." };
    }

    if (admin.email_verified) {
      return { success: false, error: "Este e-mail já foi ativado." };
    }

    const verificationToken = randomBytes(32).toString("hex");

    await prisma.admin.update({
      where: { id: admin.id },
      data: { verification_token: verificationToken },
    });

    await sendVerificationEmail(admin.email, verificationToken);

    return {
      success: true,
      message: `E-mail de ativação reenviado para ${admin.email}!`,
    };
  } catch (error: any) {
    console.error("[resendClientActivationEmail] Erro:", error);
    return { success: false, error: "Falha ao reenviar e-mail de ativação." };
  }
}

/**
 * ⚡ Ativa imediatamente a assinatura e libera o acesso do cliente com 1 clique (+X dias de vigência)
 */
export async function activateClientSubscription(organizationId: string, days = 30) {
  await requireSystemOwner();

  if (!organizationId) {
    return { success: false, error: "ID da empresa não informado." };
  }

  try {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, plan: true, current_period_end: true },
    });

    if (!org) {
      return { success: false, error: "Empresa não encontrada." };
    }

    const now = new Date();
    // Se a vigência atual ainda for válida e no futuro, estende a partir dela; caso contrário, estende a partir de hoje
    const baseDate =
      org.current_period_end && new Date(org.current_period_end) > now
        ? new Date(org.current_period_end)
        : now;

    const newPeriodEnd = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);

    // 1. Atualiza status da assinatura e nova data de vencimento na organização
    await prisma.organization.update({
      where: { id: organizationId },
      data: {
        subscription_status: "ACTIVE",
        current_period_end: newPeriodEnd,
      },
    });

    // 2. Garante que o proprietário (OWNER) esteja com a conta ativa e respeita o limite do plano para colaboradores
    await prisma.admin.updateMany({
      where: {
        organizations: { some: { id: organizationId } },
        role: "OWNER",
      },
      data: {
        active: true,
      },
    });

    await enforceOrganizationProfessionalLimit(organizationId).catch((err) =>
      console.warn("[ACTIVATE_CLIENT_LIMIT_ENFORCE]", err),
    );

    await notifySubscriptionActivated(organizationId, {
      daysAdded: days,
      isBonus: true,
      newPeriodEnd,
      plan: org.plan,
    }).catch((err) => console.warn("[ACTIVATE_CLIENT_NOTIFY]", err));

    revalidatePath("/admin/master");

    const daysUntilExpiration = Math.ceil(
      (newPeriodEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
    );

    return {
      success: true,
      message: `Acesso do cliente liberado com sucesso! Assinatura ativada por mais ${days} dias.`,
      current_period_end: newPeriodEnd.toISOString(),
      subscription_status: "ACTIVE",
      days_until_expiration: daysUntilExpiration,
    };
  } catch (error: any) {
    console.error("[activateClientSubscription] Erro:", error);
    return { success: false, error: "Falha ao liberar acesso do cliente." };
  }
}

/**
 * 🚫 Cancela a conta do cliente pelo Dono do Sistema (preserva os dados e bloqueia o login)
 */
export async function cancelClientSubscription(organizationId: string) {
  await requireSystemOwner();

  if (!organizationId) {
    return { success: false, error: "ID da empresa não informado." };
  }

  try {
    const updated = await prisma.organization.updateMany({
      where: {
        id: organizationId,
        subscription_status: { not: "CANCELLED" },
      },
      data: {
        subscription_status: "CANCELLED",
      },
    });

    if (updated.count > 0) {
      await notifySubscriptionCancelled(organizationId, "manual").catch((err) =>
        console.warn("[CANCEL_CLIENT_NOTIFY]", err),
      );
    }

    revalidatePath("/admin/master");

    return {
      success: true,
      message: "Conta cancelada com sucesso. O acesso foi bloqueado e os dados permanecem preservados.",
      subscription_status: "CANCELLED",
    };
  } catch (error: any) {
    console.error("[cancelClientSubscription] Erro:", error);
    return { success: false, error: "Falha ao cancelar a conta do cliente." };
  }
}

/**
 * ⏳ Prorroga o período de Trial de uma empresa cliente
 */
export async function extendClientTrial(organizationId: string, additionalDays: number) {
  await requireSystemOwner();

  if (!organizationId || !additionalDays || additionalDays <= 0) {
    return { success: false, error: "Dados inválidos para prorrogação." };
  }

  try {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, trial_ends_at: true },
    });

    if (!org) {
      return { success: false, error: "Empresa não encontrada." };
    }

    const baseDate = org.trial_ends_at && new Date(org.trial_ends_at) > new Date()
      ? new Date(org.trial_ends_at)
      : new Date();

    const newTrialEndsAt = new Date(baseDate.getTime() + additionalDays * 24 * 60 * 60 * 1000);

    await prisma.organization.update({
      where: { id: org.id },
      data: {
        trial_ends_at: newTrialEndsAt,
        subscription_status: "TRIAL",
      },
    });

    await notifyTrialExtended(organizationId, {
      additionalDays,
      trialEndsAt: newTrialEndsAt,
    }).catch((err) => console.warn("[EXTEND_TRIAL_NOTIFY]", err));

    revalidatePath("/admin/master");
    return {
      success: true,
      message: `Período de teste prorrogado por mais ${additionalDays} dias com sucesso!`,
    };
  } catch (error: any) {
    console.error("[extendClientTrial] Erro:", error);
    return { success: false, error: "Erro ao prorrogar o período de teste." };
  }
}

/**
 * 🔑 Redefine a senha de acesso do cliente pelo Dono do Sistema
 */
export async function updateClientPassword(adminId: string, newPassword: string) {
  await requireSystemOwner();

  if (!adminId || !newPassword) {
    return { success: false, error: "Dados incompletos para redefinição de senha." };
  }

  if (newPassword.length < 6) {
    return { success: false, error: "A nova senha deve ter no mínimo 6 caracteres." };
  }

  try {
    const admin = await prisma.admin.findUnique({
      where: { id: adminId },
      select: { id: true, email: true },
    });

    if (!admin) {
      return { success: false, error: "Administrador não encontrado." };
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await prisma.admin.update({
      where: { id: admin.id },
      data: { password: hashedPassword },
    });

    return {
      success: true,
      message: `Senha de ${admin.email} alterada com sucesso!`,
    };
  } catch (error: any) {
    console.error("[updateClientPassword] Erro:", error);
    return { success: false, error: "Não foi possível alterar a senha." };
  }
}

export interface UpdateClientDetailsInput {
  name: string;
  trade_name?: string;
  document?: string;
  responsible_name?: string;
  responsible_display_name?: string;
  phone_whatsapp?: string;
  phone_landline?: string;
  email_admin?: string;
  address?: string;
  plan: OfficialPlan;
  access_plan_override?: OfficialPlan | null;
  subscription_status: string;
  current_period_end?: string | null;
}

/**
 * ✏️ Edita informações cadastrais, plano e status da empresa cliente
 */
export async function updateClientDetails(
  organizationId: string,
  payload: UpdateClientDetailsInput
) {
  await requireSystemOwner();

  if (!organizationId) {
    return { success: false, error: "ID da empresa não informado." };
  }

  try {
    const previousOrg = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: {
        plan: true,
        subscription_status: true,
        current_period_end: true,
      },
    });

    const normalizedPlan = normalizePlan(payload.plan);

    // 1. Atualiza dados da organização (plano é sempre a única fonte de verdade)
    const updateOrgData: any = {
      name: payload.name.trim(),
      plan: normalizedPlan,
      access_plan_override: null,
      subscription_status: payload.subscription_status,
    };

    if (payload.current_period_end !== undefined) {
      updateOrgData.current_period_end = payload.current_period_end
        ? new Date(payload.current_period_end)
        : null;
    }

    await prisma.organization.update({
      where: { id: organizationId },
      data: updateOrgData,
    });

    await enforceOrganizationProfessionalLimit(organizationId).catch((err) =>
      console.warn("[MASTER_UPDATE_LIMIT_ENFORCE]", err),
    );

    // 2. Atualiza ou cria as configurações da organização
    await prisma.settings.upsert({
      where: { organization_id: organizationId },
      update: {
        company_name: payload.name.trim(),
        trade_name: payload.trade_name?.trim() || null,
        document: payload.document?.trim() || null,
        responsible_name: payload.responsible_name?.trim() || null,
        responsible_display_name: payload.responsible_display_name?.trim() || null,
        phone_whatsapp: payload.phone_whatsapp?.trim() || "",
        phone_landline: payload.phone_landline?.trim() || null,
        email_admin: payload.email_admin?.trim() || null,
        address: payload.address?.trim() || null,
      },
      create: {
        organization_id: organizationId,
        company_name: payload.name.trim(),
        trade_name: payload.trade_name?.trim() || null,
        document: payload.document?.trim() || null,
        responsible_name: payload.responsible_name?.trim() || null,
        responsible_display_name: payload.responsible_display_name?.trim() || null,
        phone_whatsapp: payload.phone_whatsapp?.trim() || "",
        phone_landline: payload.phone_landline?.trim() || null,
        email_admin: payload.email_admin?.trim() || null,
        address: payload.address?.trim() || null,
      },
    });

    // 3. Atualiza o e-mail do admin OWNER se o email_admin tiver sido alterado
    if (payload.email_admin) {
      const ownerAdmin = await prisma.admin.findFirst({
        where: {
          organizations: { some: { id: organizationId } },
          role: "OWNER",
        },
      });

      if (ownerAdmin && payload.email_admin.toLowerCase() !== ownerAdmin.email.toLowerCase()) {
        await prisma.admin.update({
          where: { id: ownerAdmin.id },
          data: { email: payload.email_admin.toLowerCase().trim() },
        });
      }
    }

    if (previousOrg) {
      const nextPeriodEnd =
        payload.current_period_end !== undefined
          ? updateOrgData.current_period_end ?? null
          : previousOrg.current_period_end;

      await notifyPlanOrSubscriptionUpdated(organizationId, {
        previousPlan: previousOrg.plan,
        newPlan: normalizedPlan,
        previousStatus: previousOrg.subscription_status,
        newStatus: payload.subscription_status,
        previousPeriodEnd: previousOrg.current_period_end,
        newPeriodEnd: nextPeriodEnd,
      }).catch((err) => console.warn("[MASTER_UPDATE_NOTIFY]", err));
    }

    revalidatePath("/admin/master");
    return {
      success: true,
      message: "Dados do cliente atualizados com sucesso!",
    };
  } catch (error: any) {
    console.error("[updateClientDetails] Erro:", error);
    return { success: false, error: "Falha ao salvar alterações do cliente." };
  }
}

export interface SendMasterEmailInput {
  organizationIds: string[];
  subject: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
}

/**
 * ✉️ Dispara e-mails de cobrança, aviso ou marketing pelo Resend para uma ou mais clínicas selecionadas
 */
export async function sendMasterEmailToClinics(input: SendMasterEmailInput): Promise<{
  success: boolean;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  message?: string;
  error?: string;
}> {
  await requireSystemOwner();

  const orgIds = Array.from(
    new Set((input.organizationIds || []).filter((id) => Boolean(id) && id !== MASTER_ORG_ID)),
  );
  const subject = (input.subject || "").trim();
  const body = (input.body || "").trim();

  if (orgIds.length === 0) {
    return {
      success: false,
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
      error: "Selecione pelo menos uma empresa destinatária.",
    };
  }

  if (!subject || !body) {
    return {
      success: false,
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
      error: "Assunto e mensagem são obrigatórios.",
    };
  }

  try {
    const organizations = await prisma.organization.findMany({
      where: {
        id: { in: orgIds },
      },
      include: {
        settings: {
          select: {
            email_admin: true,
            responsible_display_name: true,
            responsible_name: true,
            responsible_first_name: true,
          },
        },
        admins: {
          where: { role: "OWNER" },
          select: {
            email: true,
            display_name: true,
            first_name: true,
          },
          orderBy: { created_at: "asc" },
          take: 1,
        },
      },
    });

    const seenEmails = new Set<string>();
    const recipients: Array<{
      to: string;
      recipientName: string;
      clinicName: string;
    }> = [];
    let skippedCount = 0;

    for (const org of organizations) {
      const owner = org.admins[0];
      const rawEmail = (org.settings?.email_admin || owner?.email || "").trim();
      if (!rawEmail || !rawEmail.includes("@")) {
        skippedCount++;
        continue;
      }

      const normalizedEmail = rawEmail.toLowerCase();
      if (seenEmails.has(normalizedEmail)) {
        skippedCount++;
        continue;
      }
      seenEmails.add(normalizedEmail);

      const recipientName =
        org.settings?.responsible_display_name ||
        org.settings?.responsible_first_name ||
        org.settings?.responsible_name ||
        owner?.display_name ||
        owner?.first_name ||
        "";

      recipients.push({
        to: rawEmail,
        recipientName,
        clinicName: org.name,
      });
    }

    if (recipients.length === 0) {
      return {
        success: false,
        sentCount: 0,
        failedCount: 0,
        skippedCount,
        error: "Nenhum destinatário com e-mail válido foi encontrado.",
      };
    }

    let sentCount = 0;
    let failedCount = 0;

    const batchSize = 5;
    for (let i = 0; i < recipients.length; i += batchSize) {
      const batch = recipients.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map((recipient) =>
          sendPlatformEmail({
            to: recipient.to,
            subject,
            body,
            ctaLabel: input.ctaLabel,
            ctaUrl: input.ctaUrl,
            recipientName: recipient.recipientName,
            clinicName: recipient.clinicName,
          }),
        ),
      );

      for (const res of results) {
        if (res.success) {
          sentCount++;
        } else {
          failedCount++;
        }
      }
    }

    if (sentCount === 0) {
      return {
        success: false,
        sentCount,
        failedCount,
        skippedCount,
        error: "Não foi possível enviar o e-mail. Verifique a configuração do Resend.",
      };
    }

    const message =
      recipients.length === 1
        ? `E-mail enviado com sucesso para ${recipients[0].to}!`
        : `${sentCount} ${sentCount === 1 ? "e-mail enviado" : "e-mails enviados"} com sucesso${
            failedCount > 0 ? ` (${failedCount} falha(s))` : ""
          }!`;

    return {
      success: true,
      sentCount,
      failedCount,
      skippedCount,
      message,
    };
  } catch (error) {
    console.error("[sendMasterEmailToClinics] Erro:", error);
    return {
      success: false,
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
      error: "Erro inesperado ao enviar e-mails.",
    };
  }
}

/**
 * 🧮 Marca ou desmarca uma empresa para ser contabilizada nos relatórios financeiros
 */
export async function toggleClinicExcludeFromReports(
  organizationId: string,
  exclude: boolean,
): Promise<{
  success: boolean;
  exclude_from_reports?: boolean;
  message?: string;
  error?: string;
}> {
  await requireSystemOwner();

  if (!organizationId) {
    return { success: false, error: "ID da empresa não informado." };
  }

  try {
    await prisma.organization.update({
      where: { id: organizationId },
      data: { exclude_from_reports: exclude },
    });

    revalidatePath("/admin/master");

    return {
      success: true,
      exclude_from_reports: exclude,
      message: exclude
        ? "Conta removida dos relatórios financeiros."
        : "Conta incluída nos relatórios financeiros.",
    };
  } catch (error) {
    console.error("[toggleClinicExcludeFromReports] Erro:", error);
    return {
      success: false,
      error: "Não foi possível atualizar a opção de relatório.",
    };
  }
}

/**
 * 💵 Registra manualmente um recebimento externo (ex.: Pix direto) no histórico de faturas
 */
export async function recordManualSubscriptionPayment(input: {
  organizationId: string;
  amount: number;
  paidAt: string;
  plan?: OfficialPlan;
  billingCycle?: "monthly" | "yearly";
}): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  invoice?: MasterInvoiceItem;
}> {
  await requireSystemOwner();

  const amount = Number(input.amount);
  if (!input.organizationId || !Number.isFinite(amount) || amount <= 0) {
    return { success: false, error: "Informe a empresa e um valor válido." };
  }

  const paidDate = new Date(input.paidAt);
  if (Number.isNaN(paidDate.getTime())) {
    return { success: false, error: "Data de pagamento inválida." };
  }

  try {
    const org = await prisma.organization.findUnique({
      where: { id: input.organizationId },
      select: { id: true, name: true, plan: true, billing_cycle: true },
    });

    if (!org) {
      return { success: false, error: "Empresa não encontrada." };
    }

    const plan = normalizePlan(input.plan || org.plan);
    const billingCycle =
      input.billingCycle || (org.billing_cycle === "yearly" ? "yearly" : "monthly");

    const created = await prisma.subscriptionInvoice.create({
      data: {
        organization_id: org.id,
        plan,
        billing_cycle: billingCycle,
        amount,
        status: "PAID",
        paid_at: paidDate,
        period_start: paidDate,
      },
    });

    revalidatePath("/admin/master");

    return {
      success: true,
      message: "Pagamento manual registrado no relatório.",
      invoice: {
        id: created.id,
        organization_id: org.id,
        organization_name: org.name,
        plan,
        billing_cycle: billingCycle,
        amount: Number(created.amount),
        status: created.status,
        paid_at: (created.paid_at || created.created_at).toISOString(),
        source: "manual",
        payment_method: "manual",
      },
    };
  } catch (error) {
    console.error("[recordManualSubscriptionPayment] Erro:", error);
    return {
      success: false,
      error: "Não foi possível registrar o pagamento manual.",
    };
  }
}

export interface MasterInfraTelemetry {
  monthKey: string;
  fetchedAt: string;
  database: {
    sizeBytes: number;
    sizeMB: number;
    freeLimitMB: number;
    usagePercent: number;
    neonCuHoursUsed: number | null;
    neonCuHoursLimit: number;
    neonConnected: boolean;
  };
  cloudflare: {
    monthlyRequests: number | null;
    includedRequests: number;
    estimatedOverageUSD: number;
    connected: boolean;
    platformAppointmentsThisMonth: number;
    platformTotalClients: number;
  };
  stripe: {
    connected: boolean;
    chargesCount: number;
    grossBRL: number;
    realFeesBRL: number;
    netBRL: number;
  };
}

/**
 * 📡 Lê consumo real da infraestrutura (PostgreSQL, Neon API opcional, Cloudflare Analytics opcional e taxas reais da Stripe)
 */
export async function getMasterInfraTelemetry(monthKey: string): Promise<{
  success: boolean;
  data?: MasterInfraTelemetry;
  error?: string;
}> {
  await requireSystemOwner();

  const match = /^(\d{4})-(\d{2})$/.exec((monthKey || "").trim());
  const now = new Date();
  const year = match ? Number(match[1]) : now.getUTCFullYear();
  const month = match ? Number(match[2]) : now.getUTCMonth() + 1;

  const startOfMonth = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
  const endOfMonth = new Date(Date.UTC(year, month, 0, 23, 59, 59));

  const dbTelemetryPromise = (async () => {
    try {
      const rows = await prisma.$queryRaw<
        Array<{ bytes: bigint | number | string }>
      >`SELECT pg_database_size(current_database()) AS bytes`;
      const sizeBytes = Number(rows[0]?.bytes ?? 0);
      const sizeMB = Number((sizeBytes / (1024 * 1024)).toFixed(2));
      const freeLimitMB = 512;
      const usagePercent = Number(
        Math.min(100, (sizeMB / freeLimitMB) * 100).toFixed(1),
      );
      return { sizeBytes, sizeMB, freeLimitMB, usagePercent };
    } catch (err) {
      console.warn("[TELEMETRY_PG_SIZE]", err);
      return { sizeBytes: 0, sizeMB: 0, freeLimitMB: 512, usagePercent: 0 };
    }
  })();

  const activityPromise = Promise.all([
    prisma.appointment
      .count({
        where: { created_at: { gte: startOfMonth, lte: endOfMonth } },
      })
      .catch(() => 0),
    prisma.client.count().catch(() => 0),
  ]);

  const neonPromise = (async () => {
    const apiKey = process.env.NEON_API_KEY?.trim();
    const projectId = process.env.NEON_PROJECT_ID?.trim();
    if (!apiKey || !projectId) {
      return { neonCuHoursUsed: null, neonConnected: false };
    }

    try {
      const res = await fetch(
        `https://console.neon.tech/api/v2/projects/${encodeURIComponent(projectId)}`,
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: "application/json",
          },
          cache: "no-store",
        },
      );
      if (!res.ok) {
        return { neonCuHoursUsed: null, neonConnected: false };
      }
      const json = (await res.json()) as {
        project?: { compute_time_seconds?: number };
      };
      const seconds = Number(json.project?.compute_time_seconds ?? 0);
      return {
        neonCuHoursUsed: Number((seconds / 3600).toFixed(2)),
        neonConnected: true,
      };
    } catch (err) {
      console.warn("[TELEMETRY_NEON_API]", err);
      return { neonCuHoursUsed: null, neonConnected: false };
    }
  })();

  const cloudflarePromise = (async () => {
    const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    if (!token || !accountId) {
      return {
        monthlyRequests: null,
        estimatedOverageUSD: 0,
        connected: false,
      };
    }

    try {
      const query = `
        query WorkersRequests($accountTag: string!, $since: Time!, $until: Time!) {
          viewer {
            accounts(filter: { accountTag: $accountTag }) {
              workersInvocationsAdaptive(
                limit: 1000
                filter: {
                  scriptName: "totten"
                  datetime_geq: $since
                  datetime_leq: $until
                }
              ) {
                sum {
                  requests
                }
              }
            }
          }
        }
      `;
      const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query,
          variables: {
            accountTag: accountId,
            since: startOfMonth.toISOString(),
            until: endOfMonth.toISOString(),
          },
        }),
        cache: "no-store",
      });

      if (!res.ok) {
        return {
          monthlyRequests: null,
          estimatedOverageUSD: 0,
          connected: false,
        };
      }

      const json = (await res.json()) as {
        data?: {
          viewer?: {
            accounts?: Array<{
              workersInvocationsAdaptive?: Array<{
                sum?: { requests?: number };
              }>;
            }>;
          };
        };
      };

      const rows =
        json.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive ?? [];
      const monthlyRequests = rows.reduce(
        (sum, r) => sum + Number(r.sum?.requests ?? 0),
        0,
      );
      const included = 10_000_000;
      const estimatedOverageUSD =
        monthlyRequests > included
          ? Number((((monthlyRequests - included) / 1_000_000) * 0.3).toFixed(2))
          : 0;

      return {
        monthlyRequests,
        estimatedOverageUSD,
        connected: true,
      };
    } catch (err) {
      console.warn("[TELEMETRY_CLOUDFLARE_API]", err);
      return {
        monthlyRequests: null,
        estimatedOverageUSD: 0,
        connected: false,
      };
    }
  })();

  const stripePromise = (async () => {
    if (!process.env.STRIPE_SECRET_KEY) {
      return {
        connected: false,
        chargesCount: 0,
        grossBRL: 0,
        realFeesBRL: 0,
        netBRL: 0,
      };
    }

    try {
      const stripe = getStripeClient();
      const txns = await stripe.balanceTransactions.list({
        created: {
          gte: Math.floor(startOfMonth.getTime() / 1000),
          lte: Math.floor(endOfMonth.getTime() / 1000),
        },
        type: "charge",
        limit: 100,
      });

      let chargesCount = 0;
      let grossCents = 0;
      let feesCents = 0;
      let netCents = 0;

      for (const tx of txns.data) {
        if ((tx.currency || "").toLowerCase() !== "brl") continue;
        chargesCount++;
        grossCents += tx.amount;
        feesCents += tx.fee;
        netCents += tx.net;
      }

      return {
        connected: true,
        chargesCount,
        grossBRL: Number((grossCents / 100).toFixed(2)),
        realFeesBRL: Number((feesCents / 100).toFixed(2)),
        netBRL: Number((netCents / 100).toFixed(2)),
      };
    } catch (err) {
      console.warn("[TELEMETRY_STRIPE_FEES]", err);
      return {
        connected: false,
        chargesCount: 0,
        grossBRL: 0,
        realFeesBRL: 0,
        netBRL: 0,
      };
    }
  })();

  const [dbSize, [apptsCount, clientsCount], neon, cloudflare, stripe] =
    await Promise.all([
      dbTelemetryPromise,
      activityPromise,
      neonPromise,
      cloudflarePromise,
      stripePromise,
    ]);

  return {
    success: true,
    data: {
      monthKey: `${year}-${String(month).padStart(2, "0")}`,
      fetchedAt: new Date().toISOString(),
      database: {
        ...dbSize,
        neonCuHoursUsed: neon.neonCuHoursUsed,
        neonCuHoursLimit: 100,
        neonConnected: neon.neonConnected,
      },
      cloudflare: {
        monthlyRequests: cloudflare.monthlyRequests,
        includedRequests: 10_000_000,
        estimatedOverageUSD: cloudflare.estimatedOverageUSD,
        connected: cloudflare.connected,
        platformAppointmentsThisMonth: apptsCount,
        platformTotalClients: clientsCount,
      },
      stripe,
    },
  };
}

