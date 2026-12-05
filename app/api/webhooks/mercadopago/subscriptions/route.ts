import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  findPlanByPreapprovalId,
  parseSubscriptionExternalReference,
} from "@/lib/mercadopago/plans-config";
import { enforceOrganizationProfessionalLimit } from "@/lib/server/services/subscription/entitlements";

export async function POST(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const body = await request.json().catch(() => ({}));

    // Notificações do Mercado Pago de Assinaturas
    // Podem vir via query params ou body:
    // type: "subscription_preapproval" ou action: "updated"
    const type = searchParams.get("type") || body.type || body.action;
    const resourceId =
      searchParams.get("id") ||
      searchParams.get("data.id") ||
      body?.data?.id ||
      body?.id;

    console.log(`[WEBHOOK_SUBSCRIPTION] Recebido evento: type=${type}, id=${resourceId}`);

    if (!resourceId) {
      return NextResponse.json({ received: true });
    }

    const token = process.env.MP_PLATFORM_ACCESS_TOKEN;
    if (!token) {
      console.error("[WEBHOOK_SUBSCRIPTION] MP_PLATFORM_ACCESS_TOKEN não configurado no .env");
      return NextResponse.json({ received: true });
    }

    // Se o evento for sobre assinatura (preapproval)
    if (
      !type ||
      type.includes("subscription") ||
      type.includes("preapproval") ||
      type === "created" ||
      type === "updated"
    ) {
      // Consulta os detalhes da assinatura diretamente na API oficial
      const res = await fetch(`https://api.mercadopago.com/preapproval/${resourceId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!res.ok) {
        // Pode ser um pagamento comum (payment)
        console.warn(`[WEBHOOK_SUBSCRIPTION] Não foi possível obter preapproval ${resourceId}`);
      } else {
        const subData = await res.json();
        const parsedRef = parseSubscriptionExternalReference(subData.external_reference);
        const organizationId = parsedRef?.organizationId;
        const mpStatus = subData.status; // 'authorized', 'paused', 'cancelled', 'pending'

        if (organizationId) {
          console.log(
            `[WEBHOOK_SUBSCRIPTION] Assinatura ${resourceId} da org ${organizationId}: status=${mpStatus}`
          );

          let systemStatus = "TRIAL";
          if (mpStatus === "authorized") {
            systemStatus = "ACTIVE";
          } else if (mpStatus === "paused") {
            systemStatus = "PAST_DUE";
          } else if (mpStatus === "cancelled") {
            systemStatus = "CANCELLED";
          }

          // Consulta organização atual para detectar troca de assinatura
          const existingOrg = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: { id: true, mp_subscription_id: true },
          });

          const matchedPlan =
            findPlanByPreapprovalId(subData.preapproval_plan_id) ||
            (parsedRef?.plan
              ? {
                  plan: parsedRef.plan,
                  cycle: parsedRef.cycle || "monthly",
                }
              : null);

          // Ao autorizar uma nova assinatura, cancela a anterior no Mercado Pago para evitar cobrança duplicada
          if (
            mpStatus === "authorized" &&
            existingOrg?.mp_subscription_id &&
            existingOrg.mp_subscription_id !== String(resourceId) &&
            existingOrg.mp_subscription_id !== "MASTER_EXEMPT_LIFETIME"
          ) {
            try {
              await fetch(
                `https://api.mercadopago.com/preapproval/${existingOrg.mp_subscription_id}`,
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
                `[WEBHOOK_SUBSCRIPTION] Falha não-bloqueante ao cancelar assinatura anterior ${existingOrg.mp_subscription_id}:`,
                cancelErr
              );
            }
          }

          // Atualiza status e vigência
          const nextPaymentDate = subData.next_payment_date
            ? new Date(subData.next_payment_date)
            : null;

          await prisma.organization.update({
            where: { id: organizationId },
            data: {
              subscription_status: systemStatus,
              mp_subscription_id: String(resourceId),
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
            await enforceOrganizationProfessionalLimit(organizationId).catch((err) =>
              console.warn("[MP_WEBHOOK_LIMIT_ENFORCE]", err),
            );
          }

          if (mpStatus === "authorized" && subData?.auto_recurring?.transaction_amount) {
            const invoiceMonthKey = new Date().toISOString().slice(0, 7);
            const syntheticPaymentId = `sub_${resourceId}_${invoiceMonthKey}`;
            const paidDate = subData.date_created ? new Date(subData.date_created) : new Date();
            await prisma.subscriptionInvoice
              .upsert({
                where: { mp_payment_id: syntheticPaymentId },
                create: {
                  organization_id: organizationId,
                  mp_payment_id: syntheticPaymentId,
                  mp_subscription_id: String(resourceId),
                  plan: matchedPlan?.plan || "BASIC",
                  billing_cycle: matchedPlan?.cycle || "monthly",
                  amount: Number(subData.auto_recurring.transaction_amount),
                  status: "PAID",
                  paid_at: paidDate,
                  period_start: paidDate,
                  period_end: nextPaymentDate,
                },
                update: {
                  status: "PAID",
                  period_end: nextPaymentDate,
                },
              })
              .catch((invErr) =>
                console.warn("[WEBHOOK_SUBSCRIPTION] Erro ao registrar fatura de preapproval:", invErr),
              );
          }

          return NextResponse.json({ success: true, organizationId, systemStatus });
        }
      }
    }

    // Se for notificação de pagamento (cobrança recorrente autorizada / falhada)
    if (
      type === "payment" ||
      type === "payment.created" ||
      type === "payment.updated" ||
      type === "subscription_authorized_payment"
    ) {
      const payRes = await fetch(`https://api.mercadopago.com/v1/payments/${resourceId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (payRes.ok) {
        const payData = await payRes.json();
        const parsedRef = parseSubscriptionExternalReference(payData.external_reference);
        const organizationId = parsedRef?.organizationId || payData.external_reference;
        const paymentStatus = payData.status;

        if (organizationId) {
          const orgExists = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: { id: true, plan: true, billing_cycle: true, mp_subscription_id: true, current_period_end: true },
          });

          if (orgExists) {
            let invoiceStatus = "PENDING";
            if (paymentStatus === "approved") {
              invoiceStatus = "PAID";
              await prisma.organization.update({
                where: { id: organizationId },
                data: {
                  subscription_status: "ACTIVE",
                },
              });
            } else if (
              paymentStatus === "rejected" ||
              paymentStatus === "cancelled"
            ) {
              invoiceStatus = "FAILED";
              await prisma.organization.update({
                where: { id: organizationId },
                data: {
                  subscription_status: "PAST_DUE",
                },
              });
            } else if (paymentStatus === "refunded") {
              invoiceStatus = "REFUNDED";
            }

            if (payData.transaction_amount) {
              const paidAt = payData.date_approved ? new Date(payData.date_approved) : null;
              await prisma.subscriptionInvoice
                .upsert({
                  where: { mp_payment_id: String(payData.id || resourceId) },
                  create: {
                    organization_id: organizationId,
                    mp_payment_id: String(payData.id || resourceId),
                    mp_subscription_id: orgExists.mp_subscription_id,
                    plan: parsedRef?.plan || orgExists.plan || "BASIC",
                    billing_cycle: parsedRef?.cycle || orgExists.billing_cycle || "monthly",
                    amount: Number(payData.transaction_amount),
                    status: invoiceStatus,
                    paid_at: paidAt,
                    period_start: paidAt || new Date(),
                    period_end: orgExists.current_period_end,
                    receipt_url: payData.point_of_interaction?.transaction_data?.ticket_url || null,
                  },
                  update: {
                    status: invoiceStatus,
                    paid_at: paidAt,
                  },
                })
                .catch((invErr) =>
                  console.warn("[WEBHOOK_SUBSCRIPTION] Erro ao registrar fatura de pagamento:", invErr),
                );
            }
          }
        }
      }
    }

    return NextResponse.json({ received: true });
  } catch (error: any) {
    console.error("[WEBHOOK_SUBSCRIPTION_ERROR]", error);
    return NextResponse.json({ received: true, error: error?.message });
  }
}

