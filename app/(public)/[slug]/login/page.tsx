import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { cookies } from "next/headers";
import { ClientLoginView } from "./client-login-view";
import { getOrganizationEntitlements } from "@/lib/server/services/subscription/entitlements";
import { isValidPublicSlug } from "@/lib/custom-page-utils";

export default async function ClientLoginPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  if (!isValidPublicSlug(slug)) return notFound();

  // Busca a organização
  const org = await prisma.organization.findUnique({
    where: { slug },
    include: { settings: true, link_bio: true },
  });

  if (!org) {
    return notFound();
  }

  const entitlements = await getOrganizationEntitlements(org.id);
  if (entitlements.isBlocked) {
    const { PageNotAvailable } = await import("@/components/page-not-available");
    return <PageNotAvailable />;
  }

  // Se já estiver logado, redireciona para a área do cliente
  const cookieStore = await cookies();
  if (cookieStore.get(`totten_client_session_${slug}`)) {
    return redirect(`/${slug}/cliente`);
  }

  const hasCustomPage = entitlements.hasSelfService && Boolean(org.link_bio);

  // Prepara cores do tema para manter consistência
  const tc = (org.link_bio?.theme_config as any) || {};
  const theme = {
    primaryColor: tc.buttonBg || "#0f172a",
    textColor: tc.textColor || "#0f172a",
    css: tc.css || "",
  };

  return <ClientLoginView org={org} theme={theme} hasCustomPage={hasCustomPage} />;
}
