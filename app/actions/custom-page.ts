"use server";

import { requireAuth } from "@/lib/auth";
import { CustomPageService } from "@/lib/server/services/custom-page/custom-page.service";
import { organizationHasFeature } from "@/lib/server/services/subscription/entitlements";
import { revalidatePath } from "next/cache";
import { sanitizeUrl } from "@/lib/utils";
import {
  isPendingDataUrl,
  normalizeExternalUrl,
  normalizeFontFamily,
  normalizeFullUrlInput,
  stripHttpProtocol,
} from "@/lib/custom-page-utils";

const CUSTOM_PAGE_PLAN_ERROR =
  "A Página Personalizada está disponível no Plano Avançado.";

export async function getCustomPageAction() {
  try {
    const admin = await requireAuth();
    const allowed = await organizationHasFeature(
      admin.organizationId,
      "self_service",
    );
    if (!allowed) {
      return { success: false, error: CUSTOM_PAGE_PLAN_ERROR };
    }
    const data = await CustomPageService.getCustomPage(admin.organizationId);
    return { success: true, data };
  } catch (error: any) {
    if (error.name === "AuthError" || error.message === "Não autorizado") {
      return { success: false, error: "Sessão expirada. Faça login novamente." };
    }
    console.error("[ACTION getCustomPageAction]", error);
    return { success: false, error: "Erro interno ao buscar página personalizada." };
  }
}

export async function updateCustomPageAction(data: {
  is_active?: boolean;
  slug?: string;
  name?: string;
  profileImageUrl?: string;
  logoUrl?: string;
  bioText?: string;
  themeColorLight?: string;
  themeColorDark?: string;
  fontFamily?: string;
  themeConfig?: any;
  socialLinks?: any;
  professionalSiteConfig?: any;
  profileConfig?: any;
  globalContactWhatsapp?: string;
  globalLocationAddress?: string;
}) {
  try {
    // Validação de segurança no backend
    if (data.name !== undefined) {
      const trimmedName = data.name.trim();
      if (trimmedName.length < 3 || trimmedName.length > 30) {
        return { success: false, error: "O nome da empresa deve ter entre 3 e 30 caracteres." };
      }
      data.name = trimmedName; // Salva sem espaços extras
    }

    // Impede que imagens locais em base64 (prévia não enviada) sejam gravadas no banco
    const candidateImageValues: Array<string | undefined | null> = [
      data.profileImageUrl,
      data.logoUrl,
      data.themeConfig?.backgroundImage,
      data.profileConfig?.bannerImage,
      data.professionalSiteConfig?.presentation?.proHeroImage,
      data.professionalSiteConfig?.presentation?.heroImage,
      ...(Array.isArray(data.professionalSiteConfig?.presentation?.proHeroImages)
        ? data.professionalSiteConfig.presentation.proHeroImages
        : []),
      data.professionalSiteConfig?.history?.historyImage,
    ];

    if (candidateImageValues.some((val) => isPendingDataUrl(val))) {
      return {
        success: false,
        error: "Existem imagens aguardando envio para a nuvem. Clique em Salvar novamente.",
      };
    }

    if (data.fontFamily !== undefined) {
      data.fontFamily = normalizeFontFamily(data.fontFamily);
    }
    if (data.themeConfig && data.themeConfig.fontFamily !== undefined) {
      data.themeConfig.fontFamily = normalizeFontFamily(data.themeConfig.fontFamily);
    }

    // Sanitização de links contra XSS e duplicidade de protocolo
    if (data.socialLinks && Array.isArray(data.socialLinks.links)) {
      data.socialLinks.links = data.socialLinks.links.map((link: any) => {
        const isSystem =
          link?.type === "system-site" ||
          link?.type === "system-booking" ||
          link?.id === "system-site" ||
          link?.id === "system-booking";
        if (isSystem) {
          return { ...link, url: "" };
        }
        const normalized = normalizeExternalUrl(String(link?.url || ""));
        return {
          ...link,
          url: normalized ? sanitizeUrl(normalized) || "" : "",
        };
      });
    }
    if (data.socialLinks?.values?.website) {
      data.socialLinks.values.website = stripHttpProtocol(
        String(data.socialLinks.values.website)
      );
    }
    if (data.profileConfig?.contact?.mapUrl) {
      data.profileConfig.contact.mapUrl =
        sanitizeUrl(normalizeFullUrlInput(data.profileConfig.contact.mapUrl)) || "";
    }
    if (data.professionalSiteConfig?.contact?.mapUrl) {
      data.professionalSiteConfig.contact.mapUrl =
        sanitizeUrl(normalizeFullUrlInput(data.professionalSiteConfig.contact.mapUrl)) || "";
    }
    const admin = await requireAuth();
    const allowed = await organizationHasFeature(
      admin.organizationId,
      "self_service",
    );
    if (!allowed) {
      return { success: false, error: CUSTOM_PAGE_PLAN_ERROR };
    }
    const { slug, previousSlug } = await CustomPageService.updateCustomPage(
      admin.organizationId,
      data,
    );

    // Revalida o painel e as rotas públicas atuais/anteriores
    revalidatePath("/admin/custom-page");
    if (slug) {
      revalidatePath(`/${slug}`);
      revalidatePath(`/${slug}/site`);
      revalidatePath(`/${slug}/agendar`);
    }
    if (previousSlug && previousSlug !== slug) {
      revalidatePath(`/${previousSlug}`);
      revalidatePath(`/${previousSlug}/site`);
      revalidatePath(`/${previousSlug}/agendar`);
    }

    return { success: true, slug };
  } catch (error: any) {
    if (error.name === "AuthError" || error.message === "Não autorizado") {
      return { success: false, error: "Sessão expirada. Faça login novamente." };
    }
    if (
      typeof error?.message === "string" &&
      (error.message.includes("endereço") || error.message.includes("slug"))
    ) {
      return { success: false, error: error.message };
    }
    console.error("[ACTION updateCustomPageAction]", error);
    return { success: false, error: "Erro interno ao atualizar página personalizada." };
  }
}
