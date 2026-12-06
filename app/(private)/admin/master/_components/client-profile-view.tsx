// app/(private)/admin/master/_components/client-profile-view.tsx
"use client";

import { useState, useEffect } from "react";
import {
  type MasterClinicItem,
  toggleClinicExcludeFromReports,
  updateClientPassword,
  updateClientDetails,
} from "@/app/actions/master";
import {
  OFFICIAL_PLANS,
  computeDueStatus,
  formatSubscriptionStatus,
  type OfficialPlan,
} from "@/lib/plans";
import { cn, formatDocument, formatPhone } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Loader2,
} from "lucide-react";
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
import { toast } from "sonner";
import Link from "next/link";
import { SendClientEmailDialog } from "./send-client-email-dialog";
import type { MasterEmailTemplateId } from "@/lib/master-email-templates";

interface ClientProfileViewProps {
  clinic: MasterClinicItem;
  onBack: () => void;
  onUpdateClinic: (updated: MasterClinicItem) => void;
  onVerifyEmail: (adminId: string, clinicId: string) => Promise<void>;
  onResendEmail: (adminId: string) => Promise<void>;
  onExtendTrial: (organizationId: string) => Promise<void>;
  onActivateClient: (organizationId: string, days?: number) => Promise<void>;
  onCancelClient: (organizationId: string) => Promise<void>;
  loadingActionId: string | null;
}

export function ClientProfileView({
  clinic,
  onBack,
  onUpdateClinic,
  onVerifyEmail,
  onResendEmail,
  onExtendTrial,
  onActivateClient,
  onCancelClient,
  loadingActionId,
}: ClientProfileViewProps) {
  // Controle de colapso do formulário de edição cadastral
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [togglingReportFlag, setTogglingReportFlag] = useState(false);
  const [emailDefaultTemplate, setEmailDefaultTemplate] =
    useState<MasterEmailTemplateId>("overdue_reminder");

  // Formatar data para o input date (YYYY-MM-DD)
  const initialDateStr = clinic.current_period_end
    ? new Date(clinic.current_period_end).toISOString().split("T")[0]
    : "";

  // Estado para formulário de edição cadastral
  const [formData, setFormData] = useState({
    name: clinic.name || "",
    trade_name: clinic.trade_name || "",
    document: clinic.document || "",
    responsible_name: clinic.responsible_name || "",
    responsible_display_name: clinic.responsible_display_name || "",
    email_admin: clinic.email_admin || "",
    phone_whatsapp: clinic.phone_whatsapp || "",
    phone_landline: clinic.phone_landline || "",
    address: clinic.address || "",
    plan: clinic.plan || "BASIC",
    subscription_status: clinic.subscription_status || "ACTIVE",
    current_period_end: initialDateStr,
  });

  const [savingDetails, setSavingDetails] = useState(false);

  // Sincroniza formulário caso os dados da clínica sejam atualizados externamente (ex: ativação em 1 clique)
  useEffect(() => {
    setFormData((prev) => ({
      ...prev,
      name: clinic.name || "",
      trade_name: clinic.trade_name || "",
      document: clinic.document || "",
      responsible_name: clinic.responsible_name || "",
      responsible_display_name: clinic.responsible_display_name || "",
      email_admin: clinic.email_admin || "",
      phone_whatsapp: clinic.phone_whatsapp || "",
      phone_landline: clinic.phone_landline || "",
      address: clinic.address || "",
      plan: clinic.plan || "BASIC",
      subscription_status: clinic.subscription_status || "ACTIVE",
      current_period_end: clinic.current_period_end
        ? new Date(clinic.current_period_end).toISOString().split("T")[0]
        : "",
    }));
  }, [clinic.subscription_status, clinic.current_period_end, clinic.plan, clinic.name]);

  // Estado para redefinição de senha
  const [newPassword, setNewPassword] = useState("");
  const [updatingPassword, setUpdatingPassword] = useState(false);

  // Link do WhatsApp oficial
  const getWhatsAppLink = (number: string, businessName: string, responsibleName: string) => {
    if (!number) return null;
    const clean = number.replace(/\D/g, "");
    if (!clean) return null;
    const phoneWithCountry = clean.startsWith("55") ? clean : `55${clean}`;
    const text = encodeURIComponent(
      `Olá ${responsibleName || "parceiro"}! Aqui é o suporte oficial do Totten sobre a conta de ${businessName}. Estamos à disposição para ajudar.`
    );
    return `https://wa.me/${phoneWithCountry}?text=${text}`;
  };

  const wppLink = getWhatsAppLink(formData.phone_whatsapp, formData.name, formData.responsible_name);
  const isEmailVerified = clinic.owner?.email_verified === true;
  const statusInfo = formatSubscriptionStatus(
    clinic.subscription_status,
    clinic.trial_days_left,
    clinic.current_period_end
  );

  const isSubscriptionActive = clinic.subscription_status === "ACTIVE";
  const isTrial = clinic.subscription_status === "TRIAL";
  const isTrialExpired = isTrial && (clinic.trial_days_left === null || clinic.trial_days_left <= 0);
  const isGraceExpired = clinic.is_overdue && (clinic.grace_days_left ?? 0) === 0;
  const isBlockedOrInactive =
    (!isSubscriptionActive && (!isTrial || isTrialExpired)) || isGraceExpired;

  const defaultEmailTemplateForClinic: MasterEmailTemplateId =
    clinic.subscription_status === "SUSPENDED" || clinic.subscription_status === "CANCELLED"
      ? "account_suspended"
      : clinic.is_overdue || clinic.subscription_status === "PAST_DUE"
        ? "overdue_reminder"
        : isTrial
          ? "trial_ending"
          : "custom";

  const openEmailDialog = (tplId: MasterEmailTemplateId = defaultEmailTemplateForClinic) => {
    setEmailDefaultTemplate(tplId);
    setEmailDialogOpen(true);
  };

  const handleToggleExcludeFromReports = async (includeInReports: boolean) => {
    const exclude = !includeInReports;
    setTogglingReportFlag(true);
    try {
      const res = await toggleClinicExcludeFromReports(clinic.id, exclude);
      if (res.success) {
        toast.success(res.message);
        onUpdateClinic({
          ...clinic,
          exclude_from_reports: exclude,
        });
      } else {
        toast.error(res.error || "Não foi possível atualizar esta configuração.");
      }
    } catch {
      toast.error("Erro inesperado ao atualizar configuração.");
    } finally {
      setTogglingReportFlag(false);
    }
  };

  // Salvar alterações cadastrais
  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      toast.error("O nome da empresa é obrigatório.");
      return;
    }

    setSavingDetails(true);

    try {
      const res = await updateClientDetails(clinic.id, {
        ...formData,
        access_plan_override: null,
        current_period_end: formData.current_period_end
          ? new Date(`${formData.current_period_end}T23:59:59.000Z`).toISOString()
          : null,
      });

      if (res.success) {
        toast.success(res.message);
        const nextPeriodEndIso = formData.current_period_end
          ? new Date(`${formData.current_period_end}T23:59:59.000Z`).toISOString()
          : null;
        const nextDue = computeDueStatus(
          nextPeriodEndIso,
          formData.subscription_status,
          false,
        );
        onUpdateClinic({
          ...clinic,
          name: formData.name.trim(),
          trade_name: formData.trade_name.trim(),
          document: formData.document.trim(),
          responsible_name: formData.responsible_name.trim(),
          responsible_display_name: formData.responsible_display_name.trim(),
          email_admin: formData.email_admin.trim(),
          phone_whatsapp: formData.phone_whatsapp.trim(),
          phone_landline: formData.phone_landline.trim(),
          address: formData.address.trim(),
          plan: formData.plan,
          access_plan_override: null,
          subscription_status: formData.subscription_status,
          is_overdue: nextDue.isOverdue,
          is_expiring_soon: nextDue.isExpiringSoon,
          overdue_days: nextDue.overdueDays,
          grace_days_left: nextDue.graceDaysLeft,
          current_period_end: nextPeriodEndIso,
        });
        setIsEditingDetails(false);
      } else {
        toast.error(res.error || "Erro ao salvar alterações.");
      }
    } catch {
      toast.error("Erro inesperado ao salvar alterações.");
    } finally {
      setSavingDetails(false);
    }
  };

  // Redefinir senha
  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinic.owner?.id) {
      toast.error("Administrador do cliente não localizado.");
      return;
    }

    if (!newPassword || newPassword.length < 6) {
      toast.error("A nova senha deve ter no mínimo 6 caracteres.");
      return;
    }

    setUpdatingPassword(true);
    try {
      const res = await updateClientPassword(clinic.owner.id, newPassword);
      if (res.success) {
        toast.success(res.message);
        setNewPassword("");
      } else {
        toast.error(res.error || "Falha ao alterar senha.");
      }
    } catch {
      toast.error("Erro ao alterar senha do cliente.");
    } finally {
      setUpdatingPassword(false);
    }
  };

  const statusDotColor =
    clinic.subscription_status === "CANCELLED" ||
    clinic.subscription_status === "PAST_DUE" ||
    clinic.subscription_status === "SUSPENDED" ||
    isGraceExpired
      ? "bg-red-500"
      : clinic.is_overdue
        ? "bg-orange-500"
        : isTrial || clinic.is_expiring_soon
          ? "bg-amber-500"
          : "bg-emerald-500";

  return (
    <div className="flex flex-col gap-6 w-full animate-in fade-in duration-300">
      {/* Navegação superior */}
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer group py-1"
        >
          <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
          <span>Voltar para clientes</span>
        </button>

        <span className="text-[11px] text-muted-foreground/70 hidden sm:inline">
          ID: {clinic.id}
        </span>
      </div>

      {/* Hero Header do Cliente */}
      <div className="p-5 sm:p-6 rounded-2xl border border-border/60 bg-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-4 min-w-0">
          <div className="size-12 rounded-2xl bg-muted text-foreground flex items-center justify-center shrink-0 font-semibold text-lg">
            {clinic.name.charAt(0).toUpperCase()}
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="text-xl font-semibold tracking-tight text-foreground truncate">
                {clinic.name}
              </h2>
              {clinic.trade_name && clinic.trade_name !== clinic.name && (
                <span className="text-xs text-muted-foreground truncate">
                  {clinic.trade_name}
                </span>
              )}
            </div>

            {(clinic.responsible_name || clinic.email_admin) && (
              <p className="text-xs text-muted-foreground truncate">
                {[clinic.responsible_name, clinic.email_admin].filter(Boolean).join(" · ")}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs">
              <span className="inline-flex items-center rounded-lg bg-muted/60 px-2.5 py-0.5 font-medium text-foreground">
                {OFFICIAL_PLANS[clinic.plan]?.name || "Plano Básico"}
              </span>

              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <span
                  className={cn("size-2 rounded-full shrink-0", statusDotColor)}
                  aria-hidden="true"
                />
                {statusInfo.label}
              </span>

              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span
                  className={cn(
                    "size-1.5 rounded-full shrink-0",
                    isEmailVerified ? "bg-emerald-500" : "bg-amber-500",
                  )}
                  aria-hidden="true"
                />
                {isEmailVerified ? "E-mail verificado" : "E-mail pendente"}
              </span>

              {clinic.exclude_from_reports && (
                <span className="inline-flex items-center rounded-lg border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Fora dos relatórios
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Links e Contato Direto */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => openEmailDialog(defaultEmailTemplateForClinic)}
            className="rounded-xl text-xs h-9 px-3.5 cursor-pointer"
          >
            Enviar e-mail
          </Button>

          {wppLink && (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="rounded-xl border-emerald-500/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 text-xs h-9 px-3.5"
            >
              <a href={wppLink} target="_blank" rel="noopener noreferrer">
                WhatsApp
              </a>
            </Button>
          )}

          <Button
            asChild
            variant="outline"
            size="sm"
            className="rounded-xl text-xs h-9 px-3.5"
          >
            <Link href={`/${clinic.slug}`} target="_blank">
              Página pública
            </Link>
          </Button>
        </div>
      </div>

      {/* Card Unificado da Assinatura */}
      <section
        aria-label="Assinatura do cliente"
        className="rounded-2xl border border-border/60 bg-card divide-y divide-border/50 overflow-hidden"
      >
        <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              Plano
            </span>
            <span className="text-base font-semibold text-foreground">
              {OFFICIAL_PLANS[clinic.plan]?.name || "Plano Básico"}
            </span>
            <span className="text-xs text-muted-foreground">
              Plano contratado
            </span>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              Vencimento
            </span>
            <span
              className={cn(
                "text-base font-semibold tabular-nums",
                clinic.is_overdue
                  ? "text-orange-600 dark:text-orange-400"
                  : "text-foreground",
              )}
            >
              {clinic.current_period_end
                ? new Date(clinic.current_period_end).toLocaleDateString("pt-BR", {
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                  timeZone: "UTC",
                })
                : clinic.trial_ends_at
                  ? new Date(clinic.trial_ends_at).toLocaleDateString("pt-BR")
                  : "Não definido"}
            </span>
            <span
              className={cn(
                "text-xs",
                clinic.is_overdue
                  ? "text-orange-700 dark:text-orange-300 font-medium"
                  : "text-muted-foreground",
              )}
            >
              {clinic.is_overdue
                ? `Vencida há ${clinic.overdue_days} ${clinic.overdue_days === 1 ? "dia" : "dias"}${
                    (clinic.grace_days_left ?? 0) > 0
                      ? ` · ${clinic.grace_days_left}d de carência`
                      : " · carência encerrada"
                  }`
                : clinic.days_until_expiration !== null && clinic.days_until_expiration >= 0
                  ? `Expira em ${clinic.days_until_expiration} dias`
                  : clinic.trial_days_left !== null
                    ? `${clinic.trial_days_left} dias de teste`
                    : "Sem data definida"}
            </span>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              Situação
            </span>
            <span className="inline-flex items-center gap-2 text-base font-semibold text-foreground">
              <span
                className={cn("size-2 rounded-full shrink-0", statusDotColor)}
                aria-hidden="true"
              />
              {statusInfo.label}
            </span>
            <span className="text-xs text-muted-foreground">
              {isBlockedOrInactive
                ? "Acesso bloqueado"
                : isSubscriptionActive && clinic.is_overdue
                  ? "Em carência antes do bloqueio"
                  : isSubscriptionActive
                    ? "Acesso liberado"
                    : "Avaliação inicial"}
            </span>
          </div>
        </div>

        {/* Barra de ações da assinatura */}
        <div className="px-5 py-4 sm:px-6 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground leading-relaxed">
            {clinic.subscription_status === "CANCELLED"
              ? "Conta cancelada (login bloqueado, dados 100% preservados)."
              : isGraceExpired || clinic.subscription_status === "PAST_DUE"
                ? `Inadimplente há ${clinic.overdue_days || 1} ${clinic.overdue_days === 1 ? "dia" : "dias"}. Acesso bloqueado até a regularização.`
                : clinic.is_overdue
                  ? `Vencida há ${clinic.overdue_days} ${clinic.overdue_days === 1 ? "dia" : "dias"}. Restam ${clinic.grace_days_left} dia(s) de tolerância.`
                  : clinic.subscription_status === "SUSPENDED"
                    ? "Acesso bloqueado manualmente."
                    : isSubscriptionActive
                      ? clinic.days_until_expiration !== null && clinic.days_until_expiration >= 0
                        ? `Assinatura ativa, válida por mais ${clinic.days_until_expiration} dias.`
                        : "Assinatura ativa e acesso liberado."
                      : clinic.trial_days_left !== null && clinic.trial_days_left > 0
                        ? `${clinic.trial_days_left} dias restantes no período de teste.`
                        : "Período de teste encerrado."}
          </span>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isTrial && (
              <Button
                variant="outline"
                size="sm"
                disabled={loadingActionId === `extend-${clinic.id}`}
                onClick={() => onExtendTrial(clinic.id)}
                className="rounded-xl text-xs h-8 px-3 cursor-pointer"
              >
                {loadingActionId === `extend-${clinic.id}` && (
                  <Loader2 className="h-3 w-3 animate-spin mr-1.5" />
                )}
                +7 dias de teste
              </Button>
            )}

            <Button
              size="sm"
              disabled={loadingActionId === `activate-${clinic.id}`}
              onClick={() => onActivateClient(clinic.id, 30)}
              title={
                isSubscriptionActive
                  ? "Adicionar 30 dias de bonificação na vigência"
                  : "Liberar acesso imediato por 30 dias"
              }
              className="rounded-xl text-xs h-8 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-medium cursor-pointer"
            >
              {loadingActionId === `activate-${clinic.id}` && (
                <Loader2 className="h-3 w-3 animate-spin mr-1.5" />
              )}
              {isSubscriptionActive ? "Bonificar +30 dias" : "Liberar acesso"}
            </Button>

            {clinic.subscription_status !== "CANCELLED" && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={loadingActionId === `cancel-${clinic.id}`}
                onClick={() => setCancelDialogOpen(true)}
                className="rounded-xl text-xs h-8 px-3 text-destructive hover:text-destructive hover:bg-destructive/10 cursor-pointer"
              >
                {loadingActionId === `cancel-${clinic.id}` && (
                  <Loader2 className="h-3 w-3 animate-spin mr-1.5" />
                )}
                Cancelar conta
              </Button>
            )}
          </div>
        </div>

        {/* Controle de contabilização nos relatórios financeiros */}
        <div className="px-5 py-3.5 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-medium text-foreground">
              Contabilizar nos relatórios financeiros
            </span>
            <span className="text-xs text-muted-foreground">
              Desative para contas de teste ou cortesia não entrarem na receita.
            </span>
          </div>
          <Switch
            checked={!clinic.exclude_from_reports}
            disabled={togglingReportFlag}
            onCheckedChange={handleToggleExcludeFromReports}
            aria-label="Contabilizar nos relatórios financeiros"
          />
        </div>
      </section>

      {/* Grid Inferior: Edição + Acesso (Esquerda) e Métricas + Resumo (Direita) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 flex flex-col gap-6">
          {/* Card: Dados Cadastrais (COLAPSADO POR PADRÃO) */}
          <div className="p-5 sm:p-6 rounded-2xl border border-border/60 bg-card flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Dados cadastrais
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Informações da empresa, plano, status e vencimento
                </p>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsEditingDetails(!isEditingDetails)}
                className="rounded-xl text-xs gap-1.5 cursor-pointer h-8 px-3"
              >
                {isEditingDetails ? "Recolher" : "Editar dados"}
                {isEditingDetails ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </Button>
            </div>

            {isEditingDetails && (
              <form
                onSubmit={handleSaveDetails}
                className="flex flex-col gap-4 pt-4 border-t border-border/40 text-xs animate-in fade-in duration-200"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      Nome da empresa *
                    </label>
                    <Input
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="Ex: Serenità Estética"
                      className="h-9 rounded-xl text-xs bg-background"
                      required
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      Nome fantasia
                    </label>
                    <Input
                      value={formData.trade_name}
                      onChange={(e) => setFormData({ ...formData, trade_name: e.target.value })}
                      placeholder="Ex: Serenità LTDA"
                      className="h-9 rounded-xl text-xs bg-background"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      CNPJ ou CPF
                    </label>
                    <Input
                      value={formData.document}
                      onChange={(e) => setFormData({ ...formData, document: e.target.value })}
                      placeholder="00.000.000/0001-00"
                      className="h-9 rounded-xl text-xs bg-background"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      E-mail do administrador
                    </label>
                    <Input
                      type="email"
                      value={formData.email_admin}
                      onChange={(e) => setFormData({ ...formData, email_admin: e.target.value })}
                      placeholder="contato@empresa.com"
                      className="h-9 rounded-xl text-xs bg-background"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      Nome do responsável
                    </label>
                    <Input
                      value={formData.responsible_name}
                      onChange={(e) => setFormData({ ...formData, responsible_name: e.target.value })}
                      placeholder="Ex: Mariana Carla"
                      className="h-9 rounded-xl text-xs bg-background"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      Como prefere ser chamado
                    </label>
                    <Input
                      value={formData.responsible_display_name}
                      onChange={(e) => setFormData({ ...formData, responsible_display_name: e.target.value })}
                      placeholder="Ex: Mari"
                      className="h-9 rounded-xl text-xs bg-background"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      WhatsApp
                    </label>
                    <Input
                      value={formData.phone_whatsapp}
                      onChange={(e) => setFormData({ ...formData, phone_whatsapp: e.target.value })}
                      placeholder="(11) 99999-9999"
                      className="h-9 rounded-xl text-xs bg-background"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      Telefone fixo
                    </label>
                    <Input
                      value={formData.phone_landline}
                      onChange={(e) => setFormData({ ...formData, phone_landline: e.target.value })}
                      placeholder="(11) 3333-3333"
                      className="h-9 rounded-xl text-xs bg-background"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      Plano
                    </label>
                    <Select
                      value={formData.plan}
                      onValueChange={(val) => setFormData({ ...formData, plan: val as OfficialPlan })}
                    >
                      <SelectTrigger className="h-9 rounded-xl text-xs bg-background">
                        <SelectValue placeholder="Selecione o plano" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="BASIC">Plano Básico</SelectItem>
                        <SelectItem value="MEDIUM">Plano Padrão</SelectItem>
                        <SelectItem value="ADVANCED">Plano Avançado</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      Status da assinatura
                    </label>
                    <Select
                      value={formData.subscription_status}
                      onValueChange={(val) => setFormData({ ...formData, subscription_status: val })}
                    >
                      <SelectTrigger className="h-9 rounded-xl text-xs bg-background">
                        <SelectValue placeholder="Selecione o status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ACTIVE">Assinatura ativa</SelectItem>
                        <SelectItem value="TRIAL">Em teste</SelectItem>
                        <SelectItem value="PAST_DUE">Pagamento pendente</SelectItem>
                        <SelectItem value="CANCELLED">Cancelada</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Legenda dos Status */}
                  <div className="sm:col-span-2 rounded-xl border border-border/50 bg-muted/20 p-3 text-[11px] text-muted-foreground leading-relaxed">
                    <span className="font-semibold text-foreground block mb-1">
                      Como funciona cada status (nenhum status apaga dados da clínica):
                    </span>
                    <ul className="space-y-0.5 list-disc pl-4">
                      <li><strong>Assinatura ativa:</strong> acesso liberado; após o vencimento entra em 3 dias de tolerância com aviso no painel.</li>
                      <li><strong>Em teste:</strong> período de avaliação de 14 dias; bloqueia ao expirar.</li>
                      <li><strong>Pagamento pendente:</strong> aplicada do 4º ao 9º dia de atraso; ao logar, o dono vai direto para Meu Plano regularizar.</li>
                      <li><strong>Cancelada:</strong> aplicada automaticamente no 10º dia de atraso ou manualmente; bloqueia o login orientando contato por e-mail, preservando 100% dos dados.</li>
                    </ul>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      Data de vencimento
                    </label>
                    <Input
                      type="date"
                      value={formData.current_period_end}
                      onChange={(e) => setFormData({ ...formData, current_period_end: e.target.value })}
                      className="h-9 rounded-xl text-xs bg-background"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="font-medium text-foreground">
                      Endereço completo
                    </label>
                    <Input
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      placeholder="Rua, número, cidade - UF"
                      className="h-9 rounded-xl text-xs bg-background"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-3 border-t border-border/40">
                  <Button
                    type="submit"
                    disabled={savingDetails}
                    className="rounded-xl text-xs h-9 px-4 cursor-pointer"
                  >
                    {savingDetails && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    )}
                    Salvar alterações
                  </Button>
                </div>
              </form>
            )}
          </div>

          {/* Card: Acesso e Credenciais */}
          {clinic.owner && (
            <div className="rounded-2xl border border-border/60 bg-card divide-y divide-border/50 overflow-hidden">
              <div className="px-5 py-4 sm:px-6 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">
                  Acesso e credenciais
                </h3>
                <span className="text-xs text-muted-foreground">
                  {clinic.owner.email}
                </span>
              </div>

              {!isEmailVerified && (
                <div className="px-5 py-4 sm:px-6 bg-amber-500/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                      Confirmação de e-mail pendente
                    </span>
                    <span className="text-xs text-amber-700/80 dark:text-amber-300/80">
                      O responsável ainda não confirmou o acesso pelo link enviado.
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      disabled={loadingActionId === `verify-${clinic.owner.id}`}
                      onClick={() => onVerifyEmail(clinic.owner!.id, clinic.id)}
                      className="rounded-xl text-xs bg-emerald-600 hover:bg-emerald-700 text-white h-8 px-3 cursor-pointer"
                    >
                      {loadingActionId === `verify-${clinic.owner.id}` && (
                        <Loader2 className="h-3 w-3 animate-spin mr-1.5" />
                      )}
                      Ativar agora
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={loadingActionId === `resend-${clinic.owner.id}`}
                      onClick={() => onResendEmail(clinic.owner!.id)}
                      className="rounded-xl text-xs h-8 px-3 cursor-pointer"
                    >
                      {loadingActionId === `resend-${clinic.owner.id}` && (
                        <Loader2 className="h-3 w-3 animate-spin mr-1.5" />
                      )}
                      Reenviar link
                    </Button>
                  </div>
                </div>
              )}

              <form
                onSubmit={handleUpdatePassword}
                className="p-5 sm:p-6 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
              >
                <div className="flex-1 flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Redefinir senha do responsável
                  </label>
                  <Input
                    type="text"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Digite uma nova senha (mínimo 6 caracteres)"
                    className="h-9 rounded-xl text-xs bg-background"
                  />
                </div>

                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={updatingPassword || !newPassword || newPassword.length < 6}
                  className="rounded-xl text-xs h-9 px-4 cursor-pointer"
                >
                  {updatingPassword && (
                    <Loader2 className="h-3 w-3 animate-spin mr-1.5" />
                  )}
                  Salvar nova senha
                </Button>
              </form>
            </div>
          )}
        </div>

        {/* Coluna 3: Métricas e Resumo */}
        <div className="flex flex-col gap-6">
          <div className="p-5 sm:p-6 rounded-2xl border border-border/60 bg-card flex flex-col gap-4">
            <h3 className="text-sm font-semibold text-foreground">
              Uso da plataforma
            </h3>

            <div className="grid grid-cols-2 gap-4 pt-2 border-t border-border/40">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">Profissionais</span>
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                  {clinic.professionals_count}
                </span>
              </div>

              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">Agendamentos</span>
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                  {clinic.appointments_count}
                </span>
              </div>

              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">Clientes</span>
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                  {clinic.clients_count}
                </span>
              </div>

              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">Serviços</span>
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                  {clinic.services_count}
                </span>
              </div>
            </div>
          </div>

          <div className="p-5 sm:p-6 rounded-2xl border border-border/60 bg-card flex flex-col gap-3 text-xs">
            <h3 className="text-sm font-semibold text-foreground">
              Resumo cadastral
            </h3>

            <div className="divide-y divide-border/40 text-muted-foreground">
              <div className="py-2.5 flex justify-between items-center gap-3">
                <span>Responsável</span>
                <span className="font-medium text-foreground text-right truncate">
                  {clinic.responsible_name}
                </span>
              </div>

              <div className="py-2.5 flex justify-between items-center gap-3">
                <span>E-mail</span>
                <span className="font-medium text-foreground text-right truncate">
                  {clinic.email_admin || "—"}
                </span>
              </div>

              {clinic.document && (
                <div className="py-2.5 flex justify-between items-center gap-3">
                  <span>Documento</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {formatDocument(clinic.document)}
                  </span>
                </div>
              )}

              {clinic.phone_whatsapp && (
                <div className="py-2.5 flex justify-between items-center gap-3">
                  <span>WhatsApp</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {formatPhone(clinic.phone_whatsapp)}
                  </span>
                </div>
              )}

              <div className="pt-2.5 flex justify-between items-center gap-3">
                <span>Cliente desde</span>
                <span className="font-medium text-foreground tabular-nums">
                  {new Date(clinic.created_at).toLocaleDateString("pt-BR")}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <SendClientEmailDialog
        open={emailDialogOpen}
        onOpenChange={setEmailDialogOpen}
        clinic={clinic}
        defaultTemplateId={emailDefaultTemplate}
      />

      <AlertDialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Cancelar a conta de {clinic.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Nenhum dado será apagado. Ao tentar fazer login, o cliente verá o aviso de que a conta está cancelada e deverá entrar em contato com o suporte para reativar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Voltar</AlertDialogCancel>
            <AlertDialogAction
              disabled={loadingActionId === `cancel-${clinic.id}`}
              onClick={async (e) => {
                e.preventDefault();
                await onCancelClient(clinic.id);
                setCancelDialogOpen(false);
              }}
              className="rounded-xl bg-destructive text-white hover:bg-destructive/90"
            >
              {loadingActionId === `cancel-${clinic.id}` ? "Cancelando..." : "Confirmar cancelamento"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
