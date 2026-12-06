"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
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
  ensureStripeCustomer,
  getAppBaseUrl,
  getStripeClient,
  recordStripeInvoice,
  syncStripeCheckoutSession,
  syncStripeSubscriptionObject,
  type StripeCheckoutPaymentMethod,
} from "@/lib/stripe";
import {
  checkOrganizationSubscription,
  type SubscriptionAccess,
} from "@/lib/server/services/subscription/subscription-guard";
import { enforceOrganizationProfessionalLimit } from "@/lib/server/services/subscription/entitlements";

const MASTER_ORG_ID = "cmw6jrh6t0000cgxgwi7hi285";
const MASTER_ADMIN_ID = "cmw6jrhek0003cgxgoznhpzm6";
const MASTER_ADMIN_EMAIL = "tottenappbr@gmail.com";

async function resolveRequestOrigin(): Promise<string | null> {
  try {
    const hdrs = await headers();
    const origin = hdrs.get("origin");
    if (origin) return origin;
    const host = hdrs.get("x-forwarded-host") || hdrs.get("host");
    if (!host) return null;
    const proto =
      hdrs.get("x-forwarded-proto") ||
      (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
    return `${proto}://${host}`;
  } catch {
    return null;
  }
}

export type MyPlanStatus = SubscriptionAccess["status"];

export interface MyPlanData {
  organizationId: string;
  organizationName: string;
  isSystemOwner: boolean;
  isMasterExempt: boolean;
  adminRole: string;
  rawPlan: string | null;
  plan: OfficialPlan;
  effectivePlan: OfficialPlan;
  billingCycle: BillingCycle;
  subscriptionStatus: MyPlanStatus;
  isBlocked: boolean;
  blockReason?: string;
  mpSubscriptionId: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  billingProvider:
    | "stripe_subscription"
    | "stripe_pix"
    | "mercadopago"
    | "manual"
    | "exempt"
    | "none";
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
          billing_cycle: true,
          subscription_status: true,
          mp_subscription_id: true,
          stripe_customer_id: true,
          stripe_subscription_id: true,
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
    : rawStatus === "TRIAL"
      ? "TRIAL"
      : validStatuses.includes(subAccess.status)
        ? subAccess.status
        : validStatuses.includes(rawStatus as MyPlanStatus)
          ? (rawStatus as MyPlanStatus)
          : subAccess.status;

  const plan: OfficialPlan = isMasterExempt
    ? "ADVANCED"
    : subscriptionStatus === "TRIAL"
      ? "MEDIUM"
      : normalizePlan(org.plan);
  const effectivePlan: OfficialPlan =
    subAccess.entitlements?.effectivePlan ?? plan;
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
    subscriptionStatus === "ACTIVE" &&
    !org.mp_subscription_id &&
    !org.stripe_subscription_id &&
    !org.stripe_customer_id &&
    !isMasterExempt;

  const billingProvider: MyPlanData["billingProvider"] = isMasterExempt
    ? "exempt"
    : org.stripe_subscription_id
      ? "stripe_subscription"
      : org.mp_subscription_id
        ? "mercadopago"
        : org.stripe_customer_id && subscriptionStatus === "ACTIVE"
          ? "stripe_pix"
          : isManagedManually
            ? "manual"
            : "none";

  return {
    organizationId: org.id,
    organizationName: org.name,
    isSystemOwner,
    isMasterExempt,
    adminRole: admin.role,
    rawPlan: org.plan,
    plan,
    effectivePlan,
    billingCycle,
    subscriptionStatus,
    isBlocked: subAccess.isBlocked,
    blockReason: subAccess.reason,
    mpSubscriptionId: org.mp_subscription_id,
    stripeCustomerId: org.stripe_customer_id,
    stripeSubscriptionId: org.stripe_subscription_id,
    billingProvider,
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
  cycle: BillingCycle,
  paymentMethod: StripeCheckoutPaymentMethod = "subscription",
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

    const officialPlan = planId.toUpperCase() as OfficialPlan;
    const priceAmount = PLAN_PRICES[officialPlan]?.[cycle];
    if (!priceAmount || priceAmount <= 0) {
      return { success: false, error: "Valor do plano inválido." };
    }

    const currentOrg = await prisma.organization.findUnique({
      where: { id: admin.organizationId },
      select: {
        id: true,
        name: true,
        plan: true,
        billing_cycle: true,
        subscription_status: true,
        mp_subscription_id: true,
        stripe_customer_id: true,
        stripe_subscription_id: true,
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

    const hasRecurring = Boolean(
      currentOrg.stripe_subscription_id || currentOrg.mp_subscription_id,
    );
    if (
      paymentMethod === "subscription" &&
      currentOrg.subscription_status === "ACTIVE" &&
      hasRecurring &&
      !due.isOverdue &&
      currentNormalizedPlan === officialPlan &&
      currentCycle === cycle
    ) {
      return {
        success: false,
        error: "Este já é o seu plano e ciclo de cobrança atual.",
      };
    }

    const stripe = getStripeClient();
    const customerId = await ensureStripeCustomer(currentOrg, admin.email);
    const baseUrl = getAppBaseUrl(await resolveRequestOrigin());
    const unitAmount = Math.round(priceAmount * 100);

    const successUrl = `${baseUrl}/admin/plan?status=success&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${baseUrl}/admin/plan?status=cancelled`;

    const metadata = {
      organizationId: currentOrg.id,
      plan: officialPlan,
      billingCycle: cycle,
      paymentMethod,
    };

    const session =
      paymentMethod === "pix"
        ? await stripe.checkout.sessions.create({
            mode: "payment",
            customer: customerId,
            locale: "pt-BR",
            allowed_payment_method_types: ["pix"],
            payment_method_options: {
              pix: {
                expires_after_seconds: 86400,
              },
            },
            line_items: [
              {
                price_data: {
                  currency: "brl",
                  unit_amount: unitAmount,
                  product_data: {
                    name: `${planConfig.name} (${cycle === "yearly" ? "1 ano" : "30 dias"}) - Totten`,
                  },
                },
                quantity: 1,
              },
            ],
            payment_intent_data: {
              metadata,
            },
            metadata,
            success_url: successUrl,
            cancel_url: cancelUrl,
          })
        : await stripe.checkout.sessions.create({
            mode: "subscription",
            customer: customerId,
            locale: "pt-BR",
            allow_promotion_codes: true,
            line_items: [
              {
                price_data: {
                  currency: "brl",
                  unit_amount: unitAmount,
                  recurring: {
                    interval: cycle === "yearly" ? "year" : "month",
                  },
                  product_data: {
                    name: `${planConfig.name} - Totten`,
                  },
                },
                quantity: 1,
              },
            ],
            subscription_data: {
              metadata,
            },
            metadata,
            success_url: successUrl,
            cancel_url: cancelUrl,
          });

    // Só atualiza a intenção imediatamente quando a conta ainda não está ACTIVE;
    // se já está ativa, mantém o plano atual no banco até a Stripe confirmar o pagamento.
    if (currentOrg.subscription_status !== "ACTIVE") {
      await prisma.organization.update({
        where: { id: admin.organizationId },
        data: {
          plan: officialPlan,
          billing_cycle: cycle,
        },
      });
    }

    if (!session.url) {
      return {
        success: false,
        error: "Não foi possível iniciar o checkout de pagamento agora. Tente novamente em instantes.",
      };
    }

    return {
      success: true,
      initPoint: session.url,
    };
  } catch (error: any) {
    console.error("[CREATE_SUBSCRIPTION_CHECKOUT_EXCEPTION]", error);
    const rawMsg = String(error?.message || "").toLowerCase();
    if (paymentMethod === "pix" && (rawMsg.includes("pix") || rawMsg.includes("payment_method"))) {
      return {
        success: false,
        error:
          "O pagamento via Pix está temporariamente indisponível. Tente pagar com cartão ou fale com o suporte.",
      };
    }
    return {
      success: false,
      error:
        "Não foi possível iniciar o pagamento no momento. Tente novamente em instantes ou fale com o suporte.",
    };
  }
}

/**
 * Abre o Portal do Cliente da Stripe para gerenciar cartão, faturas e assinatura.
 */
export async function createBillingPortalSessionAction(): Promise<{
  success: boolean;
  url?: string;
  error?: string;
}> {
  try {
    const admin = await getCurrentAdmin();
    if (!admin || !admin.organizationId) {
      return { success: false, error: "Usuário não autenticado ou sem organização." };
    }

    const org = await prisma.organization.findUnique({
      where: { id: admin.organizationId },
      select: {
        id: true,
        stripe_customer_id: true,
      },
    });

    if (!org?.stripe_customer_id) {
      return {
        success: false,
        error: "Nenhum histórico de cobrança na Stripe encontrado para esta organização.",
      };
    }

    const stripe = getStripeClient();
    const baseUrl = getAppBaseUrl(await resolveRequestOrigin());
    const portalSession = await stripe.billingPortal.sessions.create({
      customer: org.stripe_customer_id,
      return_url: `${baseUrl}/admin/plan`,
    });

    return {
      success: true,
      url: portalSession.url,
    };
  } catch (error: any) {
    console.error("[CREATE_BILLING_PORTAL_ERROR]", error);
    const rawMsg = String(error?.message || "");
    if (
      rawMsg.includes("No configuration provided") ||
      rawMsg.toLowerCase().includes("portal configuration")
    ) {
      return {
        success: false,
        error:
          "O portal de cobrança está temporariamente indisponível. Fale com o suporte para alterar seus dados de pagamento.",
      };
    }
    return {
      success: false,
      error: "Não foi possível abrir o portal de cobrança no momento. Tente novamente em instantes.",
    };
  }
}

/**
 * Sincroniza manualmente ou após retorno do checkout o status da assinatura (Stripe ou Mercado Pago legado).
 */
export async function syncMySubscriptionAction(
  arg?: string | { preapprovalId?: string; sessionId?: string },
) {
  try {
    const admin = await getCurrentAdmin();
    if (!admin || !admin.organizationId) {
      return { success: false, synced: false, error: "Usuário não autenticado." };
    }

    const sessionId = typeof arg === "object" ? arg?.sessionId?.trim() : undefined;
    const preapprovalId =
      typeof arg === "string" ? arg.trim() : arg?.preapprovalId?.trim();

    const org = await prisma.organization.findUnique({
      where: { id: admin.organizationId },
      select: {
        id: true,
        mp_subscription_id: true,
        stripe_customer_id: true,
        stripe_subscription_id: true,
        subscription_status: true,
      },
    });

    if (!org) {
      return { success: false, synced: false, error: "Organização não encontrada." };
    }

    let synced = false;
    let message = "Dados do plano atualizados.";

    if (sessionId) {
      const res = await syncStripeCheckoutSession(sessionId, admin.organizationId);
      synced = res.synced;
      if (res.message) message = res.message;
    } else if (org.stripe_subscription_id && process.env.STRIPE_SECRET_KEY) {
      const stripe = getStripeClient();
      const sub = await stripe.subscriptions.retrieve(org.stripe_subscription_id);
      const res = await syncStripeSubscriptionObject(sub);
      synced = res.synced;
      if (synced) {
        message =
          sub.status === "active" || sub.status === "trialing"
            ? "Assinatura Stripe confirmada e atualizada!"
            : "Status sincronizado com a Stripe.";
      }
    } else if (org.stripe_customer_id && process.env.STRIPE_SECRET_KEY) {
      const stripe = getStripeClient();
      const sessions = await stripe.checkout.sessions.list({
        customer: org.stripe_customer_id,
        limit: 5,
      });
      const paidSession = sessions.data.find(
        (s) =>
          s.payment_status === "paid" &&
          s.metadata?.organizationId === admin.organizationId,
      );
      if (paidSession) {
        const res = await syncStripeCheckoutSession(paidSession.id, admin.organizationId);
        synced = res.synced;
        if (res.message) message = res.message;
      }
    }

    const targetMpId = preapprovalId || org.mp_subscription_id;
    const mpToken = process.env.MP_PLATFORM_ACCESS_TOKEN;

    if (
      !synced &&
      !sessionId &&
      targetMpId &&
      targetMpId !== "MASTER_EXEMPT_LIFETIME" &&
      mpToken
    ) {
      const mpRes = await fetch(`https://api.mercadopago.com/preapproval/${targetMpId}`, {
        headers: {
          Authorization: `Bearer ${mpToken}`,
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
            org.mp_subscription_id !== String(targetMpId) &&
            org.mp_subscription_id !== "MASTER_EXEMPT_LIFETIME"
          ) {
            try {
              await fetch(
                `https://api.mercadopago.com/preapproval/${org.mp_subscription_id}`,
                {
                  method: "PUT",
                  headers: {
                    Authorization: `Bearer ${mpToken}`,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({ status: "cancelled" }),
                },
              );
            } catch (cancelErr) {
              console.warn(
                "[SYNC_SUBSCRIPTION] Falha ao cancelar assinatura anterior no Mercado Pago:",
                cancelErr,
              );
            }
          }

          await prisma.organization.update({
            where: { id: admin.organizationId },
            data: {
              subscription_status: systemStatus,
              mp_subscription_id: String(targetMpId),
              ...(nextPaymentDate ? { current_period_end: nextPaymentDate } : {}),
              ...(mpStatus === "authorized" && matchedPlan
                ? {
                    plan: matchedPlan.plan,
                    billing_cycle: matchedPlan.cycle,
                  }
                : {}),
            },
          });

          if (mpStatus === "authorized") {
            await enforceOrganizationProfessionalLimit(admin.organizationId).catch(
              (err) => console.warn("[MP_SYNC_LIMIT_ENFORCE]", err),
            );
          }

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
      error: "Não foi possível verificar o status da assinatura agora. Tente novamente em instantes.",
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
        stripe_subscription_id: true,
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

    if (org.stripe_subscription_id) {
      const stripe = getStripeClient();
      try {
        await stripe.subscriptions.cancel(org.stripe_subscription_id);
      } catch (stripeErr: any) {
        if (
          stripeErr?.code !== "resource_missing" &&
          stripeErr?.statusCode !== 404
        ) {
          console.error("[CANCEL_STRIPE_SUBSCRIPTION_ERROR]", stripeErr);
          return {
            success: false,
            error:
              "Não foi possível cancelar a assinatura no momento. Tente novamente em instantes ou fale com o suporte.",
          };
        }
      }
    }

    if (org.mp_subscription_id && org.mp_subscription_id !== "MASTER_EXEMPT_LIFETIME") {
      const token = process.env.MP_PLATFORM_ACCESS_TOKEN;
      if (!token) {
        console.error("[CANCEL_MP_SUBSCRIPTION_MISSING_TOKEN]");
        return {
          success: false,
          error:
            "Não foi possível cancelar a assinatura no momento. Tente novamente em instantes ou fale com o suporte.",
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
              "Não foi possível cancelar a assinatura no momento. Tente novamente em instantes ou fale com o suporte.",
          };
        }
      }
    }

    await prisma.organization.update({
      where: { id: admin.organizationId },
      data: {
        subscription_status: "CANCELLED",
        stripe_subscription_id: null,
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
      error: "Não foi possível concluir o cancelamento agora. Tente novamente em instantes.",
    };
  }
}

export interface SubscriptionInvoiceItem {
  id: string;
  mpPaymentId: string | null;
  mpSubscriptionId: string | null;
  stripeInvoiceId: string | null;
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
        stripe_customer_id: true,
        current_period_end: true,
      },
    });

    if (!org) {
      return { success: false, invoices: [], error: "Organização não encontrada." };
    }

    // Sincronização não-bloqueante de faturas na Stripe
    if (org.stripe_customer_id && process.env.STRIPE_SECRET_KEY) {
      try {
        const stripe = getStripeClient();
        const stripeInvoices = await stripe.invoices.list({
          customer: org.stripe_customer_id,
          limit: 20,
        });
        for (const inv of stripeInvoices.data) {
          await recordStripeInvoice(inv, { fallbackOrgId: org.id });
        }
      } catch (stripeInvErr) {
        console.warn("[GET_INVOICES_STRIPE_SYNC]", stripeInvErr);
      }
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
        stripeInvoiceId: row.stripe_invoice_id,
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
