// app/actions/messages.ts
"use server";

import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { MessagesService } from "@/lib/server/services/settings/messages.service";
import { getOrganizationEntitlements } from "@/lib/server/services/subscription/entitlements";
import { sanitizeWhatsAppNumber } from "@/lib/whatsapp-utils";
import { isMetaWhatsAppPlatformConfigured } from "@/lib/server/integrations/whatsapp/meta-cloud-provider";
import { dispatchWhatsAppAutomationEvent } from "@/lib/server/integrations/whatsapp/provider";
import {
  mergeWhatsAppAutomationConfig,
  type WhatsAppAutomationConfig,
} from "@/lib/server/integrations/whatsapp/types";
import { revalidatePath } from "next/cache";

export async function updateMessagesAction(data: {
  msgUpdate?: string;
  msgWelcome?: string;
  msgRenewal?: string;
  msgReminder?: string;
  msgManualConfirmation?: string;
  msgBirthday?: string;
}) {
  try {
    // 🛡️ Validação unificada de sessão e extração do tenant garantida
    const admin = await requireAuth();

    // Delega a regra de negócio e o upsert em massa para o Service
    await MessagesService.updateTemplates(admin.organizationId, data);

    // Revalida o cache do Next.js para as páginas de configurações e aniversários
    revalidatePath("/admin/settings");
    revalidatePath("/admin/settings/messages");
    revalidatePath("/admin/birthdays");

    return { success: true, message: "Mensagens atualizadas com sucesso!" };
  } catch (error: any) {
    if (error.name === "AuthError" || error.message === "Não autorizado") {
      return {
        success: false,
        error: "Sessão expirada. Faça login novamente.",
      };
    }

    console.error("[ACTION updateMessages]", error);
    return {
      success: false,
      error: "Erro interno ao atualizar templates de mensagens.",
    };
  }
}

export interface WhatsAppAutomationStats {
  sentThisMonth: number;
  confirmedThisMonth: number;
  failedThisMonth: number;
}

export async function getWhatsAppAutomationConfigAction(): Promise<{
  success: boolean;
  config?: WhatsAppAutomationConfig;
  platformConfigured?: boolean;
  stats?: WhatsAppAutomationStats;
  error?: string;
}> {
  try {
    const admin = await requireAuth();

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const [settings, sentThisMonth, confirmedThisMonth, failedThisMonth] =
      await Promise.all([
        prisma.settings.findUnique({
          where: { organization_id: admin.organizationId },
          select: { whatsapp_automation_config: true },
        }),
        prisma.whatsAppMessageLog.count({
          where: {
            organization_id: admin.organizationId,
            direction: "OUTBOUND",
            status: { in: ["SENT", "DELIVERED", "READ"] },
            created_at: { gte: monthStart },
          },
        }),
        prisma.whatsAppMessageLog.count({
          where: {
            organization_id: admin.organizationId,
            event: "auto_reply_confirmed",
            created_at: { gte: monthStart },
          },
        }),
        prisma.whatsAppMessageLog.count({
          where: {
            organization_id: admin.organizationId,
            direction: "OUTBOUND",
            status: "FAILED",
            created_at: { gte: monthStart },
          },
        }),
      ]);

    const config = mergeWhatsAppAutomationConfig(
      (settings?.whatsapp_automation_config as Partial<WhatsAppAutomationConfig> | null) || null
    );

    return {
      success: true,
      config,
      platformConfigured: isMetaWhatsAppPlatformConfigured(),
      stats: {
        sentThisMonth,
        confirmedThisMonth,
        failedThisMonth,
      },
    };
  } catch (error: any) {
    if (error.name === "AuthError" || error.message === "Não autorizado") {
      return {
        success: false,
        error: "Sessão expirada. Faça login novamente.",
      };
    }

    console.error("[ACTION getWhatsAppAutomationConfig]", error);
    return {
      success: false,
      error: "Erro ao carregar configurações de automação do WhatsApp.",
    };
  }
}

export async function updateWhatsAppAutomationConfigAction(
  input: WhatsAppAutomationConfig
): Promise<{
  success: boolean;
  config?: WhatsAppAutomationConfig;
  message?: string;
  error?: string;
}> {
  try {
    const admin = await requireAuth();
    const normalized = mergeWhatsAppAutomationConfig(input);

    const existing = await prisma.settings.findUnique({
      where: { organization_id: admin.organizationId },
      select: { id: true },
    });

    if (existing) {
      await prisma.settings.update({
        where: { organization_id: admin.organizationId },
        data: {
          whatsapp_automation_config: normalized as any,
        },
      });
    } else {
      const org = await prisma.organization.findUnique({
        where: { id: admin.organizationId },
        select: { name: true },
      });
      await prisma.settings.create({
        data: {
          organization_id: admin.organizationId,
          company_name: org?.name || "Meu Estabelecimento",
          phone_whatsapp: "",
          whatsapp_automation_config: normalized as any,
        },
      });
    }

    revalidatePath("/admin/settings");
    revalidatePath("/admin/whatsapp-auto");
    return {
      success: true,
      config: normalized,
      message: "Configurações de automação do WhatsApp salvas!",
    };
  } catch (error: any) {
    if (error.name === "AuthError" || error.message === "Não autorizado") {
      return {
        success: false,
        error: "Sessão expirada. Faça login novamente.",
      };
    }

    console.error("[ACTION updateWhatsAppAutomationConfig]", error);
    return {
      success: false,
      error: "Erro ao salvar configurações de automação do WhatsApp.",
    };
  }
}

export async function toggleWhatsAppConnectionAction(enabled: boolean): Promise<{
  success: boolean;
  config?: WhatsAppAutomationConfig;
  message?: string;
  error?: string;
}> {
  try {
    const admin = await requireAuth();
    const entitlements = await getOrganizationEntitlements(admin.organizationId);
    if (!entitlements.hasSelfService) {
      return {
        success: false,
        error: "Recurso disponível exclusivamente no Plano Avançado.",
      };
    }

    if (enabled && !isMetaWhatsAppPlatformConfigured()) {
      return {
        success: false,
        error:
          "As credenciais oficiais da Meta WhatsApp Cloud API ainda não foram configuradas no servidor.",
      };
    }

    const existing = await prisma.settings.findUnique({
      where: { organization_id: admin.organizationId },
      select: { id: true, whatsapp_automation_config: true },
    });

    const current = mergeWhatsAppAutomationConfig(
      (existing?.whatsapp_automation_config as Partial<WhatsAppAutomationConfig> | null) ||
        null
    );

    const nextConfig: WhatsAppAutomationConfig = {
      ...current,
      connection: {
        ...current.connection,
        status: enabled ? "CONNECTED" : "DISCONNECTED",
        providerHint: "meta_cloud",
      },
    };

    if (existing) {
      await prisma.settings.update({
        where: { organization_id: admin.organizationId },
        data: { whatsapp_automation_config: nextConfig as any },
      });
    } else {
      const org = await prisma.organization.findUnique({
        where: { id: admin.organizationId },
        select: { name: true },
      });
      await prisma.settings.create({
        data: {
          organization_id: admin.organizationId,
          company_name: org?.name || "Meu Estabelecimento",
          phone_whatsapp: "",
          whatsapp_automation_config: nextConfig as any,
        },
      });
    }

    revalidatePath("/admin/settings");
    revalidatePath("/admin/whatsapp-auto");

    return {
      success: true,
      config: nextConfig,
      message: enabled
        ? "Canal oficial do WhatsApp ativado para disparos automáticos!"
        : "Disparos automáticos pausados.",
    };
  } catch (error: any) {
    if (error.name === "AuthError" || error.message === "Não autorizado") {
      return {
        success: false,
        error: "Sessão expirada. Faça login novamente.",
      };
    }
    console.error("[ACTION toggleWhatsAppConnection]", error);
    return {
      success: false,
      error: "Não foi possível atualizar o status de conexão do WhatsApp.",
    };
  }
}

export async function sendTestWhatsAppMessageAction(params: {
  phone: string;
  mode: "hello_world" | "reminder_template";
}): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const admin = await requireAuth();
    const entitlements = await getOrganizationEntitlements(admin.organizationId);
    if (!entitlements.hasSelfService) {
      return {
        success: false,
        error: "Recurso disponível exclusivamente no Plano Avançado.",
      };
    }

    if (!isMetaWhatsAppPlatformConfigured()) {
      return {
        success: false,
        error:
          "Configure WHATSAPP_ACCESS_TOKEN e WHATSAPP_PHONE_NUMBER_ID no ambiente antes de testar.",
      };
    }

    const cleanPhone = sanitizeWhatsAppNumber(params.phone);
    if (!cleanPhone) {
      return {
        success: false,
        error: "Informe um número de WhatsApp válido com DDD.",
      };
    }

    const settings = await prisma.settings.findUnique({
      where: { organization_id: admin.organizationId },
      select: { company_name: true, trade_name: true },
    });
    const companyName =
      settings?.trade_name?.trim() ||
      settings?.company_name?.trim() ||
      "Clínica Totten";

    const isHelloWorld = params.mode === "hello_world";
    const result = await dispatchWhatsAppAutomationEvent({
      organizationId: admin.organizationId,
      event: isHelloWorld ? "test_hello_world" : "client_reminder",
      recipientPhone: cleanPhone,
      message: isHelloWorld
        ? "Teste oficial WhatsApp Cloud API (hello_world)"
        : `Lembrete de teste - ${companyName}`,
      deliveryMode: isHelloWorld ? "hello_world" : "template",
      bypassConnectionCheck: true,
      templateVariables: isHelloWorld
        ? undefined
        : {
            nome_cliente: "Paciente Teste",
            nome_servicos: "Atendimento de Exemplo",
            data_agendamento: "10/12/2026",
            hora_agendamento: "14:00",
            nome_empresa: companyName,
          },
    });

    revalidatePath("/admin/whatsapp-auto");

    if (!result.queued) {
      console.error("[ACTION sendTestWhatsAppMessage] Falha Meta:", result.error);
      return {
        success: false,
        error: isHelloWorld
          ? "Não foi possível enviar o teste pela Meta Cloud API. Confira o token, Phone Number ID e se o número destinatário está liberado na lista de testes."
          : "Não foi possível enviar o modelo oficial de lembrete. Verifique se o template totten_lembrete_agendamento já foi aprovado no Meta Business Suite.",
      };
    }

    return {
      success: true,
      message: "Mensagem de teste enviada! Verifique seu WhatsApp.",
    };
  } catch (error: any) {
    if (error.name === "AuthError" || error.message === "Não autorizado") {
      return {
        success: false,
        error: "Sessão expirada. Faça login novamente.",
      };
    }
    console.error("[ACTION sendTestWhatsAppMessage]", error);
    return {
      success: false,
      error: "Erro interno ao enviar mensagem de teste.",
    };
  }
}
