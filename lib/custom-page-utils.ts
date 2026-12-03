export interface CustomPageFontOption {
  id: string;
  name: string;
  value: string;
}

export const CUSTOM_PAGE_FONTS: CustomPageFontOption[] = [
  { id: "font-sans", name: "Inter (Padrão)", value: "Inter, sans-serif" },
  { id: "philosopher", name: "Philosopher", value: "Philosopher, serif" },
  { id: "sora", name: "Sora", value: "Sora, sans-serif" },
  { id: "notosans", name: "Noto Sans", value: "'Noto Sans', sans-serif" },
  { id: "epilogue", name: "Epilogue", value: "Epilogue, sans-serif" },
  { id: "oxanium", name: "Oxanium", value: "Oxanium, cursive" },
  { id: "roboto", name: "Roboto", value: "Roboto, sans-serif" },
  { id: "lora", name: "Lora", value: "Lora, serif" },
];

export const DEFAULT_FONT_FAMILY = "Inter, sans-serif";

const PUBLIC_SLUG_REGEX = /^[a-z0-9-]+$/;

/**
 * Valida se o slug possui formato permitido antes de consultar o banco.
 */
export function isValidPublicSlug(slug?: string | null): slug is string {
  return (
    typeof slug === "string" &&
    slug.length > 0 &&
    slug.length <= 100 &&
    PUBLIC_SLUG_REGEX.test(slug)
  );
}

/**
 * Normaliza valores legados de fonte (ex: "Inter", "Noto Sans") para o valor completo usado pelo Select.
 */
export function normalizeFontFamily(value?: string | null): string {
  if (!value || !value.trim()) {
    return DEFAULT_FONT_FAMILY;
  }

  const trimmed = value.trim();
  const exact = CUSTOM_PAGE_FONTS.find((f) => f.value === trimmed);
  if (exact) return exact.value;

  const lower = trimmed.toLowerCase();
  const matched = CUSTOM_PAGE_FONTS.find((f) => {
    const firstFamily = f.value.split(",")[0].replace(/['"]/g, "").trim().toLowerCase();
    const cleanName = f.name.replace(/\s*\(padrão\)/i, "").trim().toLowerCase();
    return (
      lower === firstFamily ||
      lower === cleanName ||
      lower.startsWith(firstFamily)
    );
  });

  return matched ? matched.value : DEFAULT_FONT_FAMILY;
}

/**
 * Remove prefixos http:// ou https:// repetidos do início de uma URL digitada/colada.
 */
export function stripHttpProtocol(value: string): string {
  return value.trimStart().replace(/^(https?:\/\/)+/i, "");
}

/**
 * Limpa prefixos completos de redes sociais ou URLs coladas no campo de identificador.
 */
export function stripSocialHandle(
  platform: "instagram" | "facebook" | "youtube" | "website",
  value: string,
): string {
  const trimmed = value.trimStart();
  if (!trimmed) return "";

  if (platform === "website") {
    return stripHttpProtocol(trimmed);
  }

  if (platform === "instagram") {
    return trimmed
      .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "")
      .replace(/^[@/]+/, "")
      .replace(/\/+$/, "");
  }

  if (platform === "facebook") {
    return trimmed
      .replace(/^(https?:\/\/)?(www\.)?(fb\.com|facebook\.com)\//i, "")
      .replace(/^\/+/, "")
      .replace(/\/+$/, "");
  }

  if (platform === "youtube") {
    return trimmed
      .replace(/^(https?:\/\/)?(www\.)?youtube\.com\//i, "")
      .replace(/^[@/]+/, "")
      .replace(/\/+$/, "");
  }

  return trimmed;
}

/**
 * Garante exatamente um protocolo (https:// por padrão ou http:// se informado uma vez) ao persistir ou abrir uma URL externa.
 */
export function normalizeExternalUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";

  const hadHttp = /^http:\/\//i.test(trimmed) && !/^https?:\/\/https?:\/\//i.test(trimmed);
  const withoutProtocol = stripHttpProtocol(trimmed);
  if (!withoutProtocol) return "";

  return hadHttp ? `http://${withoutProtocol}` : `https://${withoutProtocol}`;
}

/**
 * Normaliza links completos (como Google Maps) removendo protocolos duplicados acidentais.
 */
export function normalizeFullUrlInput(value: string): string {
  const trimmed = value.trimStart();
  if (!trimmed) return "";
  if (/^(https?:\/\/){2,}/i.test(trimmed)) {
    return `https://${stripHttpProtocol(trimmed)}`;
  }
  return trimmed;
}

export function isPendingDataUrl(value?: string | null): boolean {
  return typeof value === "string" && value.startsWith("data:image/");
}

export function hasValidBioLinks(links?: any[] | null): boolean {
  if (!Array.isArray(links) || links.length === 0) return false;
  return links.some((l: any) => {
    const isSystem =
      l?.type === "system-site" ||
      l?.type === "system-booking" ||
      l?.id === "system-site" ||
      l?.id === "system-booking";
    if (isSystem) {
      return Boolean(l?.title?.trim());
    }
    return Boolean(l?.title?.trim() && stripHttpProtocol(String(l?.url || "")).trim());
  });
}

export function hasValidProSite(
  proSiteConfig: any,
  savedBannerImage?: string | null,
): boolean {
  const hasHeadline = Boolean(proSiteConfig?.presentation?.headline?.trim());
  const candidates = [
    proSiteConfig?.presentation?.proHeroImages?.[0],
    proSiteConfig?.presentation?.proHeroImage,
    proSiteConfig?.presentation?.heroImage,
    savedBannerImage,
  ];
  const hasSavedImage = candidates.some(
    (img) => typeof img === "string" && img.trim().length > 0 && !isPendingDataUrl(img),
  );
  return hasHeadline && hasSavedImage;
}

export interface CustomPagePrerequisites {
  activeServicesCount: number;
  onlineServicesCount: number;
  onlinePackagesCount: number;
  activeProfessionalsCount: number;
  hasOpenSchedule: boolean;
  bookingSettings: {
    showPackages: boolean;
    requirePrepayment: boolean;
    pixPaymentType: string;
    hasPixKey: boolean;
    hasMercadoPago: boolean;
  };
}
