"use client";

import { useState, useEffect, useRef } from "react";
import NextLink from "next/link";
import { AdminHeader } from "@/app/(private)/admin/_components/admin-header";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { StickySaveBar } from "./sticky-save-bar";
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Info,
} from "lucide-react";
import {
  X,
  Copy,
  Check,
  Cog,
  Link,
  GlobeAmericas,
  Calendar,
  ArrowOutUpLeftStrokeSquare,
} from "@boxicons/react";
import { cn } from "@/lib/utils";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";

const MobileGlobe = ({ pack, ...props }: any) => <Cog {...props} />;
const MobileLink = ({ pack, ...props }: any) => <Link {...props} />;
const MobileSite = ({ pack, ...props }: any) => <GlobeAmericas {...props} />;
const MobileCalendar = ({ pack, ...props }: any) => <Calendar {...props} />;

import { ProfileSettings } from "./profile-settings";
import { ThemeSettings } from "./theme-settings";
import { AdditionalLinks } from "./additional-links";
import { ProfessionalSiteView } from "./professional-site/professional-site-view";
import { BookingSiteView } from "./booking-site/booking-site-view";
import { PhoneMockup } from "./phone-mockup";
import { GlobalSettings } from "./global-settings";
import { getCustomPageAction, updateCustomPageAction } from "@/app/actions/custom-page";
import { uploadImageAction } from "@/app/actions/upload-image";
import {
  DEFAULT_FONT_FAMILY,
  hasValidBioLinks,
  hasValidProSite,
  isPendingDataUrl,
  normalizeExternalUrl,
  normalizeFontFamily,
  stripHttpProtocol,
  type CustomPagePrerequisites,
} from "@/lib/custom-page-utils";
import { toast } from "sonner";

export function CustomPageClient() {
  const [activeTab, setActiveTab] = useState<"global" | "link-bio" | "professional-site" | "booking-site">("global");

  const [showMobilePreview, setShowMobilePreview] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedSlug, setSavedSlug] = useState("");
  const [isSavingSlug, setIsSavingSlug] = useState(false);
  const [activeBioStep, setActiveBioStep] = useState("profile");
  const linkBioScrollRef = useRef<HTMLDivElement | null>(null);
  const [savedGlobalValid, setSavedGlobalValid] = useState(false);
  const [savedBannerImage, setSavedBannerImage] = useState("");
  const [savedLinks, setSavedLinks] = useState<any[]>([]);
  const [savedProSiteConfig, setSavedProSiteConfig] = useState<any>(null);
  const [savedDraftSignature, setSavedDraftSignature] = useState("");
  const [showCompletedTrail, setShowCompletedTrail] = useState(false);
  const [prerequisites, setPrerequisites] = useState<CustomPagePrerequisites>({
    activeServicesCount: 0,
    onlineServicesCount: 0,
    onlinePackagesCount: 0,
    activeProfessionalsCount: 0,
    hasOpenSchedule: false,
    bookingSettings: {
      showPackages: true,
      requirePrepayment: true,
      pixPaymentType: "MANUAL",
      hasPixKey: false,
      hasMercadoPago: false,
    },
  });

  const scrollToBioStep = (stepId: string) => {
    setActiveBioStep(stepId);
    const target = document.getElementById(`step-${stepId}`);
    if (!target) return;

    const container = linkBioScrollRef.current;
    if (container && container.scrollHeight > container.clientHeight) {
      const top =
        target.getBoundingClientRect().top -
        container.getBoundingClientRect().top +
        container.scrollTop -
        8;
      container.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
      return;
    }

    target.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const computePageDraftSignature = (
    p: any,
    t: any,
    s: any,
    l: any[],
    gc: any,
    gl: any,
  ) =>
    JSON.stringify({
      profile: p,
      theme: t,
      socials: s,
      links: l,
      globalContact: gc,
      globalLocation: {
        address: gl?.address || "",
        mapUrl: gl?.mapUrl || "",
        showBusinessHoursSite: Boolean(gl?.showBusinessHoursSite),
        showBusinessHoursBooking: Boolean(gl?.showBusinessHoursBooking),
      },
    });

  const handleSaveSlugOnly = async () => {
    if (!profile.slug || profile.slug.trim().length < 3) {
      toast.error("O endereço do link deve ter no mínimo 3 letras.");
      return;
    }
    setIsSavingSlug(true);
    try {
      const response = await updateCustomPageAction({ slug: profile.slug });
      if (response.success) {
        const finalSlug = response.slug || profile.slug;
        const nextProfile = { ...profile, slug: finalSlug };
        setSavedSlug(finalSlug);
        setProfile(nextProfile);
        setSavedDraftSignature(
          computePageDraftSignature(nextProfile, theme, socials, links, globalContact, globalLocation)
        );
        toast.success("Endereço do link atualizado!");
        setPreviewKey((k) => k + 1);
      } else {
        toast.error(response.error || "Erro ao salvar endereço.");
      }
    } catch {
      toast.error("Erro inesperado ao salvar endereço.");
    } finally {
      setIsSavingSlug(false);
    }
  };

  const renderPrerequisiteNotice = (
    title: string,
    description: string,
    items: Array<{
      label: string;
      ok: boolean;
      href?: string;
      cta?: string;
      helper?: string;
    }>,
  ) => (
    <div className="mb-6 w-full max-w-400 mx-auto rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5 space-y-3">
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h4 className="text-sm font-semibold text-foreground">{title}</h4>
          <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 pt-1">
        {items.map((item) => (
          <div
            key={item.label}
            className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/80 px-3.5 py-2.5"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {item.ok ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
              ) : (
                <CircleDashed className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-foreground">{item.label}</p>
                {item.helper && (
                  <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                    {item.helper}
                  </p>
                )}
              </div>
            </div>
            {!item.ok && item.href && item.cta && (
              <NextLink
                href={item.href}
                className="text-xs font-semibold text-primary hover:underline shrink-0"
              >
                {item.cta}
              </NextLink>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  const renderCopyLinkBox = (tab: "link-bio" | "professional-site" | "booking-site") => {
    let suffix = "";
    let title = "Seu Link Exclusivo";
    if (tab === "professional-site") { suffix = "/site"; title = "Link do seu Site Profissional"; }
    if (tab === "booking-site") { suffix = "/agendar"; title = "Link da sua Página de Agendamento"; }

    if (tab === "link-bio") {
      const bioSavedReady = hasValidBioLinks(savedLinks);
      const bioDraftReady = hasValidBioLinks(links);
      if (!bioSavedReady) {
        return (
          <div className="mb-6 w-full max-w-400 mx-auto rounded-2xl border border-border/60 bg-muted/30 p-4 flex items-start gap-3">
            <Info className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-foreground">
                {bioDraftReady
                  ? "Falta salvar para liberar seu Link Exclusivo"
                  : "Seu Link na Bio ainda não está liberado"}
              </p>
              <p className="text-xs text-muted-foreground">
                {bioDraftReady
                  ? "Você já adicionou botões no rascunho. Clique em \"Salvar\" abaixo para gravar no sistema e ativar o link público."
                  : "Adicione pelo menos um botão válido na etapa 3 (Links Adicionais) e clique em \"Salvar\" para liberar o link exclusivo."}
              </p>
            </div>
          </div>
        );
      }
    }

    if (tab === "booking-site") {
      const hasServices = prerequisites.activeServicesCount > 0;
      const hasOnlineServices = prerequisites.onlineServicesCount > 0;
      const needsPackages =
        prerequisites.bookingSettings.showPackages &&
        prerequisites.onlinePackagesCount === 0;
      const hasProfessionals = prerequisites.activeProfessionalsCount > 0;
      const hasOpenSchedule = prerequisites.hasOpenSchedule;
      const isBookingReady =
        hasServices && hasOnlineServices && !needsPackages && hasProfessionals;

      if (!isBookingReady) {
        return renderPrerequisiteNotice(
          "Conclua os pré-requisitos para liberar sua Página de Agendamento",
          "Para que seus clientes consigam concluir um autoagendamento sem encontrar uma página vazia, cadastre primeiro os itens obrigatórios abaixo:",
          [
            {
              label: hasServices && hasOnlineServices
                ? `Serviços online (${prerequisites.onlineServicesCount} ativo${prerequisites.onlineServicesCount > 1 ? "s" : ""})`
                : !hasServices
                  ? "Cadastrar pelo menos 1 serviço"
                  : "Liberar pelo menos 1 serviço para agendamento online",
              ok: hasServices && hasOnlineServices,
              href: "/admin/services/new",
              cta: "Criar serviço",
            },
            {
              label: !prerequisites.bookingSettings.showPackages
                ? "Pacotes desativados na página"
                : prerequisites.onlinePackagesCount > 0
                  ? `Pacotes online (${prerequisites.onlinePackagesCount} ativo${prerequisites.onlinePackagesCount > 1 ? "s" : ""})`
                  : "Cadastrar pelo menos 1 pacote online",
              ok: !needsPackages,
              href: "/admin/packages/new",
              cta: "Criar pacote",
              helper: needsPackages
                ? "Ou desative a opção \"Mostrar Pacotes\" abaixo e salve."
                : undefined,
            },
            {
              label: hasProfessionals
                ? `Profissionais ativos (${prerequisites.activeProfessionalsCount})`
                : "Pelo menos 1 profissional ativo",
              ok: hasProfessionals,
              href: "/admin/team",
              cta: "Ver equipe",
            },
            {
              label: hasOpenSchedule
                ? "Horários de funcionamento configurados"
                : "Definir horários de atendimento",
              ok: hasOpenSchedule,
              href: "/admin/self-service",
              cta: "Configurar",
            },
          ],
        );
      }
    }

    if (tab === "professional-site") {
      const siteSavedReady = hasValidProSite(savedProSiteConfig, savedBannerImage);
      const siteDraftReady = hasValidProSite(proSiteConfig, profile.bannerImage);
      const siteShowsServices = savedProSiteConfig?.services?.showServices !== false;
      const hasOnlineServices = prerequisites.onlineServicesCount > 0;
      const missingSiteServices = siteShowsServices && !hasOnlineServices;

      if (!siteSavedReady || missingSiteServices) {
        return renderPrerequisiteNotice(
          siteDraftReady && !siteSavedReady
            ? "Clique em Salvar no Site Profissional para liberar o link"
            : "Configure os itens obrigatórios para liberar seu Site Profissional",
          "O link público do site só é liberado após salvar a Apresentação (título e capa) e garantir que as seções ativas tenham conteúdo.",
          [
            {
              label: siteSavedReady
                ? "Apresentação (título e imagem de capa salvos)"
                : siteDraftReady
                  ? "Apresentação preenchida — falta clicar em Salvar"
                  : "Preencher título principal e imagem de capa em Apresentação",
              ok: siteSavedReady,
            },
            {
              label: !siteShowsServices
                ? "Seção de serviços ocultada no site"
                : hasOnlineServices
                  ? `Serviços online (${prerequisites.onlineServicesCount} ativo${prerequisites.onlineServicesCount > 1 ? "s" : ""})`
                  : "Cadastrar pelo menos 1 serviço ativo/online",
              ok: !missingSiteServices,
              href: "/admin/services/new",
              cta: "Criar serviço",
              helper: missingSiteServices
                ? "Ou oculte \"Serviços Avulsos\" na etapa Serviços do site e salve."
                : undefined,
            },
          ],
        );
      }
    }

    const hasUnsavedSlug = profile.slug !== savedSlug && profile.slug.trim().length >= 3;
    const publicSlug = savedSlug || profile.slug;

    return (
      <div className="flex flex-col gap-2 mb-6 w-full max-w-400 mx-auto">
        {tab === "booking-site" && !prerequisites.hasOpenSchedule && (
          <div className="mb-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-amber-700 dark:text-amber-300 font-medium">
              Atenção: seus horários de atendimento ainda estão fechados/não configurados. Os clientes não verão horários livres até configurar.
            </span>
            <NextLink
              href="/admin/self-service"
              className="text-xs font-semibold text-primary hover:underline shrink-0"
            >
              Configurar Regras e Horários
            </NextLink>
          </div>
        )}
        <span className="text-sm font-medium text-foreground">{title}</span>
        <div className="flex flex-wrap items-center gap-y-2">
          <div className="flex items-center">
            <span className="bg-muted text-muted-foreground px-3 py-2 border border-border/50 border-r-0 rounded-l-md text-sm h-11 flex items-center shrink-0">
              totten.com.br/
            </span>
            <Input
              value={profile.slug}
              onChange={(e) => handleSlugChange(e.target.value)}
              maxLength={30}
              className={cn("rounded-none bg-background border-border/50 h-11 focus-visible:ring-1 max-w-[140px]",
                tab !== "link-bio" ? "border-r-0" : ""
              )}
              placeholder="seunome"
            />
            {tab !== "link-bio" && (
              <span className={cn("bg-muted text-muted-foreground px-3 py-2 border border-border/50 border-l-0 text-sm h-11 flex items-center shrink-0")}>
                {suffix}
              </span>
            )}

            {/* Copiar */}
            <button
              type="button"
              onClick={() => {
                const origin = typeof window !== 'undefined' && window.location.origin.includes('localhost') ? window.location.origin : 'https://www.totten.com.br';
                navigator.clipboard.writeText(`${origin}/${publicSlug}${suffix}`);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="bg-muted text-muted-foreground px-3 py-2 border border-border/50 border-l-0 text-sm h-11 flex items-center hover:bg-muted/80 hover:text-foreground transition-colors shrink-0 outline-none"
              title="Copiar link"
            >
              {copied ? <Check className="h-5 w-5 text-emerald-500" /> : <Copy className="h-5 w-5" />}
            </button>
            {/* Abrir em nova aba */}
            <a
              href={`/${publicSlug}${suffix}`}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-muted text-muted-foreground px-3 py-2 border border-border/50 border-l-0 rounded-r-md text-sm h-11 flex items-center hover:bg-muted/80 hover:text-foreground transition-colors shrink-0"
              title="Abrir página"
            >
              <ArrowOutUpLeftStrokeSquare flip="horizontal" className="h-5 w-5" />
            </a>
          </div>

          {hasUnsavedSlug && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={handleSaveSlugOnly}
              disabled={isSavingSlug}
              className="ml-0 sm:ml-3 h-11 px-4 rounded-md font-semibold"
            >
              {isSavingSlug ? "Salvando link..." : "Salvar link"}
            </Button>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground">
          Apenas letras minúsculas. Sem espaços ou números.
          {hasUnsavedSlug && " Clique em \"Salvar link\" ou em Salvar para aplicar o novo endereço."}
        </p>
      </div>
    );
  };

  const handleSlugChange = (val: string) => {
    const formatted = val
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z]/g, "")
      .toLowerCase();
    setProfile(prev => ({ ...prev, slug: formatted }));
  };

  const [profile, setProfile] = useState({
    slug: "",
    name: "",
    role: "",
    bio: "",
    image: "",
    bannerImage: "",
    logo: "",
    layout: "classic",
  });
  const [theme, setTheme] = useState({
    id: "solid",
    color: "#FAF9F6",
    css: "",
    fontFamily: DEFAULT_FONT_FAMILY,
    textColor: "#0f172a",
    buttonBg: "#ffffff",
    buttonText: "#0f172a",
    backgroundImage: "",
    buttonStyle: "solid",
    buttonRounding: "pill",
    buttonShadow: "none",
    buttonShadowColor: "#000000",
    bgStyle: "solid",
    bgGradientDirection: "to-b",
    bgGradientColor2: "#000000",
    bgNoise: false,
    bgBlur: "none",
  });
  const [socials, setSocials] = useState({
    activePlatforms: ["whatsapp", "instagram"],
    values: { whatsapp: "", instagram: "" },
    visibility: {
      whatsapp: { site: false, booking: false, bio: false },
      instagram: { site: false, booking: false, bio: false },
      facebook: { site: false, booking: false, bio: false },
      youtube: { site: false, booking: false, bio: false },
      website: { site: false, booking: false, bio: false }
    },
    position: "top",
    style: "circle",
    size: "medium",
  });
  const [links, setLinks] = useState<any[]>([]);
  const [globalContact, setGlobalContact] = useState({ whatsapp: "", phone: "" });
  const [globalLocation, setGlobalLocation] = useState<any>({ address: "", mapUrl: "", businessHours: "", showBusinessHoursSite: false, showBusinessHoursBooking: false });

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [proSiteConfig, setProSiteConfig] = useState<any>(null);

  // Carregar dados do banco de dados
  useEffect(() => {
    async function loadData() {
      try {
        const response = await getCustomPageAction();

        if (response.success && response.data) {
          const data = response.data;

          if (data.organization_slug) {
            setSavedSlug(data.organization_slug);
          }

          const pc = (data.profile_config as any) || {};
          const loadedName = data.organization_name || "";
          const loadedImage = data.profile_image_url || "";
          const loadedLogo = data.logo_url || "";
          const loadedBanner = pc.bannerImage || "";

          setSavedBannerImage(loadedBanner);
          setSavedGlobalValid(
            Boolean(loadedName.trim().length >= 3 && (loadedImage.trim() || loadedLogo.trim()))
          );

          if (data.prerequisites) {
            setPrerequisites(data.prerequisites);
          }

          const nextProfile = {
            slug: data.organization_slug || "",
            name: data.organization_name || "",
            role: pc.role || "",
            bio: data.bio_text || "",
            image: data.profile_image_url || "",
            bannerImage: pc.bannerImage || "",
            logo: data.logo_url || "",
            layout: pc.layout || "classic",
          };

          const nextGlobalContact = {
            whatsapp: data.global_contact?.whatsapp || "",
            phone: data.global_contact?.landline || "",
          };

          const loadedContact =
            pc?.contact || (data.professional_site_config as any)?.contact || null;

          const nextGlobalLocation = {
            address: loadedContact?.address || data.global_location || "",
            mapUrl: loadedContact?.mapUrl || "",
            businessHours: loadedContact?.businessHours || "",
            showBusinessHoursSite:
              loadedContact?.showBusinessHoursSite ?? loadedContact?.showBusinessHours ?? false,
            showBusinessHoursBooking: loadedContact?.showBusinessHoursBooking ?? false,
          };

          const tc = (data.theme_config as any) || {};
          const nextTheme = {
            id: tc.id || "solid",
            color: tc.color || data.theme_color_light || "#FAF9F6",
            css: tc.css || "",
            fontFamily: normalizeFontFamily(tc.fontFamily || data.font_family || DEFAULT_FONT_FAMILY),
            textColor: tc.textColor || "#0f172a",
            buttonBg: tc.buttonBg || "#ffffff",
            buttonText: tc.buttonText || "#0f172a",
            backgroundImage: tc.backgroundImage || "",
            buttonStyle: tc.buttonStyle || "solid",
            buttonRounding: tc.buttonRounding || "pill",
            buttonShadow: tc.buttonShadow || "none",
            buttonShadowColor: tc.buttonShadowColor || "#000000",
            bgStyle: tc.bgStyle || "solid",
            bgGradientDirection: tc.bgGradientDirection || "to-b",
            bgGradientColor2: tc.bgGradientColor2 || data.theme_color_dark || "#000000",
            bgNoise: tc.bgNoise ?? false,
            bgBlur: tc.bgBlur || "none",
          };

          const sl = (data.social_links as any) || {};
          const rawLinks = Array.isArray(sl.links) ? sl.links : [];
          const normalizedLinks = rawLinks.map((l: any) => ({
            ...l,
            url:
              l?.type === "system-site" || l?.type === "system-booking" || l?.id === "system-site" || l?.id === "system-booking"
                ? ""
                : stripHttpProtocol(String(l?.url || "")),
          }));

          const nextSocials = {
            activePlatforms: sl.activePlatforms || ["whatsapp", "instagram"],
            values: {
              whatsapp: "",
              instagram: "",
              ...(sl.values || {}),
              website: stripHttpProtocol(String(sl.values?.website || "")),
            },
            visibility: sl.visibility || {
              whatsapp: { site: false, booking: false, bio: false },
              instagram: { site: false, booking: false, bio: false },
              facebook: { site: false, booking: false, bio: false },
              youtube: { site: false, booking: false, bio: false },
              website: { site: false, booking: false, bio: false },
            },
            position: sl.position || "top",
            style: sl.style || "circle",
            size: sl.size || "medium",
          };

          setProfile(nextProfile);
          setGlobalContact(nextGlobalContact);
          setGlobalLocation(nextGlobalLocation);
          setTheme(nextTheme);
          setSocials(nextSocials);
          setLinks(normalizedLinks);
          setSavedLinks(normalizedLinks);
          setSavedDraftSignature(
            computePageDraftSignature(
              nextProfile,
              nextTheme,
              nextSocials,
              normalizedLinks,
              nextGlobalContact,
              nextGlobalLocation,
            )
          );

          if (data.professional_site_config) {
            setProSiteConfig(data.professional_site_config);
            setSavedProSiteConfig(data.professional_site_config);
          }
        }
      } catch (error) {
        console.error("Erro ao carregar dados", error);
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  const handleSave = async () => {
    if (activeTab === "global") {
      if (!profile.name || profile.name.trim().length < 3 || profile.name.trim().length > 30) {
        toast.error("O Nome de exibição deve ter entre 3 e 30 caracteres.");
        return;
      }
      if (!profile.image && !profile.logo) {
        toast.error("É obrigatório enviar pelo menos a Foto de Perfil (Avatar) ou a Logomarca.");
        return;
      }
    }

    setIsSaving(true);
    try {
      // Upload adiado: envia imagens locais pendentes para o Cloudflare R2 somente ao salvar
      const resolvePendingUpload = async (val: string, folder: string) => {
        if (!isPendingDataUrl(val)) return val;
        const uploadRes = await uploadImageAction(val, folder);
        if (!uploadRes.success || !uploadRes.url) {
          throw new Error(uploadRes.error || "Falha ao enviar imagem para a nuvem.");
        }
        return uploadRes.url;
      };

      const [finalImage, finalBanner, finalLogo, finalWallpaper] = await Promise.all([
        resolvePendingUpload(profile.image, "avatar"),
        resolvePendingUpload(profile.bannerImage, "banner"),
        resolvePendingUpload(profile.logo, "logo"),
        resolvePendingUpload(theme.backgroundImage, "wallpaper"),
      ]);

      const nextProfile = {
        ...profile,
        image: finalImage,
        bannerImage: finalBanner,
        logo: finalLogo,
      };
      const normalizedFont = normalizeFontFamily(theme.fontFamily);
      const nextTheme = {
        ...theme,
        fontFamily: normalizedFont,
        backgroundImage: finalWallpaper,
      };

      setProfile(nextProfile);
      setTheme(nextTheme);

      const linksToPersist = links.map((l: any) => {
        const isSystem =
          l?.type === "system-site" ||
          l?.type === "system-booking" ||
          l?.id === "system-site" ||
          l?.id === "system-booking";
        return {
          ...l,
          url: isSystem ? "" : normalizeExternalUrl(String(l?.url || "")),
        };
      });

      const response = await updateCustomPageAction({
        is_active: true,
        slug: nextProfile.slug,
        name: nextProfile.name,
        profileImageUrl: nextProfile.image,
        logoUrl: nextProfile.logo,
        bioText: nextProfile.bio,
        themeColorLight: nextTheme.color,
        themeColorDark: nextTheme.bgGradientColor2,
        fontFamily: normalizedFont,
        themeConfig: {
          id: nextTheme.id,
          color: nextTheme.color,
          css: nextTheme.css,
          fontFamily: normalizedFont,
          textColor: nextTheme.textColor,
          buttonBg: nextTheme.buttonBg,
          buttonText: nextTheme.buttonText,
          backgroundImage: nextTheme.backgroundImage,
          buttonStyle: nextTheme.buttonStyle,
          buttonRounding: nextTheme.buttonRounding,
          buttonShadow: nextTheme.buttonShadow,
          buttonShadowColor: nextTheme.buttonShadowColor,
          bgStyle: nextTheme.bgStyle,
          bgGradientDirection: nextTheme.bgGradientDirection,
          bgGradientColor2: nextTheme.bgGradientColor2,
          bgNoise: nextTheme.bgNoise,
          bgBlur: nextTheme.bgBlur
        },
        profileConfig: {
          role: nextProfile.role,
          layout: nextProfile.layout,
          bannerImage: nextProfile.bannerImage,
          contact: globalLocation
        },
        socialLinks: {
          activePlatforms: socials.activePlatforms,
          values: socials.values,
          position: socials.position,
          style: socials.style,
          size: socials.size,
          links: linksToPersist,
          visibility: socials.visibility
        },
        globalContactWhatsapp: globalContact.whatsapp,
        globalLocationAddress: globalLocation.address
      });

      if (response.success) {
        const cleanedSavedLinks = linksToPersist.map((l: any) => ({
          ...l,
          url: l.url ? stripHttpProtocol(l.url) : "",
        }));
        const finalProfile = response.slug
          ? { ...nextProfile, slug: response.slug }
          : nextProfile;
        if (response.slug) {
          setSavedSlug(response.slug);
          setProfile(finalProfile);
        }
        setSavedBannerImage(finalProfile.bannerImage || "");
        setSavedLinks(cleanedSavedLinks);
        setLinks(cleanedSavedLinks);
        setSavedGlobalValid(
          Boolean(
            finalProfile.name?.trim().length >= 3 &&
              (finalProfile.image?.trim() || finalProfile.logo?.trim())
          )
        );
        setSavedDraftSignature(
          computePageDraftSignature(
            finalProfile,
            nextTheme,
            socials,
            cleanedSavedLinks,
            globalContact,
            globalLocation,
          )
        );
        toast.success(
          activeTab === "global"
            ? "Configurações Globais salvas com sucesso!"
            : "Link na Bio salvo com sucesso!"
        );
        setPreviewKey(k => k + 1);
      } else {
        toast.error(response.error || "Erro ao salvar.");
      }
    } catch (error: any) {
      toast.error(error?.message || "Ocorreu um erro ao salvar as configurações.");
    } finally {
      setIsSaving(false);
    }
  };

  const STEPS = [
    {
      id: "profile",
      title: "Perfil",
      component: (
        <div className="flex flex-col gap-8">
          <ProfileSettings data={profile} onChange={setProfile} />
        </div>
      ),
    },
    {
      id: "theme",
      title: "Aparência",
      component: <ThemeSettings data={theme} onChange={setTheme} />,
    },
    {
      id: "links",
      title: "Links Adicionais",
      component: <AdditionalLinks data={links} onChange={setLinks} />,
    },
  ];

  const isGlobalSettingsValid = () => {
    if (!profile.name || profile.name.trim().length < 3) return false;
    if (!profile.image && !profile.logo) return false;
    return true;
  };

  const globalValid = isGlobalSettingsValid();
  const hasUnsavedGlobalOrBio =
    !isLoading &&
    savedDraftSignature !== "" &&
    computePageDraftSignature(
      profile,
      theme,
      socials,
      links,
      globalContact,
      globalLocation,
    ) !== savedDraftSignature;

  const isBookingMilestoneDone =
    prerequisites.activeServicesCount > 0 &&
    prerequisites.onlineServicesCount > 0 &&
    !(prerequisites.bookingSettings.showPackages && prerequisites.onlinePackagesCount === 0) &&
    prerequisites.activeProfessionalsCount > 0;
  const isCatalogMilestoneDone =
    prerequisites.onlineServicesCount > 0 && prerequisites.hasOpenSchedule;
  const isPresenceMilestoneDone =
    hasValidBioLinks(savedLinks) || hasValidProSite(savedProSiteConfig, savedBannerImage);

  const guidedSteps = [
    {
      id: "brand",
      step: 1,
      title: "Identidade da marca",
      done: savedGlobalValid,
      detail: savedGlobalValid ? "Nome e foto salvos" : "Salve nome e foto na aba Global",
      onClick: () => setActiveTab("global"),
    },
    {
      id: "catalog",
      step: 2,
      title: "Serviços e horários",
      done: isCatalogMilestoneDone,
      detail: isCatalogMilestoneDone
        ? "Serviços e agenda prontos"
        : prerequisites.onlineServicesCount === 0
          ? "Cadastre seu primeiro serviço"
          : "Defina os horários de atendimento",
      href:
        prerequisites.onlineServicesCount === 0
          ? "/admin/services/new"
          : "/admin/self-service",
    },
    {
      id: "booking",
      step: 3,
      title: "Página de agendamento",
      done: isBookingMilestoneDone && savedGlobalValid,
      detail: isBookingMilestoneDone ? "Pronta para receber reservas" : "Revise regras e sinal PIX",
      onClick: () => {
        if (!savedGlobalValid) {
          toast.info("Salve primeiro as Configurações Globais (Passo 1).");
          setActiveTab("global");
          return;
        }
        setActiveTab("booking-site");
      },
    },
    {
      id: "presence",
      step: 4,
      title: "Link na Bio ou Site",
      done: isPresenceMilestoneDone,
      detail: isPresenceMilestoneDone ? "Página publicada" : "Adicione botões ou monte o site",
      onClick: () => {
        if (!savedGlobalValid) {
          toast.info("Salve primeiro as Configurações Globais (Passo 1).");
          setActiveTab("global");
          return;
        }
        setActiveTab("link-bio");
      },
    },
  ];
  const completedTrailCount = guidedSteps.filter((s) => s.done).length;
  const trailProgress = Math.round((completedTrailCount / guidedSteps.length) * 100);
  const allTrailDone = completedTrailCount === guidedSteps.length;

  return (
    <>
      <AdminHeader title="Página Personalizada" />

      <div className="flex flex-col gap-6 p-4 md:p-6 max-w-400 mx-auto w-full relative pb-28 md:pb-16 animate-in fade-in duration-500 min-h-[calc(100vh-100px)]">
        {isLoading ? (
          <div className="flex flex-col gap-6">
            <Skeleton className="h-11 w-full lg:w-[750px] rounded-2xl" />
            <Skeleton className="h-64 w-full rounded-2xl" />
            <Skeleton className="h-48 w-full rounded-2xl" />
          </div>
        ) : (
          <>
            {/* Trilha Guiada de Progresso */}
            {allTrailDone && !showCompletedTrail ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                  <span className="text-xs sm:text-sm font-medium text-foreground">
                    Sua presença online está configurada (4/4 etapas concluídas)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCompletedTrail(true)}
                  className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                >
                  Ver resumo
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-border/60 bg-card p-4 sm:p-5 shadow-xs space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Primeiros passos da sua página online
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Siga a ordem abaixo para colocar seus links no ar sem complicação.
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-xs font-semibold text-foreground">
                      {completedTrailCount}/{guidedSteps.length} concluído
                    </span>
                    {allTrailDone && (
                      <button
                        type="button"
                        onClick={() => setShowCompletedTrail(false)}
                        className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        Recolher
                      </button>
                    )}
                  </div>
                </div>
                <Progress value={trailProgress} className="h-2" />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {guidedSteps.map((item) => {
                    const cardClass = cn(
                      "flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors",
                      item.done
                        ? "border-emerald-500/30 bg-emerald-500/5"
                        : "border-border/60 bg-muted/20 hover:bg-muted/40"
                    );
                    const inner = (
                      <>
                        {item.done ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                        ) : (
                          <span className="h-4 w-4 rounded-full bg-primary/15 text-primary text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                            {item.step}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-foreground leading-snug">
                            {item.title}
                          </p>
                          <p className="text-xs text-muted-foreground leading-snug mt-0.5">
                            {item.detail}
                          </p>
                        </div>
                      </>
                    );

                    if (item.href) {
                      return (
                        <NextLink key={item.id} href={item.href} className={cardClass}>
                          {inner}
                        </NextLink>
                      );
                    }
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={item.onClick}
                        className={cn(cardClass, "cursor-pointer")}
                      >
                        {inner}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <Tabs value={activeTab} onValueChange={(val: any) => setActiveTab(val)} className="w-full">
            <TabsList className="hidden md:grid w-full lg:w-[750px] grid-cols-4 h-auto gap-1 bg-muted p-1 rounded-2xl mb-4">
              <TabsTrigger
                value="global"
                className="flex items-center gap-2 py-2 rounded-lg"
              >
                <Cog size="sm" /> Global
              </TabsTrigger>
              <TabsTrigger
                value="booking-site"
                disabled={!savedGlobalValid}
                className="flex items-center gap-2 py-2 rounded-lg disabled:opacity-50"
              >
                <Calendar size="sm" /> Agendamento
              </TabsTrigger>
              <TabsTrigger
                value="link-bio"
                disabled={!savedGlobalValid}
                className="flex items-center gap-2 py-2 rounded-lg disabled:opacity-50"
              >
                <Link size="sm" /> Link na Bio
              </TabsTrigger>
              <TabsTrigger
                value="professional-site"
                disabled={!savedGlobalValid}
                className="flex items-center gap-2 py-2 rounded-lg disabled:opacity-50"
              >
                <GlobeAmericas size="sm" /> Site
              </TabsTrigger>
            </TabsList>

            {!savedGlobalValid && (
              <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300 font-medium">
                {globalValid
                  ? "Você preencheu as Configurações Globais. Clique em \"Salvar\" para liberar as abas de Agendamento, Link na Bio e Site."
                  : "Preencha e salve as Configurações Globais obrigatórias (Nome e Avatar ou Logomarca) para liberar as demais abas."}
              </div>
            )}

            <TabsContent value="global" className="mt-0">
              <GlobalSettings
                profile={profile} setProfile={setProfile}
                socials={socials} setSocials={setSocials}
                globalContact={globalContact} setGlobalContact={setGlobalContact}
                theme={theme} setTheme={setTheme}
                globalLocation={globalLocation} setGlobalLocation={setGlobalLocation}
                proSiteConfig={proSiteConfig} setProSiteConfig={setProSiteConfig}
                onSave={handleSave}
                isSaving={isSaving}
              />
            </TabsContent>

            <TabsContent value="booking-site" className="mt-0">
              {renderCopyLinkBox("booking-site")}
              <BookingSiteView
                profile={profile}
                slug={profile.slug}
                hasSlugChanged={profile.slug !== savedSlug}
                onSlugSaved={(newSlug) => setSavedSlug(newSlug)}
                onSavedSettings={(summary) =>
                  setPrerequisites((prev) => ({
                    ...prev,
                    bookingSettings: {
                      ...prev.bookingSettings,
                      ...summary,
                    },
                  }))
                }
              />
            </TabsContent>

            <TabsContent value="link-bio" className="mt-0">
              {renderCopyLinkBox("link-bio")}
              <div className="flex flex-col lg:flex-row gap-8 w-full max-w-400 mx-auto">
                <div className="flex-1 flex flex-col gap-6 w-full max-w-full overflow-hidden">
                  <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border/50 pb-6">
                    <div>
                      <p className="text-sm text-muted-foreground mt-0.5">
                        Crie seu link para o Instagram e direcione seus clientes.
                      </p>
                    </div>
                    <div className="flex gap-2 w-full md:w-auto">
                      <Button
                        variant="outline"
                        onClick={() => setShowMobilePreview(true)}
                        className="flex-1 lg:hidden md:flex-none h-10 w-full md:w-32 shrink-0"
                      >
                        Ver Preview
                      </Button>
                      <Button
                        onClick={handleSave}
                        disabled={isLoading || isSaving}
                        className="flex-1 md:flex-none h-10 shadow-sm w-full md:w-32 shrink-0"
                      >
                        {isSaving ? "Salvando..." : "Salvar"}
                      </Button>
                    </div>
                  </div>

                  {/* Barra de Atalhos Rápidos por Seção */}
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-1 -mx-1 px-1 custom-scrollbar">
                    {STEPS.map((step, index) => {
                      const isActiveStep = activeBioStep === step.id;
                      return (
                        <button
                          key={step.id}
                          type="button"
                          onClick={() => scrollToBioStep(step.id)}
                          className={cn(
                            "inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all shrink-0 cursor-pointer shadow-xs",
                            isActiveStep
                              ? "border-primary/40 bg-primary/10 text-primary"
                              : "border-border/60 bg-muted/40 hover:bg-muted text-foreground hover:border-border"
                          )}
                        >
                          <span
                            className={cn(
                              "w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center",
                              isActiveStep
                                ? "bg-primary text-primary-foreground"
                                : "bg-primary/10 text-primary"
                            )}
                          >
                            {index + 1}
                          </span>
                          <span>{step.title}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    ref={linkBioScrollRef}
                    className="flex flex-col gap-10 mt-1 lg:h-[calc(100vh-400px)] lg:overflow-y-auto custom-scrollbar lg:pr-4 pb-20"
                  >
                    {STEPS.map((step, index) => (
                      <div key={step.id} id={`step-${step.id}`} className="flex flex-col gap-2 scroll-m-20 p-5 border border-border/50 rounded-2xl bg-card shadow-sm">
                        <div className="flex items-center gap-2 mb-2">
                          <span className="flex items-center justify-center w-6 h-6 rounded-2xl bg-primary text-primary-foreground text-xs font-bold shadow-sm">
                            {index + 1}
                          </span>
                          <span className="text-[10px] uppercase font-bold text-destructive bg-destructive/10 px-2 py-0.5 rounded-2xl">
                            Obrigatório
                          </span>
                        </div>
                        {step.component}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="hidden lg:flex w-85 shrink-0 flex-col items-center">
                  <div className="sticky top-24">
                    <PhoneMockup
                      profile={profile}
                      theme={theme}
                      socials={socials}
                      links={links}
                      activeTab={activeTab}
                      proSiteConfig={proSiteConfig}
                      previewKey={previewKey}
                    />
                  </div>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="professional-site" className="mt-0">
              {renderCopyLinkBox("professional-site")}
              <ProfessionalSiteView
                profile={profile}
                initialData={proSiteConfig}
                globalContact={globalContact}
                slug={profile.slug}
                hasSlugChanged={profile.slug !== savedSlug}
                onSlugSaved={(newSlug) => setSavedSlug(newSlug)}
                onSaved={(updatedProSite) => {
                  setProSiteConfig(updatedProSite);
                  setSavedProSiteConfig(updatedProSite);
                  setPreviewKey((k) => k + 1);
                }}
              />
            </TabsContent>
          </Tabs>

          <StickySaveBar
            visible={(activeTab === "global" || activeTab === "link-bio") && hasUnsavedGlobalOrBio}
            saving={isSaving}
            onSave={handleSave}
            label={activeTab === "global" ? "Salvar Global" : "Salvar Link na Bio"}
          />
          </>
        )}
      </div>

      {/* Menu Mobile Fixo: fora do container com animate-in para preservar position: fixed */}
      {!isLoading && (
        <MobileBottomNav
          items={[
            { id: "global", label: "Global", icon: MobileGlobe },
            { id: "booking-site", label: "Agendamento", icon: MobileCalendar },
            { id: "link-bio", label: "Link na Bio", icon: MobileLink },
            { id: "professional-site", label: "Site", icon: MobileSite },
          ]}
          activeId={activeTab}
          onChange={(id) => {
            if (id !== "global" && !savedGlobalValid) {
              toast.error("Preencha e salve as Configurações Globais obrigatórias (Nome e Imagens) primeiro.");
              return;
            }
            setActiveTab(id as any);
          }}
        />
      )}

      {/* MODAL DE PREVIEW MOBILE */}
      <Dialog open={showMobilePreview} onOpenChange={setShowMobilePreview}>
        <DialogContent className="w-screen h-dvh max-w-none bg-black border-0 p-0 m-0 flex flex-col rounded-none z-[100] overflow-hidden">
          <DialogTitle className="sr-only">Preview do Celular</DialogTitle>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setShowMobilePreview(false)}
            className="absolute top-4 right-4 z-[999] bg-black/40 text-white hover:bg-black/60 backdrop-blur-md"
          >
            <X className="h-6 w-6" />
          </Button>

          <div className="w-full h-full overflow-hidden">
            <PhoneMockup
              profile={profile}
              theme={theme}
              socials={socials}
              links={links}
              activeTab={activeTab}
              proSiteConfig={proSiteConfig}
              isFullScreen={true}
            />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
