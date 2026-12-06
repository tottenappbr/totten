"use client";

import { useMemo, useState } from "react";
import {
  type MasterClinicItem,
  sendMasterEmailToClinics,
} from "@/app/actions/master";
import {
  MASTER_EMAIL_TEMPLATES,
  type MasterEmailTemplateId,
} from "@/lib/master-email-templates";
import { OFFICIAL_PLANS, formatSubscriptionStatus } from "@/lib/plans";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Eye, Loader2, Mail, Search, Send, Users } from "lucide-react";
import { toast } from "sonner";

type AudienceSegment =
  | "OVERDUE"
  | "CANCELLED"
  | "TRIAL"
  | "ACTIVE"
  | "ALL"
  | "MANUAL";

interface MasterEmailCenterProps {
  clinics: MasterClinicItem[];
}

function resolveVars(text: string, clinic?: MasterClinicItem): string {
  const nome =
    clinic?.responsible_display_name ||
    clinic?.responsible_first_name ||
    clinic?.responsible_name ||
    "Maria";
  const empresa = clinic?.name || "Clínica Exemplo";
  return text
    .replace(/\{\{\s*nome\s*\}\}/gi, nome)
    .replace(/\{\{\s*empresa\s*\}\}/gi, empresa);
}

export function MasterEmailCenter({ clinics }: MasterEmailCenterProps) {
  const [audience, setAudience] = useState<AudienceSegment>("OVERDUE");
  const [manualSearch, setManualSearch] = useState("");
  const [manualIds, setManualIds] = useState<string[]>([]);
  const [templateId, setTemplateId] = useState<MasterEmailTemplateId>("overdue_reminder");
  const [subject, setSubject] = useState(MASTER_EMAIL_TEMPLATES[0].subject);
  const [body, setBody] = useState(MASTER_EMAIL_TEMPLATES[0].body);
  const [ctaLabel, setCtaLabel] = useState(MASTER_EMAIL_TEMPLATES[0].ctaLabel);
  const [ctaUrl, setCtaUrl] = useState(MASTER_EMAIL_TEMPLATES[0].ctaUrl);
  const [sending, setSending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const matchedClinics = useMemo(() => {
    switch (audience) {
      case "OVERDUE":
        return clinics.filter(
          (c) =>
            c.is_overdue ||
            c.subscription_status === "PAST_DUE" ||
            c.subscription_status === "SUSPENDED",
        );
      case "CANCELLED":
        return clinics.filter((c) => c.subscription_status === "CANCELLED");
      case "TRIAL":
        return clinics.filter((c) => c.subscription_status === "TRIAL");
      case "ACTIVE":
        return clinics.filter(
          (c) => c.subscription_status === "ACTIVE" && !c.is_overdue,
        );
      case "ALL":
        return clinics;
      case "MANUAL":
        return clinics.filter((c) => manualIds.includes(c.id));
      default:
        return [];
    }
  }, [audience, clinics, manualIds]);

  const validRecipients = useMemo(() => {
    const seen = new Set<string>();
    const list: { clinic: MasterClinicItem; email: string }[] = [];
    for (const c of matchedClinics) {
      const email = (c.email_admin || c.owner?.email || "").trim();
      if (!email || !email.includes("@")) continue;
      const lower = email.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      list.push({ clinic: c, email });
    }
    return list;
  }, [matchedClinics]);

  const manualFilteredClinics = useMemo(() => {
    const q = manualSearch.toLowerCase().trim();
    if (!q) return clinics;
    return clinics.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.responsible_name.toLowerCase().includes(q) ||
        c.email_admin.toLowerCase().includes(q),
    );
  }, [clinics, manualSearch]);

  const toggleManualClinic = (id: string) => {
    setManualIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSelectTemplate = (nextId: MasterEmailTemplateId) => {
    setTemplateId(nextId);
    const tpl = MASTER_EMAIL_TEMPLATES.find((t) => t.id === nextId);
    if (!tpl) return;
    setSubject(tpl.subject);
    setBody(tpl.body);
    setCtaLabel(tpl.ctaLabel);
    setCtaUrl(tpl.ctaUrl);
  };

  const insertVariable = (token: string) => {
    setBody(
      (prev) =>
        `${prev}${prev && !prev.endsWith(" ") && !prev.endsWith("\n") ? " " : ""}${token}`,
    );
  };

  const executeSend = async () => {
    if (validRecipients.length === 0) {
      toast.error("Nenhum destinatário com e-mail válido selecionado.");
      return;
    }
    if (!subject.trim() || !body.trim()) {
      toast.error("Preencha o assunto e a mensagem antes de enviar.");
      return;
    }

    setSending(true);
    try {
      const res = await sendMasterEmailToClinics({
        organizationIds: validRecipients.map((r) => r.clinic.id),
        subject: subject.trim(),
        body: body.trim(),
        ctaLabel: ctaLabel.trim() || undefined,
        ctaUrl: ctaUrl.trim() || undefined,
      });

      if (res.success) {
        toast.success(res.message || "E-mails enviados com sucesso!");
        setConfirmOpen(false);
      } else {
        toast.error(res.error || "Não foi possível enviar os e-mails.");
      }
    } catch {
      toast.error("Erro inesperado ao disparar e-mails.");
    } finally {
      setSending(false);
    }
  };

  const handlePrimarySendClick = (e: React.FormEvent) => {
    e.preventDefault();
    if (validRecipients.length === 0) {
      toast.error("Nenhum destinatário com e-mail válido neste público.");
      return;
    }
    if (!subject.trim() || !body.trim()) {
      toast.error("Preencha o assunto e a mensagem.");
      return;
    }
    if (validRecipients.length > 1) {
      setConfirmOpen(true);
      return;
    }
    void executeSend();
  };

  const sampleClinic = validRecipients[0]?.clinic ?? matchedClinics[0] ?? clinics[0];
  const previewSubject = resolveVars(subject, sampleClinic);
  const previewBody = resolveVars(body, sampleClinic);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 w-full">
      {/* Coluna Esquerda: Público + Composer */}
      <form
        onSubmit={handlePrimarySendClick}
        className="xl:col-span-7 flex flex-col gap-5"
      >
        {/* Bloco 1: Público-Alvo */}
        <div className="p-5 sm:p-6 rounded-2xl border border-border/60 bg-card/60 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/40 pb-3">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold text-foreground">
                1. Público-alvo da campanha / aviso
              </h3>
            </div>
            <Badge variant="outline" className="text-xs w-fit">
              {validRecipients.length}{" "}
              {validRecipients.length === 1
                ? "destinatário válido"
                : "destinatários válidos"}
            </Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-foreground">
                Filtrar público
              </label>
              <Select
                value={audience}
                onValueChange={(val) => setAudience(val as AudienceSegment)}
              >
                <SelectTrigger className="h-10 rounded-xl text-xs bg-background">
                  <SelectValue placeholder="Escolha os destinatários" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="OVERDUE">
                    Inadimplentes / Pendentes
                  </SelectItem>
                  <SelectItem value="CANCELLED">Assinaturas Canceladas</SelectItem>
                  <SelectItem value="TRIAL">Em Período de Teste (Trial)</SelectItem>
                  <SelectItem value="ACTIVE">Clientes Ativos em dia</SelectItem>
                  <SelectItem value="ALL">Todos os Clientes</SelectItem>
                  <SelectItem value="MANUAL">Selecionar manualmente</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-foreground">
                Modelo pronto
              </label>
              <Select
                value={templateId}
                onValueChange={(val) =>
                  handleSelectTemplate(val as MasterEmailTemplateId)
                }
              >
                <SelectTrigger className="h-10 rounded-xl text-xs bg-background">
                  <SelectValue placeholder="Modelo de mensagem" />
                </SelectTrigger>
                <SelectContent>
                  {MASTER_EMAIL_TEMPLATES.map((tpl) => (
                    <SelectItem key={tpl.id} value={tpl.id}>
                      {tpl.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {audience === "MANUAL" ? (
            <div className="flex flex-col gap-2.5 pt-1">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={manualSearch}
                  onChange={(e) => setManualSearch(e.target.value)}
                  placeholder="Filtrar empresas para marcar..."
                  className="pl-8 h-9 rounded-xl text-xs bg-background"
                />
              </div>
              <div className="max-h-52 overflow-y-auto rounded-xl border border-border/50 divide-y divide-border/40 bg-background/60">
                {manualFilteredClinics.length === 0 ? (
                  <p className="text-xs text-muted-foreground p-4 text-center">
                    Nenhuma clínica encontrada.
                  </p>
                ) : (
                  manualFilteredClinics.map((c) => {
                    const checked = manualIds.includes(c.id);
                    const email = c.email_admin || c.owner?.email || "";
                    const st = formatSubscriptionStatus(
                      c.subscription_status,
                      c.trial_days_left,
                      c.current_period_end,
                    );
                    return (
                      <label
                        key={c.id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-muted/40 cursor-pointer text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleManualClinic(c.id)}
                          />
                          <div className="flex flex-col min-w-0">
                            <span className="font-medium text-foreground truncate">
                              {c.name}
                            </span>
                            <span className="text-[11px] text-muted-foreground truncate">
                              {email || "Sem e-mail"}
                            </span>
                          </div>
                        </div>
                        <Badge
                          variant="outline"
                          className={`${st.badgeClass} text-[10px] shrink-0`}
                        >
                          {OFFICIAL_PLANS[c.plan]?.shortName} · {st.label}
                        </Badge>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border/50 bg-muted/20 p-3 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {validRecipients.length === 0 ? (
                <span className="text-xs text-muted-foreground">
                  Nenhuma clínica encontrada neste segmento.
                </span>
              ) : (
                validRecipients.map(({ clinic, email }) => (
                  <Badge
                    key={clinic.id}
                    variant="secondary"
                    className="text-[11px] font-normal py-0.5 px-2"
                    title={email}
                  >
                    {clinic.name}
                  </Badge>
                ))
              )}
            </div>
          )}
        </div>

        {/* Bloco 2: Conteúdo do E-mail */}
        <div className="p-5 sm:p-6 rounded-2xl border border-border/60 bg-card/60 flex flex-col gap-4">
          <div className="flex items-center gap-2 border-b border-border/40 pb-3">
            <Mail className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold text-foreground">
              2. Conteúdo da mensagem
            </h3>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-foreground">
              Assunto do e-mail *
            </label>
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ex: Novidades no Totten para {{empresa}}"
              className="h-10 rounded-xl text-xs sm:text-sm bg-background"
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-foreground">
                Corpo do e-mail *
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">
                  Variáveis:
                </span>
                <Badge
                  variant="outline"
                  onClick={() => insertVariable("{{nome}}")}
                  className="text-[11px] cursor-pointer hover:bg-muted font-normal"
                >
                  + {"{{nome}}"}
                </Badge>
                <Badge
                  variant="outline"
                  onClick={() => insertVariable("{{empresa}}")}
                  className="text-[11px] cursor-pointer hover:bg-muted font-normal"
                >
                  + {"{{empresa}}"}
                </Badge>
              </div>
            </div>
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={8}
              placeholder="Escreva sua mensagem para as clínicas..."
              className="rounded-xl text-xs sm:text-sm leading-relaxed bg-background"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-foreground">
                Texto do botão (opcional)
              </label>
              <Input
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                placeholder="Ex: Regularizar assinatura"
                className="h-9 rounded-xl text-xs bg-background"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-foreground">
                  Link do botão (opcional)
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCtaUrl("/admin/plan")}
                    className="text-[10px] text-primary hover:underline cursor-pointer"
                  >
                    /admin/plan
                  </button>
                  <span className="text-[10px] text-muted-foreground">·</span>
                  <button
                    type="button"
                    onClick={() => setCtaUrl("/admin/agenda")}
                    className="text-[10px] text-primary hover:underline cursor-pointer"
                  >
                    /admin/agenda
                  </button>
                </div>
              </div>
              <Input
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                placeholder="Ex: /admin/plan"
                className="h-9 rounded-xl text-xs bg-background"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/40">
            <span className="text-xs text-muted-foreground">
              Remetente oficial: <strong className="text-foreground">noreply@totten.com.br</strong>
            </span>
            <Button
              type="submit"
              disabled={sending || validRecipients.length === 0}
              className="rounded-xl text-xs h-10 px-5 gap-2 cursor-pointer"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Enviar para {validRecipients.length}{" "}
              {validRecipients.length === 1 ? "clínica" : "clínicas"}
            </Button>
          </div>
        </div>
      </form>

      {/* Coluna Direita: Pré-visualização em Tempo Real */}
      <div className="xl:col-span-5 flex flex-col gap-4">
        <div className="p-5 sm:p-6 rounded-2xl border border-border/60 bg-card/60 flex flex-col gap-4 sticky top-4">
          <div className="flex items-center justify-between border-b border-border/40 pb-3">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold text-foreground">
                Pré-visualização
              </h3>
            </div>
            {sampleClinic && (
              <span className="text-[11px] text-muted-foreground truncate max-w-44">
                Simulando: {sampleClinic.name}
              </span>
            )}
          </div>

          <div className="rounded-xl border border-border/50 bg-muted/20 p-4 flex flex-col gap-3">
            <div className="text-xs text-muted-foreground flex flex-col gap-1 border-b border-border/40 pb-2.5">
              <div>
                <span className="font-medium text-foreground">De: </span>
                Totten &lt;noreply@totten.com.br&gt;
              </div>
              <div>
                <span className="font-medium text-foreground">Assunto: </span>
                {previewSubject || "(Sem assunto)"}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 dark:border-border bg-white dark:bg-card p-5 flex flex-col gap-3 shadow-xs">
              <div className="text-base font-bold tracking-tight text-foreground border-b border-border/40 pb-2.5">
                Totten
              </div>
              <div className="text-xs sm:text-sm text-foreground/90 whitespace-pre-line leading-relaxed">
                {previewBody || "(Escreva a mensagem ao lado para visualizar...)"}
              </div>
              {ctaLabel.trim() && ctaUrl.trim() && (
                <div className="pt-2">
                  <span className="inline-block rounded-lg bg-zinc-900 text-white dark:bg-primary dark:text-primary-foreground px-4 py-2 text-xs font-semibold">
                    {ctaLabel}
                  </span>
                </div>
              )}
              <div className="pt-3 mt-2 border-t border-border/40 text-[11px] text-muted-foreground">
                Enviado pela equipe Totten · totten.com.br
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmação para envio em lote */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Confirmar envio para {validRecipients.length} clínicas?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Cada clínica receberá o e-mail personalizado com os dados dela ({"{{nome}}"} e{" "}
              {"{{empresa}}"}) enviado por <strong>noreply@totten.com.br</strong>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={sending}
              onClick={(e) => {
                e.preventDefault();
                void executeSend();
              }}
              className="rounded-xl"
            >
              {sending ? "Enviando..." : "Confirmar e enviar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
