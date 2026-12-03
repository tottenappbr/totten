import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { SiteClientView } from "./site-client-view";
import { getClientSession } from "@/app/actions/client-auth";
import { getOrganizationEntitlements } from "@/lib/server/services/subscription/entitlements";
import { PublicPageConfiguring } from "@/components/public-page-configuring";
import { hasValidProSite, isValidPublicSlug, normalizeFontFamily } from "@/lib/custom-page-utils";

export default async function ProfessionalSitePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  if (!isValidPublicSlug(slug)) return notFound();

  // Find organization by slug with all required nested data for the site
  const org = await prisma.organization.findUnique({
    where: { slug },
    include: {
      link_bio: true,
      settings: true,
      categories: { where: { active: true }, select: { id: true, name: true } },
      admins: {
        where: { active: true, show_on_site: true },
        select: {
          id: true,
          display_name: true,
          email: true,
          instagram_url: true,
          show_instagram: true,
          profile_image_url: true,
          profession: true,
          role: true,
          services: { select: { id: true } },
          package_templates: { select: { id: true } }
        }
      },
      services: { where: { active: true, available_online: true }, select: { id: true, name: true, description: true, duration: true, price: true, image_url: true, category_id: true } },
      package_templates: { where: { active: true, available_online: true }, select: { id: true, name: true, total_sessions: true, price: true, image_url: true, description: true } }
    },
  });

  if (!org) {
    return notFound();
  }

  const entitlements = await getOrganizationEntitlements(org.id);
  if (entitlements.isBlocked) {
    const { PageNotAvailable } = await import("@/components/page-not-available");
    return <PageNotAvailable />;
  }
  if (!entitlements.hasSelfService || !org.link_bio) {
    const clientId = await getClientSession(slug);
    redirect(clientId ? `/${slug}/cliente` : `/${slug}/login`);
  }

  const linkBio = org.link_bio;
  const proSiteData = (linkBio.professional_site_config as any) || {};
  const profileConfig = (linkBio.profile_config as any) || {};
  const socialLinks = (linkBio.social_links as any) || [];

  const presentation = proSiteData.presentation || {};
  // Usa capa própria do site primeiro, com fallback para o banner global
  presentation.heroImage = presentation.heroImage || profileConfig.bannerImage;

  if (!hasValidProSite(proSiteData, profileConfig?.bannerImage)) {
    const clientId = await getClientSession(slug);
    return (
      <PublicPageConfiguring
        clinicName={org.name}
        title="Site em configuração"
        description="A página profissional deste estabelecimento está sendo preparada e estará disponível em breve."
        whatsappPhone={org.settings?.phone_whatsapp}
        clientPortalHref={clientId ? `/${slug}/cliente` : `/${slug}/login`}
      />
    );
  }

  const services = proSiteData.services || { servicesList: [] };

  const socialProof = proSiteData.socialProof || { testimonials: [] };
  const contact = profileConfig.contact || proSiteData.contact || {};
  const theme = {
    ...(proSiteData.theme || { id: "light", css: "bg-slate-50", textColor: "#0f172a", primaryColor: "#0f172a", headerStyle: "center" }),
    fontFamily: normalizeFontFamily((linkBio as any).font_family),
  };

  const isAvatarLayout = presentation.heroLayout === "avatar-cover";

  // Serialize Decimal to number to avoid Server->Client boundary error
  const safeOrg = {
    ...org,
    services: org.services.map((s: any) => ({ ...s, price: Number(s.price) })),
    package_templates: org.package_templates.map((p: any) => ({ ...p, price: Number(p.price) }))
  };

  return (
    <SiteClientView
      org={safeOrg}
      proSiteData={proSiteData}
      theme={theme}
      isAvatarLayout={isAvatarLayout}
      presentation={presentation}
      contact={contact}

      socialProof={socialProof}
      servicesConfig={services}
      socialLinks={socialLinks}
      profileConfig={profileConfig}
      globalBio={linkBio?.bio_text}
    />
  );
}
