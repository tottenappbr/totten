// app/actions/messages.ts
"use server";

import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { MessagesService } from "@/lib/server/services/settings/messages.service";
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

export async function getWhatsAppAutomationConfigAction(): Promise<{
  success: boolean;
  config?: WhatsAppAutomationConfig;
  error?: string;
}> {
  try {
    const admin = await requireAuth();

    const settings = await prisma.settings.findUnique({
      where: { organization_id: admin.organizationId },
      select: { whatsapp_automation_config: true },
    });

    const config = mergeWhatsAppAutomationConfig(
      (settings?.whatsapp_automation_config as Partial<WhatsAppAutomationConfig> | null) || null
    );

    return { success: true, config };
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
