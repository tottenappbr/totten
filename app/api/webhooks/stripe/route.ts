// app/api/webhooks/stripe/route.ts
import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";
import {
  getInvoiceSubscriptionId,
  getStripeClient,
  recordStripeInvoice,
  syncStripeCheckoutSession,
  syncStripeSubscriptionObject,
} from "@/lib/stripe";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error("[STRIPE_WEBHOOK] STRIPE_WEBHOOK_SECRET não configurado.");
    return NextResponse.json(
      { error: "Webhook não configurado." },
      { status: 500 },
    );
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json(
      { error: "Cabeçalho stripe-signature ausente." },
      { status: 400 },
    );
  }

  let event: Stripe.Event;
  const stripe = getStripeClient();

  try {
    const rawBody = await request.text();
    event = await stripe.webhooks.constructEventAsync(
      rawBody,
      signature,
      webhookSecret,
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Assinatura inválida";
    console.error("[STRIPE_WEBHOOK] Falha ao validar assinatura:", msg);
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.id) {
          await syncStripeCheckoutSession(session.id);
        }
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        await recordStripeInvoice(invoice, { forcedStatus: "PAID" });
        const subscriptionId = getInvoiceSubscriptionId(invoice);
        if (subscriptionId) {
          const sub = await stripe.subscriptions.retrieve(subscriptionId);
          await syncStripeSubscriptionObject(sub);
        }
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        await recordStripeInvoice(invoice, { forcedStatus: "FAILED" });
        const subscriptionId = getInvoiceSubscriptionId(invoice);
        if (subscriptionId) {
          const sub = await stripe.subscriptions.retrieve(subscriptionId);
          await syncStripeSubscriptionObject(sub);
        }
        break;
      }

      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        await syncStripeSubscriptionObject(sub);
        break;
      }

      default:
        break;
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error(`[STRIPE_WEBHOOK] Erro ao processar evento ${event.type}:`, err);
    return NextResponse.json(
      { error: "Erro interno ao processar evento Stripe." },
      { status: 500 },
    );
  }
}
