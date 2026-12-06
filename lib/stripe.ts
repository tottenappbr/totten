// lib/stripe.ts
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { PLAN_PRICES, normalizePlan, type OfficialPlan } from "@/lib/plans";
import { enforceOrganizationProfessionalLimit } from "@/lib/server/services/subscription/entitlements";
import {
  notifySubscriptionCancelled,
  notifySubscriptionPastDue,
} from "@/lib/server/services/subscription/subscription-emails";
import type { BillingCycle } from "@/lib/mercadopago/plans-config";

export type StripeCheckoutPaymentMethod = "subscription" | "pix";

export function getStripeClient(): Stripe {
  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) {
    throw new Error("Configuração da Stripe ausente (STRIPE_SECRET_KEY).");
  }

  return new Stripe(apiKey, {
    httpClient: Stripe.createFetchHttpClient(),
  });
}

function isAllowedOrigin(url: string): boolean {
  if (url.startsWith("https://")) return true;
  if (
    process.env.NODE_ENV !== "production" &&
    (url.startsWith("http://localhost") || url.startsWith("http://127.0.0.1"))
  ) {
    return true;
  }
  return false;
}

export function getAppBaseUrl(requestOrigin?: string | null): string {
  if (requestOrigin) {
    const cleanedOrigin = requestOrigin.trim().replace(/\/$/, "");
    if (isAllowedOrigin(cleanedOrigin)) {
      return cleanedOrigin;
    }
  }

  const rawAppUrl =
    process.env.NEXTAUTH_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://www.totten.com.br";
  const cleaned = rawAppUrl.trim().replace(/\/$/, "");

  if (isAllowedOrigin(cleaned)) {
    return cleaned;
  }

  return "https://www.totten.com.br";
}

export function getSubscriptionPeriodEnd(sub: Stripe.Subscription): Date | null {
  const itemPeriodEnd = sub.items?.data?.[0]?.current_period_end;
  const legacyPeriodEnd = (sub as unknown as { current_period_end?: number })
    .current_period_end;
  const unixSeconds = itemPeriodEnd ?? legacyPeriodEnd;
  if (!unixSeconds || typeof unixSeconds !== "number") return null;
  return new Date(unixSeconds * 1000);
}

export function getInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const parentSub = invoice.parent?.subscription_details?.subscription;
  const legacySub = (
    invoice as unknown as { subscription?: string | Stripe.Subscription | null }
  ).subscription;
  const raw = parentSub ?? legacySub;
  if (!raw) return null;
  return typeof raw === "string" ? raw : raw.id;
}

export function mapStripeSubscriptionStatus(
  status: Stripe.Subscription.Status,
): "ACTIVE" | "PAST_DUE" | "CANCELLED" | null {
  switch (status) {
    case "active":
    case "trialing":
      return "ACTIVE";
    case "past_due":
    case "unpaid":
      return "PAST_DUE";
    case "canceled":
    case "incomplete_expired":
      return "CANCELLED";
    default:
      return null;
  }
}

export function computeNextPeriodEnd(
  currentPeriodEnd: Date | null,
  isCurrentlyActive: boolean,
  isSamePlan: boolean,
  cycle: BillingCycle,
): Date {
  const now = new Date();
  const base =
    isCurrentlyActive && isSamePlan && currentPeriodEnd && currentPeriodEnd > now
      ? new Date(currentPeriodEnd)
      : now;

  const next = new Date(base);
  if (cycle === "yearly") {
    next.setUTCFullYear(next.getUTCFullYear() + 1);
  } else {
    next.setUTCMonth(next.getUTCMonth() + 1);
  }
  return next;
}

export async function ensureStripeCustomer(
  org: { id: string; name: string; stripe_customer_id: string | null },
  email?: string | null,
): Promise<string> {
  const stripe = getStripeClient();

  if (org.stripe_customer_id) {
    try {
      const existing = await stripe.customers.retrieve(org.stripe_customer_id);
      if (!("deleted" in existing && existing.deleted)) {
        return existing.id;
      }
    } catch (err: unknown) {
      const stripeErr = err as { code?: string; statusCode?: number };
      if (stripeErr?.code !== "resource_missing" && stripeErr?.statusCode !== 404) {
        throw err;
      }
    }
  }

  const customer = await stripe.customers.create({
    name: org.name,
    email: email || undefined,
    metadata: {
      organizationId: org.id,
    },
  });

  await prisma.organization.update({
    where: { id: org.id },
    data: { stripe_customer_id: customer.id },
  });

  return customer.id;
}

export async function cancelPreviousMpSubscriptionIfNeeded(
  mpSubscriptionId?: string | null,
): Promise<void> {
  if (!mpSubscriptionId || mpSubscriptionId === "MASTER_EXEMPT_LIFETIME") return;

  const token = process.env.MP_PLATFORM_ACCESS_TOKEN;
  if (!token) return;

  try {
    await fetch(`https://api.mercadopago.com/preapproval/${mpSubscriptionId}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status: "cancelled" }),
    });
  } catch (err) {
    console.warn(
      `[STRIPE_SYNC] Falha não-bloqueante ao cancelar assinatura MP ${mpSubscriptionId}:`,
      err,
    );
  }
}

export async function cancelPreviousStripeSubscriptionIfNeeded(
  stripe: Stripe,
  oldSubId?: string | null,
  newSubId?: string | null,
): Promise<void> {
  if (!oldSubId || oldSubId === newSubId) return;

  try {
    await stripe.subscriptions.cancel(oldSubId);
  } catch (err: unknown) {
    const stripeErr = err as { code?: string; statusCode?: number };
    if (stripeErr?.code !== "resource_missing" && stripeErr?.statusCode !== 404) {
      console.warn(
        `[STRIPE_SYNC] Falha não-bloqueante ao cancelar assinatura Stripe anterior ${oldSubId}:`,
        err,
      );
    }
  }
}

export async function recordStripeInvoice(
  invoice: Stripe.Invoice,
  options?: {
    fallbackOrgId?: string;
    forcedStatus?: "PAID" | "FAILED" | "PENDING" | "REFUNDED";
  },
): Promise<void> {
  if (!invoice.id) return;

  const subDetailsMeta = invoice.parent?.subscription_details?.metadata;
  const subscriptionId = getInvoiceSubscriptionId(invoice);
  const customerId =
    typeof invoice.customer === "string"
      ? invoice.customer
      : invoice.customer?.id ?? null;

  let org = null as {
    id: string;
    plan: string | null;
    billing_cycle: string | null;
  } | null;

  const metaOrgId =
    subDetailsMeta?.organizationId ||
    invoice.metadata?.organizationId ||
    options?.fallbackOrgId;

  if (metaOrgId) {
    org = await prisma.organization.findUnique({
      where: { id: metaOrgId },
      select: { id: true, plan: true, billing_cycle: true },
    });
  }

  if (!org && subscriptionId) {
    org = await prisma.organization.findFirst({
      where: { stripe_subscription_id: subscriptionId },
      select: { id: true, plan: true, billing_cycle: true },
    });
  }

  if (!org && customerId) {
    org = await prisma.organization.findFirst({
      where: { stripe_customer_id: customerId },
      select: { id: true, plan: true, billing_cycle: true },
    });
  }

  if (!org) return;

  const rawPlan = subDetailsMeta?.plan || invoice.metadata?.plan || org.plan;
  const plan = normalizePlan(rawPlan);
  const rawCycle =
    subDetailsMeta?.billingCycle || invoice.metadata?.billingCycle || org.billing_cycle;
  const cycle: BillingCycle = rawCycle === "yearly" ? "yearly" : "monthly";

  const amountCents = invoice.amount_paid > 0 ? invoice.amount_paid : invoice.amount_due;
  const amount = Number(((amountCents || 0) / 100).toFixed(2));
  if (amount <= 0) return;

  const status: "PAID" | "FAILED" | "PENDING" | "REFUNDED" =
    options?.forcedStatus ??
    (invoice.status === "paid"
      ? "PAID"
      : invoice.status === "uncollectible" || invoice.status === "void"
        ? "FAILED"
        : "PENDING");

  const linePeriod = invoice.lines?.data?.[0]?.period;
  const periodStart = linePeriod?.start
    ? new Date(linePeriod.start * 1000)
    : invoice.period_start
      ? new Date(invoice.period_start * 1000)
      : new Date(invoice.created * 1000);
  const periodEnd = linePeriod?.end
    ? new Date(linePeriod.end * 1000)
    : invoice.period_end
      ? new Date(invoice.period_end * 1000)
      : null;

  const paidUnix = invoice.status_transitions?.paid_at;
  const paidAt =
    status === "PAID" ? (paidUnix ? new Date(paidUnix * 1000) : new Date()) : null;
  const receiptUrl = invoice.hosted_invoice_url || invoice.invoice_pdf || null;

  await prisma.subscriptionInvoice.upsert({
    where: { stripe_invoice_id: invoice.id },
    create: {
      organization_id: org.id,
      stripe_invoice_id: invoice.id,
      plan,
      billing_cycle: cycle,
      amount,
      status,
      paid_at: paidAt,
      period_start: periodStart,
      period_end: periodEnd,
      receipt_url: receiptUrl,
    },
    update: {
      status,
      amount,
      ...(paidAt ? { paid_at: paidAt } : {}),
      ...(periodEnd ? { period_end: periodEnd } : {}),
      ...(receiptUrl ? { receipt_url: receiptUrl } : {}),
    },
  });
}

export async function syncStripeSubscriptionObject(
  sub: Stripe.Subscription,
): Promise<{ synced: boolean; organizationId?: string }> {
  const customerId =
    typeof sub.customer === "string" ? sub.customer : sub.customer?.id ?? null;

  let org = sub.metadata?.organizationId
    ? await prisma.organization.findUnique({
        where: { id: sub.metadata.organizationId },
        select: {
          id: true,
          plan: true,
          billing_cycle: true,
          subscription_status: true,
          mp_subscription_id: true,
          stripe_subscription_id: true,
          stripe_customer_id: true,
        },
      })
    : null;

  if (!org) {
    org = await prisma.organization.findFirst({
      where: { stripe_subscription_id: sub.id },
      select: {
        id: true,
        plan: true,
        billing_cycle: true,
        subscription_status: true,
        mp_subscription_id: true,
        stripe_subscription_id: true,
        stripe_customer_id: true,
      },
    });
  }

  if (!org && customerId) {
    org = await prisma.organization.findFirst({
      where: { stripe_customer_id: customerId },
      select: {
        id: true,
        plan: true,
        billing_cycle: true,
        subscription_status: true,
        mp_subscription_id: true,
        stripe_subscription_id: true,
        stripe_customer_id: true,
      },
    });
  }

  if (!org) return { synced: false };
  if (org.mp_subscription_id === "MASTER_EXEMPT_LIFETIME") {
    return { synced: false, organizationId: org.id };
  }

  const mappedStatus = mapStripeSubscriptionStatus(sub.status);
  if (!mappedStatus) {
    return { synced: false, organizationId: org.id };
  }

  // Não deixa um cancelamento de assinatura antiga sobrescrever uma nova assinatura ativa
  if (
    mappedStatus === "CANCELLED" &&
    org.stripe_subscription_id &&
    org.stripe_subscription_id !== sub.id
  ) {
    return { synced: false, organizationId: org.id };
  }

  const plan = sub.metadata?.plan
    ? normalizePlan(sub.metadata.plan)
    : normalizePlan(org.plan);
  const itemInterval = sub.items?.data?.[0]?.price?.recurring?.interval;
  const cycle: BillingCycle =
    sub.metadata?.billingCycle === "yearly" || itemInterval === "year"
      ? "yearly"
      : "monthly";
  const periodEnd = getSubscriptionPeriodEnd(sub);

  await prisma.organization.update({
    where: { id: org.id },
    data: {
      subscription_status: mappedStatus,
      ...(mappedStatus === "ACTIVE" ? { plan, billing_cycle: cycle } : {}),
      ...(periodEnd && mappedStatus !== "CANCELLED"
        ? { current_period_end: periodEnd }
        : {}),
      ...(customerId ? { stripe_customer_id: customerId } : {}),
      stripe_subscription_id: mappedStatus === "CANCELLED" ? null : sub.id,
    },
  });

  if (mappedStatus === "ACTIVE") {
    await enforceOrganizationProfessionalLimit(org.id).catch((err) =>
      console.warn("[STRIPE_LIMIT_ENFORCE]", err),
    );
  } else if (
    mappedStatus === "CANCELLED" &&
    org.subscription_status !== "CANCELLED"
  ) {
    await notifySubscriptionCancelled(org.id, "stripe_deleted").catch((err) =>
      console.warn("[STRIPE_NOTIFY_CANCEL]", org.id, err),
    );
  } else if (
    mappedStatus === "PAST_DUE" &&
    org.subscription_status !== "PAST_DUE"
  ) {
    await notifySubscriptionPastDue(org.id, "stripe_payment_failed").catch(
      (err) => console.warn("[STRIPE_NOTIFY_PAST_DUE]", org.id, err),
    );
  }

  return { synced: true, organizationId: org.id };
}

export async function syncStripeCheckoutSession(
  sessionId: string,
  expectedOrgId?: string,
): Promise<{
  synced: boolean;
  status: string;
  plan?: OfficialPlan;
  cycle?: BillingCycle;
  message?: string;
}> {
  const stripe = getStripeClient();
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["subscription", "payment_intent.latest_charge", "invoice"],
  });

  const expandedSub =
    session.subscription && typeof session.subscription !== "string"
      ? session.subscription
      : null;

  const organizationId =
    session.metadata?.organizationId || expandedSub?.metadata?.organizationId;

  if (!organizationId) {
    return {
      synced: false,
      status: session.payment_status,
      message: "Sessão sem organização vinculada.",
    };
  }

  if (expectedOrgId && organizationId !== expectedOrgId) {
    return {
      synced: false,
      status: session.payment_status,
      message: "Sessão pertence a outra organização.",
    };
  }

  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      id: true,
      plan: true,
      billing_cycle: true,
      subscription_status: true,
      current_period_end: true,
      mp_subscription_id: true,
      stripe_subscription_id: true,
      stripe_customer_id: true,
    },
  });

  if (!org) {
    return {
      synced: false,
      status: session.payment_status,
      message: "Organização não encontrada.",
    };
  }

  const plan = normalizePlan(session.metadata?.plan || expandedSub?.metadata?.plan);
  const rawCycle =
    session.metadata?.billingCycle || expandedSub?.metadata?.billingCycle;
  const cycle: BillingCycle = rawCycle === "yearly" ? "yearly" : "monthly";
  const customerId =
    typeof session.customer === "string"
      ? session.customer
      : session.customer?.id ?? org.stripe_customer_id;

  // Fluxo 1: Assinatura recorrente (Cartão, Apple Pay, Google Pay, Link ou Pix Automático)
  if (session.mode === "subscription" && session.subscription) {
    const sub =
      expandedSub ??
      (await stripe.subscriptions.retrieve(session.subscription as string));

    const mappedStatus =
      mapStripeSubscriptionStatus(sub.status) ??
      (session.payment_status === "paid" ? "ACTIVE" : null);

    if (!mappedStatus) {
      return {
        synced: false,
        status: sub.status,
        message: "Aguardando confirmação do pagamento na Stripe.",
      };
    }

    if (mappedStatus === "ACTIVE") {
      await Promise.all([
        cancelPreviousMpSubscriptionIfNeeded(org.mp_subscription_id),
        cancelPreviousStripeSubscriptionIfNeeded(
          stripe,
          org.stripe_subscription_id,
          sub.id,
        ),
      ]);
    }

    const periodEnd = getSubscriptionPeriodEnd(sub);
    await prisma.organization.update({
      where: { id: org.id },
      data: {
        subscription_status: mappedStatus,
        ...(mappedStatus === "ACTIVE"
          ? {
              plan,
              billing_cycle: cycle,
              mp_subscription_id: null,
            }
          : {}),
        ...(periodEnd ? { current_period_end: periodEnd } : {}),
        ...(customerId ? { stripe_customer_id: customerId } : {}),
        stripe_subscription_id: sub.id,
      },
    });

    if (session.invoice) {
      const inv =
        typeof session.invoice === "string"
          ? await stripe.invoices.retrieve(session.invoice)
          : session.invoice;
      await recordStripeInvoice(inv, {
        fallbackOrgId: org.id,
        forcedStatus: session.payment_status === "paid" ? "PAID" : undefined,
      });
    }

    if (mappedStatus === "ACTIVE") {
      await enforceOrganizationProfessionalLimit(org.id).catch((err) =>
        console.warn("[STRIPE_LIMIT_ENFORCE]", err),
      );
    }

    return {
      synced: true,
      status: mappedStatus,
      plan,
      cycle,
      message:
        mappedStatus === "ACTIVE"
          ? "Assinatura confirmada e ativada com sucesso!"
          : "Status da assinatura atualizado.",
    };
  }

  // Fluxo 2: Pix avulso (mode === "payment")
  if (session.mode === "payment") {
    if (session.payment_status !== "paid") {
      return {
        synced: false,
        status: session.payment_status,
        message: "Pagamento Pix ainda pendente de confirmação.",
      };
    }

    // Evita reaplicar o mesmo pagamento Pix se já foi registrado
    const existingInvoice = await prisma.subscriptionInvoice.findUnique({
      where: { stripe_invoice_id: session.id },
      select: { id: true, status: true },
    });

    if (existingInvoice?.status === "PAID") {
      return {
        synced: true,
        status: "ACTIVE",
        plan,
        cycle,
        message: "Pagamento Pix já confirmado anteriormente.",
      };
    }

    const isCurrentlyActive = org.subscription_status === "ACTIVE";
    const isSamePlan = normalizePlan(org.plan) === plan;
    const nextPeriodEnd = computeNextPeriodEnd(
      org.current_period_end,
      isCurrentlyActive,
      isSamePlan,
      cycle,
    );

    // Ao migrar para Pix avulso, cancela eventuais assinaturas recorrentes antigas
    await Promise.all([
      cancelPreviousMpSubscriptionIfNeeded(org.mp_subscription_id),
      cancelPreviousStripeSubscriptionIfNeeded(stripe, org.stripe_subscription_id),
    ]);

    const expandedPi =
      session.payment_intent && typeof session.payment_intent !== "string"
        ? session.payment_intent
        : null;
    const latestCharge =
      expandedPi?.latest_charge && typeof expandedPi.latest_charge !== "string"
        ? expandedPi.latest_charge
        : null;
    const receiptUrl = latestCharge?.receipt_url || null;
    const amount = Number(
      (((session.amount_total ?? 0) / 100) || PLAN_PRICES[plan][cycle]).toFixed(2),
    );
    const now = new Date();

    await prisma.$transaction([
      prisma.organization.update({
        where: { id: org.id },
        data: {
          plan,
          billing_cycle: cycle,
          subscription_status: "ACTIVE",
          current_period_end: nextPeriodEnd,
          mp_subscription_id: null,
          stripe_subscription_id: null,
          ...(customerId ? { stripe_customer_id: customerId } : {}),
        },
      }),
      prisma.subscriptionInvoice.upsert({
        where: { stripe_invoice_id: session.id },
        create: {
          organization_id: org.id,
          stripe_invoice_id: session.id,
          plan,
          billing_cycle: cycle,
          amount,
          status: "PAID",
          paid_at: now,
          period_start: now,
          period_end: nextPeriodEnd,
          receipt_url: receiptUrl,
        },
        update: {
          status: "PAID",
          paid_at: now,
          period_end: nextPeriodEnd,
          ...(receiptUrl ? { receipt_url: receiptUrl } : {}),
        },
      }),
    ]);

    await enforceOrganizationProfessionalLimit(org.id).catch((err) =>
      console.warn("[STRIPE_PIX_LIMIT_ENFORCE]", err),
    );

    return {
      synced: true,
      status: "ACTIVE",
      plan,
      cycle,
      message: "Pagamento Pix confirmado e acesso liberado!",
    };
  }

  return {
    synced: false,
    status: session.payment_status,
  };
}
