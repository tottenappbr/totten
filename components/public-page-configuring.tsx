import Link from "next/link";
import { Clock } from "lucide-react";

interface PublicPageConfiguringProps {
  clinicName: string;
  title: string;
  description: string;
  whatsappPhone?: string | null;
  clientPortalHref?: string;
}

function buildWhatsappHref(phone?: string | null): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }
  return `https://wa.me/${digits}`;
}

export function PublicPageConfiguring({
  clinicName,
  title,
  description,
  whatsappPhone,
  clientPortalHref,
}: PublicPageConfiguringProps) {
  const whatsappHref = buildWhatsappHref(whatsappPhone);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-900 p-6">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm text-center space-y-5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
          <Clock className="h-7 w-7" />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {clinicName}
          </p>
          <h1 className="text-xl font-bold text-slate-900">{title}</h1>
          <p className="text-sm text-slate-600 leading-relaxed">{description}</p>
        </div>

        {(whatsappHref || clientPortalHref) && (
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2 justify-center">
            {whatsappHref && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors"
              >
                Falar no WhatsApp
              </a>
            )}
            {clientPortalHref && (
              <Link
                href={clientPortalHref}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Área do Cliente
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
