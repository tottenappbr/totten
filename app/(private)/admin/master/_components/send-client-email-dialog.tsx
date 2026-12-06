"use client";

import { useEffect, useState } from "react";
import {
  type MasterClinicItem,
  sendMasterEmailToClinics,
} from "@/app/actions/master";
import {
  MASTER_EMAIL_TEMPLATES,
  type MasterEmailTemplateId,
} from "@/lib/master-email-templates";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Eye, Loader2, Mail, Pencil, Send } from "lucide-react";
import { toast } from "sonner";

interface SendClientEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clinic: MasterClinicItem;
  defaultTemplateId?: MasterEmailTemplateId;
}

function resolvePreviewVariables(text: string, clinic: MasterClinicItem): string {
  const nome =
    clinic.responsible_display_name ||
    clinic.responsible_first_name ||
    clinic.responsible_name ||
    "parceiro(a)";
  const empresa = clinic.name || "sua clínica";
  return text
    .replace(/\{\{\s*nome\s*\}\}/gi, nome)
    .replace(/\{\{\s*empresa\s*\}\}/gi, empresa);
}

export function SendClientEmailDialog({
  open,
  onOpenChange,
  clinic,
  defaultTemplateId = "overdue_reminder",
}: SendClientEmailDialogProps) {
  const [templateId, setTemplateId] = useState<MasterEmailTemplateId>(defaultTemplateId);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaUrl, setCtaUrl] = useState("");
  const [previewMode, setPreviewMode] = useState(false);
  const [sending, setSending] = useState(false);

  const recipientEmail = clinic.email_admin || clinic.owner?.email || "";

  useEffect(() => {
    if (!open) return;
    const tpl =
      MASTER_EMAIL_TEMPLATES.find((t) => t.id === defaultTemplateId) ??
      MASTER_EMAIL_TEMPLATES[0];
    setTemplateId(tpl.id);
    setSubject(tpl.subject);
    setBody(tpl.body);
    setCtaLabel(tpl.ctaLabel);
    setCtaUrl(tpl.ctaUrl);
    setPreviewMode(false);
  }, [open, defaultTemplateId, clinic.id]);

  const handleTemplateChange = (nextId: MasterEmailTemplateId) => {
    setTemplateId(nextId);
    const tpl = MASTER_EMAIL_TEMPLATES.find((t) => t.id === nextId);
    if (!tpl) return;
    setSubject(tpl.subject);
    setBody(tpl.body);
    setCtaLabel(tpl.ctaLabel);
    setCtaUrl(tpl.ctaUrl);
  };

  const insertVariable = (token: string) => {
    setBody((prev) => `${prev}${prev && !prev.endsWith(" ") && !prev.endsWith("\n") ? " " : ""}${token}`);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientEmail) {
      toast.error("Esta clínica não possui um e-mail cadastrado.");
      return;
    }
    if (!subject.trim() || !body.trim()) {
      toast.error("Preencha o assunto e a mensagem do e-mail.");
      return;
    }

    setSending(true);
    try {
      const res = await sendMasterEmailToClinics({
        organizationIds: [clinic.id],
        subject: subject.trim(),
        body: body.trim(),
        ctaLabel: ctaLabel.trim() || undefined,
        ctaUrl: ctaUrl.trim() || undefined,
      });

      if (res.success) {
        toast.success(res.message || `E-mail enviado para ${recipientEmail}!`);
        onOpenChange(false);
      } else {
        toast.error(res.error || "Não foi possível enviar o e-mail.");
      }
    } catch {
      toast.error("Erro inesperado ao enviar e-mail.");
    } finally {
      setSending(false);
    }
  };

  const previewSubject = resolvePreviewVariables(subject, clinic);
  const previewBody = resolvePreviewVariables(body, clinic);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl rounded-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Mail className="h-4 w-4 text-primary" />
            Enviar e-mail para {clinic.name}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Destinatário:{" "}
            <span className="font-medium text-foreground">
              {recipientEmail || "E-mail não cadastrado"}
            </span>
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSend} className="flex flex-col gap-4 mt-1">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex-1 flex flex-col gap-1.5">
              <label className="text-xs font-medium text-foreground">
                Modelo pronto
              </label>
              <Select
                value={templateId}
                onValueChange={(val) => handleTemplateChange(val as MasterEmailTemplateId)}
              >
                <SelectTrigger className="h-9 rounded-xl text-xs">
                  <SelectValue placeholder="Escolha um modelo" />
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

            <div className="flex items-end gap-1.5 pt-4 sm:pt-5">
              <Button
                type="button"
                size="sm"
                variant={previewMode ? "outline" : "secondary"}
                onClick={() => setPreviewMode(false)}
                className="h-9 rounded-xl text-xs gap-1.5 cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" />
                Editar
              </Button>
              <Button
                type="button"
                size="sm"
                variant={previewMode ? "secondary" : "outline"}
                onClick={() => setPreviewMode(true)}
                className="h-9 rounded-xl text-xs gap-1.5 cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
                Pré-visualizar
              </Button>
            </div>
          </div>

          {previewMode ? (
            <div className="rounded-xl border border-border/70 bg-muted/20 p-4 flex flex-col gap-3">
              <div className="text-xs text-muted-foreground border-b border-border/50 pb-2">
                <span className="font-medium text-foreground">Assunto: </span>
                {previewSubject || "(Sem assunto)"}
              </div>
              <div className="rounded-xl border border-zinc-200 dark:border-border bg-white dark:bg-card p-5 flex flex-col gap-3 shadow-xs">
                <div className="text-sm font-bold tracking-tight text-foreground border-b border-border/40 pb-2">
                  Totten
                </div>
                <div className="text-xs sm:text-sm text-foreground/90 whitespace-pre-line leading-relaxed">
                  {previewBody || "(Mensagem vazia)"}
                </div>
                {ctaLabel.trim() && ctaUrl.trim() && (
                  <div className="pt-2">
                    <span className="inline-block rounded-lg bg-zinc-900 text-white dark:bg-primary dark:text-primary-foreground px-4 py-2 text-xs font-semibold">
                      {ctaLabel}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-foreground">
                  Assunto *
                </label>
                <Input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Ex: Aviso sobre a assinatura de {{empresa}}"
                  className="h-9 rounded-xl text-xs"
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-foreground">
                    Mensagem *
                  </label>
                  <div className="flex items-center gap-1.5">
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
                  rows={7}
                  placeholder="Escreva sua mensagem..."
                  className="rounded-xl text-xs leading-relaxed"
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
                    className="h-9 rounded-xl text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Link do botão (opcional)
                  </label>
                  <Input
                    value={ctaUrl}
                    onChange={(e) => setCtaUrl(e.target.value)}
                    placeholder="Ex: /admin/plan"
                    className="h-9 rounded-xl text-xs"
                  />
                </div>
              </div>
            </>
          )}

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="rounded-xl text-xs h-9 cursor-pointer"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={sending || !recipientEmail}
              className="rounded-xl text-xs h-9 gap-1.5 cursor-pointer"
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Enviar e-mail
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
