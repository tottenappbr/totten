export const dynamic = "force-dynamic";

import { AppointmentStatus } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sanitizeWhatsAppNumber } from "@/lib/whatsapp-utils";
import { formatAppointmentBrazilDateTime } from "@/lib/server/integrations/whatsapp/automation-service";
import {
  buildBrazilPhoneVariants,
  getMetaWhatsAppConfig,
  sendMetaTextMessage,
} from "@/lib/server/integrations/whatsapp/meta-cloud-provider";

function normalizeIntentText(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

async function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string
): Promise<boolean> {
  if (!appSecret) return true;
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }

  const providedHex = signatureHeader.slice("sha256=".length).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHex)) {
    return false;
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(rawBody)
  );
  const expectedBytes = new Uint8Array(signatureBuffer);
  const providedBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    providedBytes[i] = parseInt(providedHex.slice(i * 2, i * 2 + 2), 16);
  }

  let diff = 0;
  for (let i = 0; i < 32; i++) {
    diff |= expectedBytes[i] ^ providedBytes[i];
  }
  return diff === 0;
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const { verifyToken } = getMetaWhatsAppConfig();
  if (!verifyToken) {
    return NextResponse.json(
      { error: "WHATSAPP_WEBHOOK_VERIFY_TOKEN não configurado" },
      { status: 500 }
    );
  }

  if (mode === "subscribe" && token === verifyToken && challenge) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return NextResponse.json({ error: "Falha na verificação do webhook" }, { status: 403 });
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const { appSecret } = getMetaWhatsAppConfig();

  if (appSecret) {
    const signature = request.headers.get("x-hub-signature-256");
    const isValid = await verifyMetaSignature(rawBody, signature, appSecret);
    if (!isValid) {
      return NextResponse.json({ error: "Assinatura inválida" }, { status: 401 });
    }
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const entries = Array.isArray(payload?.entry) ? payload.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value;
      if (!value) continue;

      // 1. Atualizações de status (sent, delivered, read, failed)
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      for (const st of statuses) {
        if (!st?.id || !st?.status) continue;
        const mappedStatus =
          st.status === "delivered"
            ? "DELIVERED"
            : st.status === "read"
              ? "READ"
              : st.status === "failed"
                ? "FAILED"
                : st.status === "sent"
                  ? "SENT"
                  : null;

        if (!mappedStatus) continue;

        const errorMsg = Array.isArray(st.errors) && st.errors[0]?.message
          ? String(st.errors[0].message)
          : undefined;

        await prisma.whatsAppMessageLog
          .updateMany({
            where: { external_message_id: String(st.id) },
            data: {
              status: mappedStatus,
              ...(errorMsg ? { error_message: errorMsg } : {}),
            },
          })
          .catch(() => {});
      }

      // 2. Mensagens recebidas e cliques em botões de resposta rápida
      const messages = Array.isArray(value.messages) ? value.messages : [];
      for (const msg of messages) {
        try {
          await handleIncomingMetaMessage(msg);
        } catch (err) {
          console.error("[WhatsApp Webhook Message Error]", err);
        }
      }
    }
  }

  return NextResponse.json({ received: true }, { status: 200 });
}

async function handleIncomingMetaMessage(msg: any) {
  const inboundId = msg?.id ? String(msg.id) : null;
  if (inboundId) {
    const existing = await prisma.whatsAppMessageLog.findUnique({
      where: { external_message_id: inboundId },
      select: { id: true },
    });
    if (existing) return;
  }

  const fromPhone = sanitizeWhatsAppNumber(msg?.from);
  if (!fromPhone) return;

  const phoneVariants = buildBrazilPhoneVariants(fromPhone);
  const contextId = msg?.context?.id ? String(msg.context.id) : null;

  const buttonText =
    msg?.button?.text || msg?.interactive?.button_reply?.title || "";
  const buttonPayload =
    msg?.button?.payload || msg?.interactive?.button_reply?.id || "";
  const textBody = msg?.text?.body || "";
  const combinedRaw = [buttonText, buttonPayload, textBody]
    .filter(Boolean)
    .join(" | ");
  const normalizedIntent = normalizeIntentText(`${buttonText} ${buttonPayload} ${textBody}`);

  // Localiza a mensagem enviada anteriormente que originou esta resposta
  let outboundContext = contextId
    ? await prisma.whatsAppMessageLog.findUnique({
        where: { external_message_id: contextId },
        select: {
          organization_id: true,
          appointment_id: true,
          client_id: true,
          event: true,
          recipient_phone: true,
        },
      })
    : null;

  if (!outboundContext) {
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    outboundContext = await prisma.whatsAppMessageLog.findFirst({
      where: {
        direction: "OUTBOUND",
        recipient_phone: { in: phoneVariants },
        created_at: { gte: fourteenDaysAgo },
      },
      orderBy: { created_at: "desc" },
      select: {
        organization_id: true,
        appointment_id: true,
        client_id: true,
        event: true,
        recipient_phone: true,
      },
    });
  }

  if (!outboundContext) {
    // Sem contexto de clínica vinculado nos últimos 14 dias: envia resposta neutra única
    await sendMetaTextMessage({
      to: fromPhone,
      text: "Olá! Este é um número oficial de lembretes automáticos do Totten e não recebe atendimento humano. Para dúvidas ou alterações, entre em contato diretamente com o estabelecimento onde você agendou.",
    });
    return;
  }

  const replyTargetPhone = outboundContext.recipient_phone || fromPhone;

  await prisma.whatsAppMessageLog
    .create({
      data: {
        organization_id: outboundContext.organization_id,
        appointment_id: outboundContext.appointment_id,
        client_id: outboundContext.client_id,
        event: buttonText || buttonPayload ? "inbound_button" : "inbound_text",
        direction: "INBOUND",
        recipient_phone: replyTargetPhone,
        body: combinedRaw || `[${msg?.type || "mensagem"}]`,
        external_message_id: inboundId,
        status: "RECEIVED",
      },
    })
    .catch(() => {});

  const [org, settings] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: outboundContext.organization_id },
      select: { id: true, name: true, slug: true },
    }),
    prisma.settings.findUnique({
      where: { organization_id: outboundContext.organization_id },
      select: { company_name: true, trade_name: true, phone_whatsapp: true },
    }),
  ]);

  const companyName =
    settings?.trade_name?.trim() ||
    settings?.company_name?.trim() ||
    org?.name ||
    "o estabelecimento";
  const clinicWhatsApp = sanitizeWhatsAppNumber(settings?.phone_whatsapp);
  const clinicWhatsAppLink = clinicWhatsApp
    ? `https://wa.me/${clinicWhatsApp}`
    : null;
  const bookingPortalLink = org?.slug
    ? `https://www.totten.com.br/${org.slug}/cliente`
    : null;

  const isConfirmButton =
    normalizedIntent.includes("confirmar") ||
    normalizedIntent.includes("confirm") ||
    normalizedIntent === "confirmo";

  const isConfirmShortReply =
    Boolean(outboundContext.appointment_id) &&
    ["sim", "ok", "1"].includes(normalizedIntent);

  if (isConfirmButton || isConfirmShortReply) {
    const now = new Date();
    const targetAppointment = outboundContext.appointment_id
      ? await prisma.appointment.findFirst({
          where: {
            id: outboundContext.appointment_id,
            organization_id: outboundContext.organization_id,
          },
          include: { service: { select: { name: true } } },
        })
      : await prisma.appointment.findFirst({
          where: {
            organization_id: outboundContext.organization_id,
            status: {
              in: [AppointmentStatus.PENDENTE, AppointmentStatus.SOLICITADO],
            },
            date_time: { gte: now },
            client: {
              phone_whatsapp: { in: phoneVariants },
            },
          },
          orderBy: { date_time: "asc" },
          include: { service: { select: { name: true } } },
        });

    if (
      targetAppointment &&
      (targetAppointment.status === AppointmentStatus.PENDENTE ||
        targetAppointment.status === AppointmentStatus.SOLICITADO ||
        targetAppointment.status === AppointmentStatus.CONFIRMADO)
    ) {
      if (targetAppointment.status !== AppointmentStatus.CONFIRMADO || !targetAppointment.whatsapp_confirmed_at) {
        const currentObs = targetAppointment.observations
          ? `${targetAppointment.observations} | `
          : "";
        const obsSuffix = targetAppointment.observations?.includes(
          "[Confirmado pelo cliente via WhatsApp]"
        )
          ? targetAppointment.observations
          : `${currentObs}[Confirmado pelo cliente via WhatsApp]`;

        await prisma.appointment.update({
          where: { id: targetAppointment.id },
          data: {
            status: AppointmentStatus.CONFIRMADO,
            whatsapp_confirmed_at: new Date(),
            observations: obsSuffix,
          },
        });
      }

      const { dateStr, timeStr } = formatAppointmentBrazilDateTime(
        new Date(targetAppointment.date_time)
      );
      const serviceLabel =
        targetAppointment.snapshot_service_name ||
        targetAppointment.service?.name ||
        "seu atendimento";

      const replyLines = [
        `Presença confirmada! Te esperamos em ${companyName} para ${serviceLabel} no dia ${dateStr} às ${timeStr}.`,
      ];
      if (clinicWhatsAppLink) {
        replyLines.push(`Se precisar falar com a recepção, acesse: ${clinicWhatsAppLink}`);
      }

      const replyText = replyLines.join("\n\n");
      const sent = await sendMetaTextMessage({
        to: replyTargetPhone,
        text: replyText,
      });

      await prisma.whatsAppMessageLog
        .create({
          data: {
            organization_id: outboundContext.organization_id,
            appointment_id: targetAppointment.id,
            client_id: outboundContext.client_id,
            event: "auto_reply_confirmed",
            direction: "OUTBOUND",
            recipient_phone: replyTargetPhone,
            body: replyText,
            external_message_id: sent.messageId || null,
            status: sent.ok ? "SENT" : "FAILED",
            error_message: sent.ok ? null : sent.error || null,
          },
        })
        .catch(() => {});

      return;
    }
  }

  // Qualquer outro botão ("Preciso remarcar") ou mensagem de texto livre -> redireciona para a clínica
  const fallbackLines = [
    `Este canal envia apenas notificações automáticas de ${companyName}.`,
  ];
  if (clinicWhatsAppLink) {
    fallbackLines.push(
      `Para remarcar ou conversar com a recepção no WhatsApp direto da clínica, clique aqui:\n${clinicWhatsAppLink}`
    );
  }
  if (bookingPortalLink) {
    fallbackLines.push(
      `Você também pode acompanhar ou alterar seus horários na Área do Cliente:\n${bookingPortalLink}`
    );
  }

  const fallbackText = fallbackLines.join("\n\n");
  const sent = await sendMetaTextMessage({
    to: replyTargetPhone,
    text: fallbackText,
    previewUrl: true,
  });

  await prisma.whatsAppMessageLog
    .create({
      data: {
        organization_id: outboundContext.organization_id,
        appointment_id: outboundContext.appointment_id,
        client_id: outboundContext.client_id,
        event: "auto_reply_redirect",
        direction: "OUTBOUND",
        recipient_phone: replyTargetPhone,
        body: fallbackText,
        external_message_id: sent.messageId || null,
        status: sent.ok ? "SENT" : "FAILED",
        error_message: sent.ok ? null : sent.error || null,
      },
    })
    .catch(() => {});
}
