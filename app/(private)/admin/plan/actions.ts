"use server";

import { revalidatePath } from "next/cache";
import { getCurrentAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  MP_SUBSCRIPTION_PLANS,
  findPlanByPreapprovalId,
  parseSubscriptionExternalReference,
  type PlanType,
  type BillingCycle,
} from "@/lib/mercadopago/plans-config";
import {
  PLAN_PRICES,
  computeDueStatus,
  normalizePlan,
  type OfficialPlan,
} from "@/lib/plans";
import {
  checkOrganizationSubscription,
  type SubscriptionAccess,
} from "@/lib/server/services/subscription/subscription-guard";

const MASTER_ORG_ID = "cmw6jrh6t0000cgxgwi7hi285";
const MASTER_ADMIN_ID = "cmw6jrhek0003cgxgoznhpzm6";
const MASTER_ADMIN_EMAIL = "tottenappbr@gmail.com";

export type MyPlanStatus = SubscriptionAccess["status"];

export interface MyPlanData {
  organizationId: string;
  organizationName: string;
  isSystemOwner: boolean;
  isMasterExempt: boolean;
  adminRole: string;
  rawPlan: string | null;
  plan: OfficialPlan;
  accessPlanOverride: OfficialPlan | null;
  effectivePlan: OfficialPlan;
  billingCycle: BillingCycle;
  subscriptionStatus: MyPlanStatus;
  isBlocked: boolean;
  blockReason?: string;
  mpSubscriptionId: string | null;
  isManagedManually: boolean;
  trialEndsAt: string | null;
  trialDaysLeft: number | null;
  currentPeriodEnd: string | null;
  daysUntilExpiration: number | null;
  isOverdue: boolean;
  isExpiringSoon: boolean;
  overdueDays: number;
  graceDaysLeft: number | null;
  createdAt: string;
  activeCyclePrice: number;
  activeMonthlySpend: number;
  usage: {
    activeProfessionals: number;
    totalProfessionals: number;
    totalClients: number;
  };
}

/**
 * Busca os dados reais do plano, assinatura, gasto ativo e uso da organização logada.
 */
export async function getMyPlanDetailsAction(): Promise<MyPlanData | null> {
  const admin = await getCurrentAdmin();
  if (!admin || !admin.organizationId) {
    return null;
  }

  const [org, subAccess, activeProfessionals, totalProfessionals, totalClients] =
    await Promise.all([
      prisma.organization.findUnique({
        where: { id: admin.organizationId },
        select: {
          id: true,
          name: true,
          plan: true,
          access_plan_override: true,
          billing_cycle: true,
          subscription_status: true,
          mp_subscription_id: true,
          trial_ends_at: true,
          current_period_end: true,
          created_at: true,
        },
      }),
      checkOrganizationSubscription(admin.organizationId),
      prisma.admin.count({
        where: {
          organizations: { some: { id: admin.organizationId } },
          active: true,
        },
      }),
      prisma.admin.count({
        where: {
          organizations: { some: { id: admin.organizationId } },
        },
      }),
      prisma.client.count({
        where: { organization_id: admin.organizationId },
      }),
    ]);

  if (!org) {
    return null;
  }

  const isMasterExempt =
    org.id === MASTER_ORG_ID || org.mp_subscription_id === "MASTER_EXEMPT_LIFETIME";

  const isSystemOwner =
    admin.isSystemOwner === true ||
    admin.id === MASTER_ADMIN_ID ||
    admin.email?.toLowerCase() === MASTER_ADMIN_EMAIL;

  const rawStatus = (org.subscription_status || "TRIAL").toUpperCase().trim();
  const validStatuses: MyPlanStatus[] = [
    "TRIAL",
    "ACTIVE",
    "PAST_DUE",
    "SUSPENDED",
    "CANCELLED",
    "INACTIVE",
  ];
  const subscriptionStatus: MyPlanStatus = isMasterExempt
    ? "ACTIVE"
    : validStatuses.includes(rawStatus as MyPlanStatus)
      ? (rawStatus as MyPlanStatus)
      : subAccess.status;

  const plan: OfficialPlan = isMasterExempt
    ? "ADVANCED"
    : subscriptionStatus === "TRIAL"
      ? "MEDIUM"
      : normalizePlan(org.plan);
  const accessPlanOverride: OfficialPlan | null =
    !isMasterExempt && org.access_plan_override
      ? normalizePlan(org.access_plan_override)
      : null;
  const effectivePlan: OfficialPlan =
    subAccess.entitlements?.effectivePlan ?? accessPlanOverride ?? plan;
  const billingCycle: BillingCycle =
    org.billing_cycle === "yearly" ? "yearly" : "monthly";

  const nowMs = Date.now();

  const resolvedTrialEndDate =
    org.trial_ends_at ||
    (subscriptionStatus === "TRIAL"
      ? new Date(org.created_at.getTime() + 14 * 24 * 60 * 60 * 1000)
      : null);

  let trialEndsAt: string | null = null;
  let trialDaysLeft: number | null = null;
  if (resolvedTrialEndDate) {
    trialEndsAt = resolvedTrialEndDate.toISOString();
    const diffMs = resolvedTrialEndDate.getTime() - nowMs;
    trialDaysLeft = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
  }

  let currentPeriodEnd: string | null = null;
  let daysUntilExpiration: number | null = null;
  if (org.current_period_end) {
    currentPeriodEnd = org.current_period_end.toISOString();
    const diffMs = org.current_period_end.getTime() - nowMs;
    daysUntilExpiration = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  }

  const prices = PLAN_PRICES[plan];
  const isActivelyPaying = subscriptionStatus === "ACTIVE" && !isMasterExempt;
  const activeCyclePrice = isActivelyPaying ? prices[billingCycle] : 0;
  const activeMonthlySpend = isActivelyPaying
    ? billingCycle === "yearly"
      ? Number((prices.yearly / 12).toFixed(2))
      : prices.monthly
    : 0;

  const due = computeDueStatus(org.current_period_end, subscriptionStatus, isMasterExempt);

  const isManagedManually =
    subscriptionStatus === "ACTIVE" && !org.mp_subscription_id && !isMasterExempt;

  return {
    organizationId: org.id,
    organizationName: org.name,
    isSystemOwner,
    isMasterExempt,
    adminRole: admin.role,
    rawPlan: org.plan,
    plan,
    accessPlanOverride,
    effectivePlan,
    billingCycle,
    subscriptionStatus,
    isBlocked: subAccess.isBlocked,
    blockReason: subAccess.reason,
    mpSubscriptionId: org.mp_subscription_id,
    isManagedManually,
    trialEndsAt,
    trialDaysLeft,
    currentPeriodEnd,
    daysUntilExpiration,
    isOverdue: due.isOverdue,
    isExpiringSoon: due.isExpiringSoon,
    overdueDays: due.overdueDays,
    graceDaysLeft: due.graceDaysLeft,
    createdAt: org.created_at.toISOString(),
    activeCyclePrice,
    activeMonthlySpend,
    usage: {
      activeProfessionals,
      totalProfessionals,
      totalClients,
    },
  };
}

export async function createSubscriptionCheckoutAction(
  planId: PlanType,
  cycle: BillingCycle
) {
  try {
    const admin = await getCurrentAdmin();
    if (!admin || !admin.organizationId) {
      return { success: false, error: "Usuário não autenticado ou sem organização." };
    }

    const planConfig = MP_SUBSCRIPTION_PLANS[cycle]?.[planId];
    if (!planConfig) {
      return { success: false, error: "Plano inválido selecionado." };
    }

    const currentOrg = await prisma.organization.findUnique({
      where: { id: admin.organizationId },
      select: {
        id: true,
        plan: true,
        billing_cycle: true,
        subscription_status: true,
        mp_subscription_id: true,
        current_period_end: true,
      },
    });

    if (!currentOrg) {
      return { success: false, error: "Organização não encontrada." };
    }

    const currentNormalizedPlan = normalizePlan(currentOrg.plan);
    const currentCycle: BillingCycle =
      currentOrg.billing_cycle === "yearly" ? "yearly" : "monthly";
    const due = computeDueStatus(
      currentOrg.current_period_end,
      currentOrg.subscription_status,
      false,
    );

    if (
      currentOrg.subscription_status === "ACTIVE" &&
      Boolean(currentOrg.mp_subscription_id) &&
      !due.isOverdue &&
      currentNormalizedPlan === planId.toUpperCase() &&
      currentCycle === cycle
    ) {
      return {
        success: false,
        error: "Este já é o seu plano e ciclo de cobrança atual.",
      };
    }

    const token = process.env.MP_PLATFORM_ACCESS_TOKEN;
    if (!token) {
      return {
        success: false,
        error: "Configuração do Mercado Pago da plataforma ausente (MP_PLATFORM_ACCESS_TOKEN).",
      };
    }

    const rawAppUrl =
      process.env.NEXTAUTH_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      "https://www.totten.com.br";
    const safeBaseUrl =
      rawAppUrl.startsWith("https://") &&
      !rawAppUrl.includes("localhost") &&
      !rawAppUrl.includes("127.0.0.1")
        ? rawAppUrl.replace(/\/$/, "")
        : "https://www.totten.com.br";

    const backUrl = `${safeBaseUrl}/admin/plan?status=success`;

    // Modelo oficial com assinatura pendente e auto_recurring: retorna init_point sem exigir card_token_id
    const response = await fetch("https://api.mercadopago.com/preapproval", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        reason: `${planConfig.name} - Totten`,
        external_reference: `${admin.organizationId}|${planId.toUpperCase()}|${cycle}`,
        payer_email: admin.email || undefined,
        auto_recurring: {
          frequency: cycle === "yearly" ? 12 : 1,
          frequency_type: "months",
          transaction_amount: planConfig.price,
          currency_id: "BRL",
        },
        back_url: backUrl,
        status: "pending",
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("[MP_SUBSCRIPTION_ERROR]", data);
      return {
        success: false,
        error:
          data.message ||
          data.error ||
          "Não foi possível iniciar o checkout de assinatura.",
      };
    }

    // Só atualiza a intenção imediatamente quando a conta ainda não está ACTIVE;
    // se já está ativa, mantém o plano atual no banco até o Mercado Pago confirmar a nova assinatura.
    if (currentOrg.subscription_status !== "ACTIVE") {
      await prisma.organization.update({
        where: { id: admin.organizationId },
        data: {
          plan: planId.toUpperCase(),
          billing_cycle: cycle,
        },
      });
    }

    const initPoint = data.init_point;
    if (!initPoint) {
      return { success: false, error: "URL de checkout não retornada pelo Mercado Pago." };
    }

    return {
      success: true,
      initPoint,
    };
  } catch (error: any) {
    console.error("[CREATE_SUBSCRIPTION_CHECKOUT_EXCEPTION]", error);
    return {
      success: false,
      error: error?.message || "Erro inesperado ao gerar pagamento da assinatura.",
    };
  }
}

/**
 * Sincroniza manualmente ou após retorno do checkout o status da assinatura com o Mercado Pago.
 */
export async function syncMySubscriptionAction(preapprovalId?: string) {
  try {
    const admin = await getCurrentAdmin();
    if (!admin || !admin.organizationId) {
      return { success: false, synced: false, error: "Usuário não autenticado." };
    }

    const org = await prisma.organization.findUnique({
      where: { id: admin.organizationId },
      select: {
        id: true,
        mp_subscription_id: true,
        subscription_status: true,
      },
    });

    if (!org) {
      return { success: false, synced: false, error: "Organização não encontrada." };
    }

    const targetId = preapprovalId?.trim() || org.mp_subscription_id;
    const token = process.env.MP_PLATFORM_ACCESS_TOKEN;

    let synced = false;
    let message = "Dados do plano atualizados.";

    if (targetId && targetId !== "MASTER_EXEMPT_LIFETIME" && token) {
      const mpRes = await fetch(`https://api.mercadopago.com/preapproval/${targetId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      });

      if (mpRes.ok) {
        const subData = await mpRes.json();

        const parsedRef = parseSubscriptionExternalReference(subData.external_reference);

        // Garante isolamento multi-tenant verificando external_reference
        if (parsedRef?.organizationId === admin.organizationId) {
          const mpStatus = subData.status;
          let systemStatus = org.subscription_status;

          if (mpStatus === "authorized") {
            systemStatus = "ACTIVE";
          } else if (mpStatus === "paused") {
            systemStatus = "PAST_DUE";
          } else if (mpStatus === "cancelled") {
            systemStatus = "CANCELLED";
          }

          const matchedPlan =
            findPlanByPreapprovalId(subData.preapproval_plan_id) ||
            (parsedRef.plan
              ? {
                  plan: parsedRef.plan,
                  cycle: parsedRef.cycle || "monthly",
                }
              : null);
          const nextPaymentDate = subData.next_payment_date
            ? new Date(subData.next_payment_date)
            : null;

          // Se uma nova assinatura foi autorizada, cancela a anterior no Mercado Pago para evitar dupla cobrança
          if (
            mpStatus === "authorized" &&
            org.mp_subscription_id &&
            org.mp_subscription_id !== String(targetId) &&
            org.mp_subscription_id !== "MASTER_EXEMPT_LIFETIME"
          ) {
            try {
              await fetch(
                `https://api.mercadopago.com/preapproval/${org.mp_subscription_id}`,
                {
                  method: "PUT",
                  headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({ status: "cancelled" }),
                }
              );
            } catch (cancelErr) {
              console.warn(
                "[SYNC_SUBSCRIPTION] Falha ao cancelar assinatura anterior no Mercado Pago:",
                cancelErr
              );
            }
          }

          await prisma.organization.update({
            where: { id: admin.organizationId },
            data: {
              subscription_status: systemStatus,
              mp_subscription_id: String(targetId),
              ...(nextPaymentDate ? { current_period_end: nextPaymentDate } : {}),
              ...(mpStatus === "authorized" && matchedPlan
                ? {
                  plan: matchedPlan.plan,
                  billing_cycle: matchedPlan.cycle,
                }
                : {}),
            },
          });

          synced = true;
          message =
            mpStatus === "authorized"
              ? "Assinatura confirmada e atualizada com sucesso!"
              : "Status sincronizado com o Mercado Pago.";
        }
      }
    }

    revalidatePath("/admin/plan");
    revalidatePath("/admin");

    const data = await getMyPlanDetailsAction();

    return {
      success: true,
      synced,
      message,
      data,
    };
  } catch (error: any) {
    console.error("[SYNC_MY_SUBSCRIPTION_ERROR]", error);
    return {
      success: false,
      synced: false,
      error: error?.message || "Erro ao sincronizar dados da assinatura.",
    };
  }
}

/**
 * Cancela a assinatura ativa do cliente (tanto no Mercado Pago quanto na organização).
 */
export async function cancelMySubscriptionAction() {
  try {
    const admin = await getCurrentAdmin();
    if (!admin || !admin.organizationId) {
      return { success: false, error: "Usuário não autenticado ou sem organização." };
    }

    if (admin.role !== "OWNER") {
      return {
        success: false,
        error: "Apenas o proprietário da conta pode cancelar a assinatura.",
      };
    }

    const org = await prisma.organization.findUnique({
      where: { id: admin.organizationId },
      select: {
        id: true,
        mp_subscription_id: true,
      },
    });

    if (!org) {
      return { success: false, error: "Organização não encontrada." };
    }

    const isMasterExempt =
      org.id === MASTER_ORG_ID || org.mp_subscription_id === "MASTER_EXEMPT_LIFETIME";

    if (isMasterExempt) {
      return {
        success: false,
        error: "A conta administrativa master possui isenção vitalícia e não pode ser cancelada.",
      };
    }

    if (org.mp_subscription_id && org.mp_subscription_id !== "MASTER_EXEMPT_LIFETIME") {
      const token = process.env.MP_PLATFORM_ACCESS_TOKEN;
      if (!token) {
        return {
          success: false,
          error: "Configuração do Mercado Pago da plataforma ausente.",
        };
      }

      const mpRes = await fetch(
        `https://api.mercadopago.com/preapproval/${org.mp_subscription_id}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ status: "cancelled" }),
        }
      );

      if (!mpRes.ok) {
        const mpErr = await mpRes.json().catch(() => ({}));
        const errMsg = String(mpErr?.message || mpErr?.error || "").toLowerCase();
        const alreadyCancelled = errMsg.includes("cancel");

        if (!alreadyCancelled) {
          console.error("[CANCEL_MP_SUBSCRIPTION_ERROR]", mpErr);
          return {
            success: false,
            error:
              mpErr?.message ||
              "Não foi possível cancelar a cobrança no Mercado Pago. Tente novamente.",
          };
        }
      }
    }

    await prisma.organization.update({
      where: { id: admin.organizationId },
      data: {
        subscription_status: "CANCELLED",
      },
    });

    revalidatePath("/admin/plan");
    revalidatePath("/admin");

    const data = await getMyPlanDetailsAction();

    return {
      success: true,
      message: "Assinatura cancelada com sucesso.",
      data,
    };
  } catch (error: any) {
    console.error("[CANCEL_MY_SUBSCRIPTION_ERROR]", error);
    return {
      success: false,
      error: error?.message || "Erro inesperado ao cancelar assinatura.",
    };
  }
}

export interface SubscriptionInvoiceItem {
  id: string;
  mpPaymentId: string | null;
  mpSubscriptionId: string | null;
  plan: string;
  billingCycle: string;
  amount: number;
  status: string;
  paidAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  receiptUrl: string | null;
  createdAt: string;
}

/**
 * Lista e sincroniza (quando aplicável) as faturas da assinatura da organização logada.
 */
export async function getMySubscriptionInvoicesAction(): Promise<{
  success: boolean;
  invoices: SubscriptionInvoiceItem[];
  error?: string;
}> {
  try {
    const admin = await getCurrentAdmin();
    if (!admin || !admin.organizationId) {
      return { success: false, invoices: [], error: "Não autenticado." };
    }

    const org = await prisma.organization.findUnique({
      where: { id: admin.organizationId },
      select: {
        id: true,
        plan: true,
        billing_cycle: true,
        mp_subscription_id: true,
        current_period_end: true,
      },
    });

    if (!org) {
      return { success: false, invoices: [], error: "Organização não encontrada." };
    }

    // Sincronização não-bloqueante de pagamentos autorizados no Mercado Pago
    const token = process.env.MP_PLATFORM_ACCESS_TOKEN;
    if (
      token &&
      org.mp_subscription_id &&
      org.mp_subscription_id !== "MASTER_EXEMPT_LIFETIME"
    ) {
      try {
        const res = await fetch(
          `https://api.mercadopago.com/authorized_payments/search?preapproval_id=${encodeURIComponent(org.mp_subscription_id)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          },
        );
        if (res.ok) {
          const data = await res.json();
          const results: any[] = Array.isArray(data?.results) ? data.results : [];
          for (const item of results) {
            const mpPaymentId = item?.payment?.id
              ? String(item.payment.id)
              : item?.id
                ? String(item.id)
                : null;
            const amount = Number(item?.transaction_amount ?? 0);
            if (!mpPaymentId || amount <= 0) continue;

            const rawStatus = String(item?.payment?.status || item?.status || "").toLowerCase();
            const status =
              rawStatus === "approved" || rawStatus === "processed"
                ? "PAID"
                : rawStatus === "rejected" || rawStatus === "cancelled"
                  ? "FAILED"
                  : rawStatus === "refunded"
                    ? "REFUNDED"
                    : "PENDING";

            const paidDate = item?.debit_date || item?.date_created
              ? new Date(item.debit_date || item.date_created)
              : null;

            await prisma.subscriptionInvoice.upsert({
              where: { mp_payment_id: mpPaymentId },
              create: {
                organization_id: org.id,
                mp_payment_id: mpPaymentId,
                mp_subscription_id: org.mp_subscription_id,
                plan: org.plan || "BASIC",
                billing_cycle: org.billing_cycle || "monthly",
                amount,
                status,
                paid_at: status === "PAID" ? paidDate || new Date() : null,
                period_start: paidDate || new Date(),
                period_end: org.current_period_end,
              },
              update: {
                status,
                paid_at: status === "PAID" ? paidDate || new Date() : undefined,
              },
            });
          }
        }
      } catch (syncErr) {
        console.warn("[GET_INVOICES_MP_SYNC]", syncErr);
      }
    }

    const rows = await prisma.subscriptionInvoice.findMany({
      where: { organization_id: org.id },
      orderBy: [{ paid_at: "desc" }, { created_at: "desc" }],
      take: 50,
    });

    return {
      success: true,
      invoices: rows.map((row) => ({
        id: row.id,
        mpPaymentId: row.mp_payment_id,
        mpSubscriptionId: row.mp_subscription_id,
        plan: row.plan,
        billingCycle: row.billing_cycle,
        amount: Number(row.amount),
        status: row.status,
        paidAt: row.paid_at ? row.paid_at.toISOString() : null,
        periodStart: row.period_start ? row.period_start.toISOString() : null,
        periodEnd: row.period_end ? row.period_end.toISOString() : null,
        receiptUrl: row.receipt_url,
        createdAt: row.created_at.toISOString(),
      })),
    };
  } catch (error: any) {
    console.error("[GET_MY_SUBSCRIPTION_INVOICES_ERROR]", error);
    return {
      success: false,
      invoices: [],
      error: "Erro ao carregar histórico de faturas.",
    };
  }
}
