import { getTenantPrisma, prisma as basePrisma } from "@/lib/prisma";
import {
  DEFAULT_FONT_FAMILY,
  normalizeFontFamily,
  type CustomPagePrerequisites,
} from "@/lib/custom-page-utils";

const RESERVED_SLUGS = new Set([
  "admin",
  "api",
  "login",
  "register",
  "forgot-password",
  "check-email",
  "verify-email",
  "totem",
  "cliente",
  "landingpage",
]);

function normalizeSlugInput(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z]/g, "")
    .toLowerCase();
}

export class CustomPageService {
  private static async getPrerequisites(organizationId: string): Promise<CustomPagePrerequisites> {
    const tenantPrisma = getTenantPrisma(organizationId);
    const [
      activeServicesCount,
      onlineServicesCount,
      onlinePackagesCount,
      activeProfessionalsCount,
      openWorkingHoursCount,
      settings,
    ] = await Promise.all([
      tenantPrisma.service.count({ where: { active: true } }),
      tenantPrisma.service.count({ where: { active: true, available_online: true } }),
      tenantPrisma.packageTemplate.count({ where: { active: true, available_online: true } }),
      basePrisma.admin.count({
        where: { active: true, organizations: { some: { id: organizationId } } },
      }),
      tenantPrisma.workingHour.count({ where: { is_open: true } }),
      tenantPrisma.settings.findUnique({
        where: { organization_id: organizationId },
        select: {
          show_packages: true,
          require_prepayment: true,
          pix_payment_type: true,
          pix_key: true,
          mp_access_token: true,
        },
      }),
    ]);

    return {
      activeServicesCount,
      onlineServicesCount,
      onlinePackagesCount,
      activeProfessionalsCount,
      hasOpenSchedule: openWorkingHoursCount > 0,
      bookingSettings: {
        showPackages: settings?.show_packages ?? true,
        requirePrepayment: settings?.require_prepayment ?? true,
        pixPaymentType: settings?.pix_payment_type || "MANUAL",
        hasPixKey: Boolean(settings?.pix_key?.trim()),
        hasMercadoPago: Boolean(settings?.mp_access_token),
      },
    };
  }

  /**
   * Busca as configurações da Página Personalizada (Link na Bio + Site Profissional).
   */
  static async getCustomPage(organizationId: string) {
    const prisma = getTenantPrisma(organizationId);

    const [linkBio, prerequisites] = await Promise.all([
      prisma.linkBio.findUnique({
        where: { organization_id: organizationId },
        include: {
          organization: {
            select: {
              slug: true,
              name: true,
              settings: {
                select: {
                  phone_whatsapp: true,
                  phone_landline: true,
                  address: true,
                },
              },
            },
          },
        },
      }),
      this.getPrerequisites(organizationId),
    ]);

    if (linkBio) {
      if (!linkBio.is_active) {
        await prisma.linkBio.update({
          where: { id: linkBio.id },
          data: { is_active: true },
        });
      }

      const rawThemeConfig = (linkBio.theme_config as any) || {};
      const normalizedFont = normalizeFontFamily(
        rawThemeConfig.fontFamily || linkBio.font_family
      );

      return {
        id: linkBio.id,
        is_active: true,
        profile_image_url: linkBio.profile_image_url,
        logo_url: linkBio.logo_url,
        bio_text: linkBio.bio_text,
        theme_color_light: linkBio.theme_color_light,
        theme_color_dark: linkBio.theme_color_dark,
        font_family: normalizedFont,
        theme_config: {
          ...rawThemeConfig,
          fontFamily: normalizedFont,
        },
        social_links: (linkBio.social_links as any) || {},
        professional_site_config: (linkBio.professional_site_config as any) || {},
        profile_config: (linkBio.profile_config as any) || {},
        organization_slug: linkBio.organization.slug,
        organization_name: linkBio.organization.name,
        global_contact: {
          whatsapp: linkBio.organization.settings?.phone_whatsapp,
          landline: linkBio.organization.settings?.phone_landline,
        },
        global_location: linkBio.organization.settings?.address,
        prerequisites,
      };
    }

    // Se não existe, cria um padrão já ativo para planos com acesso
    const newLinkBio = await prisma.linkBio.create({
      data: {
        organization_id: organizationId,
        is_active: true,
        theme_color_light: "#ffffff",
        theme_color_dark: "#000000",
        font_family: DEFAULT_FONT_FAMILY,
        social_links: {
          instagram: "",
          facebook: "",
          youtube: "",
          website: "",
        },
        profile_config: {
          displayName: "",
          occupation: "",
          location: "",
        },
      },
      include: {
        organization: {
          select: {
            slug: true,
            name: true,
            settings: {
              select: {
                phone_whatsapp: true,
                phone_landline: true,
                address: true,
              },
            },
          },
        },
      },
    });

    return {
      id: newLinkBio.id,
      is_active: newLinkBio.is_active,
      profile_image_url: newLinkBio.profile_image_url,
      logo_url: newLinkBio.logo_url,
      bio_text: newLinkBio.bio_text,
      theme_color_light: newLinkBio.theme_color_light,
      theme_color_dark: newLinkBio.theme_color_dark,
      font_family: normalizeFontFamily(newLinkBio.font_family),
      theme_config: {
        ...((newLinkBio.theme_config as any) || {}),
        fontFamily: normalizeFontFamily(newLinkBio.font_family),
      },
      social_links: (newLinkBio.social_links as any) || {},
      professional_site_config: (newLinkBio.professional_site_config as any) || {},
      profile_config: (newLinkBio.profile_config as any) || {},
      organization_slug: newLinkBio.organization.slug,
      organization_name: newLinkBio.organization.name,
      global_contact: {
        whatsapp: newLinkBio.organization.settings?.phone_whatsapp,
        landline: newLinkBio.organization.settings?.phone_landline,
      },
      global_location: newLinkBio.organization.settings?.address,
      prerequisites,
    };
  }

  /**
   * Atualiza as configurações da Página Personalizada (upsert).
   */
  static async updateCustomPage(organizationId: string, data: any) {
    const prisma = getTenantPrisma(organizationId);

    const currentOrg = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { slug: true },
    });
    const previousSlug = currentOrg?.slug || "";
    let finalSlug = previousSlug;

    const updateData: any = {};
    if (data.is_active !== undefined) updateData.is_active = data.is_active;
    if (data.profileImageUrl !== undefined) updateData.profile_image_url = data.profileImageUrl;
    if (data.logoUrl !== undefined) updateData.logo_url = data.logoUrl;
    if (data.bioText !== undefined) updateData.bio_text = data.bioText;
    if (data.themeColorLight !== undefined) updateData.theme_color_light = data.themeColorLight;
    if (data.themeColorDark !== undefined) updateData.theme_color_dark = data.themeColorDark;
    if (data.fontFamily !== undefined) updateData.font_family = data.fontFamily;
    if (data.themeConfig !== undefined) updateData.theme_config = data.themeConfig;
    if (data.socialLinks !== undefined) updateData.social_links = data.socialLinks;
    if (data.professionalSiteConfig !== undefined) updateData.professional_site_config = data.professionalSiteConfig;
    if (data.profileConfig !== undefined) updateData.profile_config = data.profileConfig;

    let normalizedSlug: string | undefined;
    if (data.slug !== undefined) {
      normalizedSlug = normalizeSlugInput(String(data.slug));
      if (normalizedSlug.length < 3 || normalizedSlug.length > 30) {
        throw new Error("O endereço do link deve ter entre 3 e 30 letras.");
      }
      if (RESERVED_SLUGS.has(normalizedSlug)) {
        throw new Error("Este endereço é reservado pelo sistema. Escolha outro.");
      }
      const existingOrg = await prisma.organization.findFirst({
        where: {
          slug: normalizedSlug,
          id: { not: organizationId },
        },
        select: { id: true },
      });
      if (existingOrg) {
        throw new Error("Este endereço já está em uso por outro estabelecimento.");
      }
      finalSlug = normalizedSlug;
    }

    if (normalizedSlug || data.name) {
      const orgUpdateData: any = {};
      if (normalizedSlug) orgUpdateData.slug = normalizedSlug;
      if (data.name) orgUpdateData.name = data.name;
      await prisma.organization.update({
        where: { id: organizationId },
        data: orgUpdateData,
      });

      if (data.name) {
        await prisma.settings.updateMany({
          where: { organization_id: organizationId },
          data: { company_name: data.name },
        });
      }
    }

    if (data.globalContactWhatsapp !== undefined) {
      await prisma.settings.updateMany({
        where: { organization_id: organizationId },
        data: { phone_whatsapp: data.globalContactWhatsapp },
      });
    }

    if (data.globalLocationAddress !== undefined) {
      await prisma.settings.updateMany({
        where: { organization_id: organizationId },
        data: { address: data.globalLocationAddress },
      });
    }

    const linkBio = await prisma.linkBio.upsert({
      where: { organization_id: organizationId },
      update: updateData,
      create: {
        organization_id: organizationId,
        is_active: data.is_active ?? true,
        profile_image_url: data.profileImageUrl || "",
        bio_text: data.bioText || "",
        theme_color_light: data.themeColorLight || "#ffffff",
        theme_color_dark: data.themeColorDark || "#000000",
        font_family: data.fontFamily ? normalizeFontFamily(data.fontFamily) : DEFAULT_FONT_FAMILY,
        theme_config: data.themeConfig || {},
        social_links: data.socialLinks || {},
        professional_site_config: data.professionalSiteConfig || {},
        profile_config: data.profileConfig || {},
      },
    });

    return {
      linkBio,
      slug: finalSlug,
      previousSlug,
    };
  }
}
