import { Resend } from "resend";
import crypto from "crypto";

function getResendClient(): Resend {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("RESEND_API_KEY não configurada");
  }
  return new Resend(apiKey);
}

export async function sendVerificationEmail(email: string, token: string) {
  const verificationUrl = `${process.env.NEXTAUTH_URL}/verify-email?token=${token}`;

  try {
    const resend = getResendClient();
    await resend.emails.send({
      from: "Totten <noreply@totten.com.br>",
      to: email,
      subject: "Confirme seu e-mail - Totten",
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #18181b;">Bem-vindo ao Totten! 🎉</h1>
          <p>Olá! Para ativar sua conta, clique no botão abaixo:</p>
          
          <a href="${verificationUrl}" 
             style="display: inline-block; padding: 12px 24px; background: #18181b; color: white; text-decoration: none; border-radius: 8px; margin: 20px 0;">
            Confirmar E-mail
          </a>
          
          <p style="color: #71717a; font-size: 14px;">
            Ou copie e cole este link no navegador:<br>
            <a href="${verificationUrl}">${verificationUrl}</a>
          </p>
          
          <hr style="border: 1px solid #e4e4e7; margin: 30px 0;">
          <p style="color: #a1a1aa; font-size: 12px;">
            Se você não criou uma conta no Totten, ignore este e-mail.
          </p>
        </div>
      `,
    });

    return { success: true };
  } catch (error) {
    console.error("Erro ao enviar e-mail:", error);
    return { success: false, error };
  }
}

export async function sendPasswordResetEmail(
  email: string,
  tempPassword: string,
) {
  try {
    const resend = getResendClient();
    await resend.emails.send({
      from: "Totten <noreply@totten.com.br>",
      to: email,
      subject: "🔑 Nova senha temporária - Totten",
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #18181b;">Recuperação de Senha</h1>
          <p>Você solicitou uma nova senha. Use a senha temporária abaixo para fazer login:</p>
          
          <div style="background: #f4f4f5; padding: 16px; border-radius: 8px; font-size: 18px; font-weight: bold; text-align: center; margin: 20px 0;">
            ${tempPassword}
          </div>
          
          <p style="color: #ef4444; font-weight: 500;">
            ⚠️ Recomendamos que você altere esta senha nas configurações assim que fizer login.
          </p>
          
          <a href="${process.env.NEXTAUTH_URL}/login" 
             style="display: inline-block; padding: 12px 24px; background: #18181b; color: white; text-decoration: none; border-radius: 8px; margin: 20px 0;">
            Fazer Login
          </a>
          
          <hr style="border: 1px solid #e4e4e7; margin: 30px 0;">
          <p style="color: #a1a1aa; font-size: 12px;">
            Se você não solicitou uma nova senha, ignore este e-mail.
          </p>
        </div>
      `,
    });

    return { success: true };
  } catch (error) {
    console.error("Erro ao enviar e-mail:", error);
    return { success: false, error };
  }
}

export function generateRandomPassword() {
  return crypto.randomBytes(8).toString("base64").slice(0, 10);
}
export async function sendClosingReportEmail(
  email: string,
  monthStr: string,
  yearStr: string,
  data: {
    receitas: number;
    despesas: number;
    saldo: number;
    agendamentos: number;
  },
) {
  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(value);

  const colorSaldo = data.saldo >= 0 ? "#10b981" : "#ef4444"; // Verde se positivo, Vermelho se negativo

  try {
    const resend = getResendClient();
    await resend.emails.send({
      from: "Totten <noreply@totten.com.br>", // Dica: use o e-mail verificado no Resend
      to: email,
      subject: `Fechamento Mensal - ${monthStr}/${yearStr}`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e4e4e7; border-radius: 12px;">
          <h1 style="color: #18181b; text-align: center;">Fechamento Mensal</h1>
          <p style="text-align: center; color: #71717a; font-size: 16px;">Resumo financeiro de ${monthStr} de ${yearStr}</p>
          
          <div style="background: #f4f4f5; padding: 24px; border-radius: 12px; margin: 24px 0;">
            <table style="width: 100%; font-size: 16px; border-collapse: collapse;">
              <tr>
                <td style="padding: 12px 0; color: #71717a; border-bottom: 1px solid #e4e4e7;">Total de Receitas:</td>
                <td style="padding: 12px 0; text-align: right; color: #10b981; font-weight: bold; border-bottom: 1px solid #e4e4e7;">
                  ${formatCurrency(data.receitas)}
                </td>
              </tr>
              <tr>
                <td style="padding: 12px 0; color: #71717a; border-bottom: 1px solid #e4e4e7;">Total de Despesas:</td>
                <td style="padding: 12px 0; text-align: right; color: #ef4444; font-weight: bold; border-bottom: 1px solid #e4e4e7;">
                  - ${formatCurrency(data.despesas)}
                </td>
              </tr>
              <tr>
                <td style="padding: 12px 0; color: #71717a;">Atendimentos (Agenda):</td>
                <td style="padding: 12px 0; text-align: right; font-weight: bold;">
                  ${data.agendamentos}
                </td>
              </tr>
            </table>
            
            <div style="background: white; border-radius: 8px; padding: 16px; margin-top: 24px; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
              <p style="color: #71717a; font-size: 14px; margin: 0 0 4px 0;">Saldo do Mês</p>
              <h2 style="color: ${colorSaldo}; margin: 0; font-size: 28px;">${formatCurrency(data.saldo)}</h2>
            </div>
          </div>
          
          <p style="color: #a1a1aa; font-size: 12px; text-align: center; margin-top: 30px;">
            Este é um e-mail automático gerado pelo seu sistema Totten.<br>
            Você pode acessar o painel completo para ver os detalhes de cada transação.
          </p>
        </div>
      `,
    });

    return { success: true };
  } catch (error) {
    console.error("Erro ao enviar relatório por e-mail:", error);
    return { success: false, error };
  }
}

export const PLATFORM_SUPPORT_EMAIL =
  process.env.SUPPORT_EMAIL || "tottenappbr@gmail.com";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function interpolateEmailVariables(
  text: string,
  vars: { recipientName?: string; clinicName?: string },
): string {
  const nome = (vars.recipientName || "").trim() || "parceiro(a)";
  const empresa = (vars.clinicName || "").trim() || "sua clínica";
  return text
    .replace(/\{\{\s*nome\s*\}\}/gi, nome)
    .replace(/\{\{\s*empresa\s*\}\}/gi, empresa);
}

function resolveSafeCtaUrl(rawUrl?: string): string | null {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/")) {
    const base = (process.env.NEXTAUTH_URL || "https://www.totten.com.br").replace(
      /\/+$/,
      "",
    );
    return `${base}${trimmed}`;
  }
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function formatBodyToHtmlParagraphs(body: string): string {
  const escaped = escapeHtml(body);
  const paragraphs = escaped
    .split(/\r?\n\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) return "";

  return paragraphs
    .map(
      (p) =>
        `<p style="margin: 0 0 14px 0; color: #3f3f46; font-size: 15px; line-height: 1.6;">${p.replace(
          /\r?\n/g,
          "<br />",
        )}</p>`,
    )
    .join("");
}

export interface SendPlatformEmailParams {
  to: string;
  subject: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
  recipientName?: string;
  clinicName?: string;
  replyTo?: string;
}

export async function sendPlatformEmail(
  params: SendPlatformEmailParams,
): Promise<{ success: boolean; error?: string }> {
  const resolvedSubject = interpolateEmailVariables(params.subject.trim(), {
    recipientName: params.recipientName,
    clinicName: params.clinicName,
  });
  const resolvedBody = interpolateEmailVariables(params.body.trim(), {
    recipientName: params.recipientName,
    clinicName: params.clinicName,
  });

  if (!params.to || !resolvedSubject || !resolvedBody) {
    return { success: false, error: "Dados insuficientes para enviar e-mail." };
  }

  const safeCtaUrl = resolveSafeCtaUrl(params.ctaUrl);
  const safeCtaLabel = (params.ctaLabel || "").trim();
  const paragraphsHtml = formatBodyToHtmlParagraphs(resolvedBody);

  const ctaHtml =
    safeCtaUrl && safeCtaLabel
      ? `<div style="margin: 26px 0 8px 0;">
          <a href="${escapeHtml(safeCtaUrl)}"
             style="display: inline-block; padding: 12px 24px; background: #18181b; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; border-radius: 10px;">
            ${escapeHtml(safeCtaLabel)}
          </a>
        </div>`
      : "";

  const html = `
    <div style="background-color: #fafafa; padding: 32px 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
      <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border: 1px solid #e4e4e7; border-radius: 16px; overflow: hidden;">
        <div style="padding: 20px 28px; border-bottom: 1px solid #f4f4f5; background: #ffffff;">
          <span style="font-size: 18px; font-weight: 700; letter-spacing: -0.02em; color: #18181b;">Totten</span>
        </div>
        <div style="padding: 28px;">
          ${paragraphsHtml}
          ${ctaHtml}
        </div>
        <div style="padding: 18px 28px; background: #fafafa; border-top: 1px solid #f4f4f5;">
          <p style="margin: 0; color: #71717a; font-size: 12px; line-height: 1.5;">
            Enviado pela equipe Totten · totten.com.br
          </p>
        </div>
      </div>
    </div>
  `;

  try {
    const resend = getResendClient();
    const result = await resend.emails.send({
      from: "Totten <noreply@totten.com.br>",
      to: params.to,
      replyTo: params.replyTo || PLATFORM_SUPPORT_EMAIL,
      subject: resolvedSubject,
      html,
    });

    if (result?.error) {
      console.error("[SEND_PLATFORM_EMAIL_RESEND_ERROR]", result.error);
      return { success: false, error: "Falha ao enviar e-mail." };
    }

    return { success: true };
  } catch (error) {
    console.error("[SEND_PLATFORM_EMAIL_ERROR]", error);
    return { success: false, error: "Falha ao enviar e-mail." };
  }
}
