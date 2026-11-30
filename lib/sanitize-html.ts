const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "ul",
  "ol",
  "li",
  "a",
  "div",
]);

/**
 * Sanitiza HTML gerado pelo editor rich-text de pós-agendamento,
 * mantendo apenas tags de formatação simples e links seguros.
 */
export function sanitizeBookingHtml(rawHtml?: string | null): string {
  if (!rawHtml || typeof rawHtml !== "string") return "";

  let html = rawHtml
    // Remove blocos perigosos por completo
    .replace(/<(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|style|iframe|object|embed|svg|math)[^>]*\/?>/gi, "")
    // Remove handlers inline (onclick, onerror, etc.)
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  html = html.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (full, tagName, attrs) => {
    const tag = String(tagName).toLowerCase();
    const isClosing = full.startsWith("</");

    if (!ALLOWED_TAGS.has(tag)) {
      return "";
    }

    if (isClosing) {
      return `</${tag}>`;
    }

    if (tag === "br") {
      return "<br />";
    }

    if (tag === "a") {
      const hrefMatch = String(attrs).match(
        /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i,
      );
      const rawHref = (hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || "").trim();
      const safeHref =
        /^(https?:\/\/|mailto:)/i.test(rawHref) ? rawHref.replace(/"/g, "&quot;") : "";
      if (!safeHref) return "<a>";
      return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" class="underline font-medium text-primary">`;
    }

    return `<${tag}>`;
  });

  return html.trim();
}
