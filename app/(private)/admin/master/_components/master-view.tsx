// app/(private)/admin/master/_components/master-view.tsx
"use client";

import { useState, useMemo } from "react";
import {
  type MasterPlatformData,
  type MasterClinicItem,
  manuallyVerifyAdminEmail,
  resendClientActivationEmail,
  extendClientTrial,
  activateClientSubscription,
  cancelClientSubscription,
} from "@/app/actions/master";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Building2,
  Search,
  BarChart3,
  Mail,
  X,
  ChevronRight,
  Lightbulb,
} from "lucide-react";
import { toast } from "sonner";
import { cn, formatPhone } from "@/lib/utils";
import { OFFICIAL_PLANS, formatSubscriptionStatus } from "@/lib/plans";
import type { MasterSuggestionItem } from "@/lib/suggestions";
import { ClientProfileView } from "./client-profile-view";
import { MasterFinancialReports } from "./master-financial-reports";
import { MasterEmailCenter } from "./master-email-center";
import { MasterSuggestions } from "./master-suggestions";

interface MasterViewProps {
  initialData: MasterPlatformData;
  initialSuggestions: MasterSuggestionItem[];
}

export function MasterView({
  initialData,
  initialSuggestions,
}: MasterViewProps) {
  const [data, setData] = useState<MasterPlatformData>(initialData);
  const [suggestions, setSuggestions] =
    useState<MasterSuggestionItem[]>(initialSuggestions);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "VERIFIED" | "PENDING">("ALL");
  const [subscriptionFilter, setSubscriptionFilter] = useState<
    "ALL" | "OVERDUE" | "CANCELLED" | "EXPIRING" | "ACTIVE" | "TRIAL"
  >("ALL");
  const [planFilter, setPlanFilter] = useState<string>("ALL");
  const [selectedClinic, setSelectedClinic] = useState<MasterClinicItem | null>(null);
  const [overdueBannerDismissed, setOverdueBannerDismissed] = useState(false);

  const [loadingActionId, setLoadingActionId] = useState<string | null>(null);

  const overdueClinicsCount = useMemo(() => {
    return data.clinics.filter(
      (c) =>
        c.is_overdue ||
        c.subscription_status === "PAST_DUE",
    ).length;
  }, [data.clinics]);

  const kpiCounts = useMemo(() => {
    const active = data.clinics.filter(
      (c) =>
        c.subscription_status === "ACTIVE" &&
        !c.is_overdue &&
        !c.exclude_from_reports,
    ).length;
    const trial = data.clinics.filter((c) => c.subscription_status === "TRIAL").length;
    return {
      total: data.clinics.length,
      active,
      trial,
      overdue: overdueClinicsCount,
    };
  }, [data.clinics, overdueClinicsCount]);

  const newSuggestionsCount = useMemo(() => {
    return suggestions.filter((s) => s.status === "NEW").length;
  }, [suggestions]);

  // Filtros em tempo real
  const filteredClinics = useMemo(() => {
    return data.clinics.filter((clinic) => {
      // 1. Busca por texto
      const query = search.toLowerCase().trim();
      const matchSearch =
        !query ||
        clinic.name.toLowerCase().includes(query) ||
        clinic.company_name.toLowerCase().includes(query) ||
        clinic.responsible_name.toLowerCase().includes(query) ||
        clinic.responsible_display_name.toLowerCase().includes(query) ||
        clinic.email_admin.toLowerCase().includes(query) ||
        clinic.document.toLowerCase().includes(query) ||
        clinic.phone_whatsapp.includes(query);

      // 2. Filtro de verificação de e-mail
      const isVerified = clinic.owner?.email_verified === true;
      const matchStatus =
        statusFilter === "ALL" ||
        (statusFilter === "VERIFIED" && isVerified) ||
        (statusFilter === "PENDING" && !isVerified);

      // 3. Filtro de assinatura
      const isOverdueOrBlocked =
        clinic.is_overdue ||
        clinic.subscription_status === "PAST_DUE";
      const matchSubscription =
        subscriptionFilter === "ALL" ||
        (subscriptionFilter === "OVERDUE" && isOverdueOrBlocked) ||
        (subscriptionFilter === "CANCELLED" &&
          clinic.subscription_status === "CANCELLED") ||
        (subscriptionFilter === "EXPIRING" && clinic.is_expiring_soon) ||
        (subscriptionFilter === "ACTIVE" &&
          clinic.subscription_status === "ACTIVE" &&
          !clinic.is_overdue &&
          !clinic.exclude_from_reports) ||
        (subscriptionFilter === "TRIAL" && clinic.subscription_status === "TRIAL");

      // 4. Filtro de plano (Apenas Básico, Padrão ou Avançado)
      const matchPlan = planFilter === "ALL" || clinic.plan === planFilter;

      return matchSearch && matchStatus && matchSubscription && matchPlan;
    });
  }, [data.clinics, search, statusFilter, subscriptionFilter, planFilter]);

  // Ação: Ativar e-mail manualmente
  const handleVerifyEmail = async (adminId: string, clinicId: string) => {
    setLoadingActionId(`verify-${adminId}`);
    try {
      const res = await manuallyVerifyAdminEmail(adminId);
      if (res.success) {
        toast.success(res.message);
        setData((prev) => ({
          ...prev,
          summary: {
            ...prev.summary,
            verifiedEmailsCount: prev.summary.verifiedEmailsCount + 1,
            pendingEmailsCount: Math.max(0, prev.summary.pendingEmailsCount - 1),
          },
          clinics: prev.clinics.map((c) =>
            c.id === clinicId && c.owner
              ? { ...c, owner: { ...c.owner, email_verified: true } }
              : c
          ),
        }));
        if (selectedClinic?.id === clinicId && selectedClinic.owner) {
          setSelectedClinic({
            ...selectedClinic,
            owner: { ...selectedClinic.owner, email_verified: true },
          });
        }
      } else {
        toast.error(res.error || "Erro ao ativar e-mail.");
      }
    } catch {
      toast.error("Erro inesperado ao ativar e-mail.");
    } finally {
      setLoadingActionId(null);
    }
  };

  // Ação: Reenviar e-mail de ativação
  const handleResendEmail = async (adminId: string) => {
    setLoadingActionId(`resend-${adminId}`);
    try {
      const res = await resendClientActivationEmail(adminId);
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.error || "Erro ao reenviar e-mail.");
      }
    } catch {
      toast.error("Erro ao reenviar e-mail.");
    } finally {
      setLoadingActionId(null);
    }
  };

  // Ação: Prorrogar período de Trial (+7 dias)
  const handleExtendTrial = async (organizationId: string, days = 7) => {
    setLoadingActionId(`extend-${organizationId}`);
    try {
      const res = await extendClientTrial(organizationId, days);
      if (res.success) {
        toast.success(res.message);
        setData((prev) => ({
          ...prev,
          clinics: prev.clinics.map((c) => {
            if (c.id === organizationId) {
              const currentDays = c.trial_days_left ?? 0;
              return {
                ...c,
                trial_days_left: Math.max(0, currentDays) + days,
                subscription_status: "TRIAL",
              };
            }
            return c;
          }),
        }));
        if (selectedClinic?.id === organizationId) {
          setSelectedClinic((prev) =>
            prev
              ? {
                  ...prev,
                  trial_days_left: (prev.trial_days_left ?? 0) + days,
                  subscription_status: "TRIAL",
                }
              : null
          );
        }
      } else {
        toast.error(res.error || "Erro ao prorrogar teste.");
      }
    } catch {
      toast.error("Erro ao prorrogar teste.");
    } finally {
      setLoadingActionId(null);
    }
  };

  // Ação: Ativar assinatura / Liberar acesso do cliente (+30 dias)
  const handleActivateClient = async (organizationId: string, days = 30) => {
    setLoadingActionId(`activate-${organizationId}`);
    try {
      const res = await activateClientSubscription(organizationId, days);
      if (res.success) {
        toast.success(res.message);
        setData((prev) => ({
          ...prev,
          summary: {
            ...prev.summary,
            activeCount: prev.summary.activeCount + 1,
            trialCount: Math.max(0, prev.summary.trialCount - 1),
          },
          clinics: prev.clinics.map((c) => {
            if (c.id === organizationId) {
              return {
                ...c,
                subscription_status: "ACTIVE",
                is_overdue: false,
                is_expiring_soon: false,
                overdue_days: 0,
                grace_days_left: null,
                current_period_end: res.current_period_end || c.current_period_end,
                days_until_expiration: res.days_until_expiration ?? c.days_until_expiration,
                owner: c.owner ? { ...c.owner, active: true } : c.owner,
              };
            }
            return c;
          }),
        }));
        if (selectedClinic?.id === organizationId) {
          setSelectedClinic((prev) =>
            prev
              ? {
                  ...prev,
                  subscription_status: "ACTIVE",
                  is_overdue: false,
                  is_expiring_soon: false,
                  overdue_days: 0,
                  grace_days_left: null,
                  current_period_end: res.current_period_end || prev.current_period_end,
                  days_until_expiration: res.days_until_expiration ?? prev.days_until_expiration,
                  owner: prev.owner ? { ...prev.owner, active: true } : prev.owner,
                }
              : null
          );
        }
      } else {
        toast.error(res.error || "Erro ao ativar cliente.");
      }
    } catch {
      toast.error("Erro inesperado ao ativar cliente.");
    } finally {
      setLoadingActionId(null);
    }
  };

  // Ação: Cancelar conta do cliente (bloqueia acesso preservando dados)
  const handleCancelClient = async (organizationId: string) => {
    setLoadingActionId(`cancel-${organizationId}`);
    try {
      const res = await cancelClientSubscription(organizationId);
      if (res.success) {
        toast.success(res.message);
        setData((prev) => ({
          ...prev,
          summary: {
            ...prev.summary,
            activeCount: Math.max(0, prev.summary.activeCount - 1),
          },
          clinics: prev.clinics.map((c) => {
            if (c.id === organizationId) {
              return {
                ...c,
                subscription_status: "CANCELLED",
                is_overdue: false,
                overdue_days: 0,
                grace_days_left: null,
              };
            }
            return c;
          }),
        }));
        if (selectedClinic?.id === organizationId) {
          setSelectedClinic((prev) =>
            prev
              ? {
                  ...prev,
                  subscription_status: "CANCELLED",
                  is_overdue: false,
                  overdue_days: 0,
                  grace_days_left: null,
                }
              : null
          );
        }
      } else {
        toast.error(res.error || "Erro ao cancelar conta.");
      }
    } catch {
      toast.error("Erro inesperado ao cancelar conta.");
    } finally {
      setLoadingActionId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6 w-full">
      {/* Navegação por Tabs Minimalistas */}
      <Tabs defaultValue="clients" className="w-full flex flex-col gap-6">
        <div className="border-b border-border/50">
          <TabsList className="flex w-full overflow-x-auto bg-transparent border-none rounded-none p-0 h-auto gap-6 justify-start">
            <TabsTrigger
              value="clients"
              className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:shadow-none rounded-none px-1 pb-3 text-sm font-medium text-muted-foreground data-[state=active]:text-foreground whitespace-nowrap flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Building2 className="h-4 w-4" />
              <span>Clientes</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">
                {kpiCounts.active}
              </span>
            </TabsTrigger>

            <TabsTrigger
              value="emails"
              className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:shadow-none rounded-none px-1 pb-3 text-sm font-medium text-muted-foreground data-[state=active]:text-foreground whitespace-nowrap flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Mail className="h-4 w-4" />
              <span>E-mails</span>
            </TabsTrigger>

            <TabsTrigger
              value="reports"
              className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:shadow-none rounded-none px-1 pb-3 text-sm font-medium text-muted-foreground data-[state=active]:text-foreground whitespace-nowrap flex items-center gap-2 cursor-pointer transition-colors"
            >
              <BarChart3 className="h-4 w-4" />
              <span>Relatório</span>
            </TabsTrigger>

            <TabsTrigger
              value="suggestions"
              className="data-[state=active]:bg-transparent data-[state=active]:border-b-2 data-[state=active]:border-primary data-[state=active]:shadow-none rounded-none px-1 pb-3 text-sm font-medium text-muted-foreground data-[state=active]:text-foreground whitespace-nowrap flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Lightbulb className="h-4 w-4" />
              <span>Sugestões</span>
              {suggestions.length > 0 && (
                <span
                  className={cn(
                    "text-xs px-2 py-0.5 rounded-full font-medium",
                    newSuggestionsCount > 0
                      ? "bg-primary/15 text-primary"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {newSuggestionsCount > 0
                    ? newSuggestionsCount
                    : suggestions.length}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        {/* Tab 1: Clientes */}
        <TabsContent value="clients" className="mt-0 flex flex-col gap-6 focus-visible:outline-none">
          {selectedClinic ? (
            /* Vista 2: Perfil Dedicado do Cliente Selecionado */
            <ClientProfileView
              clinic={selectedClinic}
              onBack={() => setSelectedClinic(null)}
              onUpdateClinic={(updated) => {
                setSelectedClinic(updated);
                setData((prev) => ({
                  ...prev,
                  clinics: prev.clinics.map((c) => (c.id === updated.id ? updated : c)),
                }));
              }}
              onVerifyEmail={handleVerifyEmail}
              onResendEmail={handleResendEmail}
              onExtendTrial={handleExtendTrial}
              onActivateClient={handleActivateClient}
              onCancelClient={handleCancelClient}
              loadingActionId={loadingActionId}
            />
          ) : (
            /* Vista 1: KPIs + Filtros + Tabela Moderna */
            <>
              {overdueClinicsCount > 0 && !overdueBannerDismissed && (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.07] px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 text-xs sm:text-sm text-amber-950 dark:text-amber-100">
                    <span className="size-2 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      <strong className="font-semibold">
                        {overdueClinicsCount}{" "}
                        {overdueClinicsCount === 1
                          ? "empresa com assinatura em atraso"
                          : "empresas com assinatura em atraso"}
                      </strong>{" "}
                      aguardando pagamento.
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant={subscriptionFilter === "OVERDUE" ? "default" : "outline"}
                      onClick={() =>
                        setSubscriptionFilter((prev) =>
                          prev === "OVERDUE" ? "ALL" : "OVERDUE",
                        )
                      }
                      className="rounded-xl text-xs h-8 px-3 cursor-pointer"
                    >
                      {subscriptionFilter === "OVERDUE" ? "Mostrar todas" : "Filtrar"}
                    </Button>
                    <button
                      type="button"
                      aria-label="Fechar aviso"
                      onClick={() => setOverdueBannerDismissed(true)}
                      className="inline-flex items-center justify-center size-8 rounded-xl text-amber-900/70 dark:text-amber-200/70 hover:text-foreground hover:bg-amber-500/15 transition-colors cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Strip de KPIs clicáveis */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => setSubscriptionFilter("ALL")}
                  className={cn(
                    "text-left rounded-2xl border p-4 transition-all cursor-pointer",
                    subscriptionFilter === "ALL"
                      ? "border-primary/50 bg-card ring-1 ring-primary/30 shadow-xs"
                      : "border-border/60 bg-card/70 hover:border-border hover:bg-card",
                  )}
                >
                  <span className="text-xs font-medium text-muted-foreground">
                    Total de clientes
                  </span>
                  <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                    {kpiCounts.total}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setSubscriptionFilter((prev) => (prev === "ACTIVE" ? "ALL" : "ACTIVE"))
                  }
                  className={cn(
                    "text-left rounded-2xl border p-4 transition-all cursor-pointer",
                    subscriptionFilter === "ACTIVE"
                      ? "border-primary/50 bg-card ring-1 ring-primary/30 shadow-xs"
                      : "border-border/60 bg-card/70 hover:border-border hover:bg-card",
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <span className="size-2 rounded-full bg-emerald-500" aria-hidden="true" />
                    Ativas
                  </span>
                  <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                    {kpiCounts.active}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setSubscriptionFilter((prev) => (prev === "TRIAL" ? "ALL" : "TRIAL"))
                  }
                  className={cn(
                    "text-left rounded-2xl border p-4 transition-all cursor-pointer",
                    subscriptionFilter === "TRIAL"
                      ? "border-primary/50 bg-card ring-1 ring-primary/30 shadow-xs"
                      : "border-border/60 bg-card/70 hover:border-border hover:bg-card",
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <span className="size-2 rounded-full bg-amber-500" aria-hidden="true" />
                    Em teste
                  </span>
                  <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                    {kpiCounts.trial}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setSubscriptionFilter((prev) => (prev === "OVERDUE" ? "ALL" : "OVERDUE"))
                  }
                  className={cn(
                    "text-left rounded-2xl border p-4 transition-all cursor-pointer",
                    subscriptionFilter === "OVERDUE"
                      ? "border-primary/50 bg-card ring-1 ring-primary/30 shadow-xs"
                      : "border-border/60 bg-card/70 hover:border-border hover:bg-card",
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <span className="size-2 rounded-full bg-red-500" aria-hidden="true" />
                    Em atraso
                  </span>
                  <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                    {kpiCounts.overdue}
                  </div>
                </button>
              </div>

              {/* Filtros e Busca */}
              <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
                <div className="relative flex-1">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar por empresa, responsável, e-mail ou telefone..."
                    className="pl-10 h-10 rounded-xl bg-card border-border/70 text-sm"
                  />
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
                  {/* Filtro de Assinatura */}
                  <Select
                    value={subscriptionFilter}
                    onValueChange={(val) => setSubscriptionFilter(val as any)}
                  >
                    <SelectTrigger className="h-10 min-w-[160px] rounded-xl bg-card border-border/70 text-xs sm:text-sm">
                      <SelectValue placeholder="Assinatura" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Todos os status</SelectItem>
                      <SelectItem value="OVERDUE">Em atraso</SelectItem>
                      <SelectItem value="EXPIRING">Vencendo em breve</SelectItem>
                      <SelectItem value="ACTIVE">Ativas</SelectItem>
                      <SelectItem value="TRIAL">Em teste</SelectItem>
                      <SelectItem value="CANCELLED">Canceladas</SelectItem>
                    </SelectContent>
                  </Select>

                  {/* Filtro de E-mail */}
                  <Select
                    value={statusFilter}
                    onValueChange={(val) => setStatusFilter(val as any)}
                  >
                    <SelectTrigger className="h-10 min-w-[150px] rounded-xl bg-card border-border/70 text-xs sm:text-sm">
                      <SelectValue placeholder="E-mail" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Todos os e-mails</SelectItem>
                      <SelectItem value="VERIFIED">Verificados</SelectItem>
                      <SelectItem value="PENDING">Pendentes</SelectItem>
                    </SelectContent>
                  </Select>

                  {/* Filtro de Plano */}
                  <Select
                    value={planFilter}
                    onValueChange={(val) => setPlanFilter(val)}
                  >
                    <SelectTrigger className="h-10 min-w-[150px] rounded-xl bg-card border-border/70 text-xs sm:text-sm">
                      <SelectValue placeholder="Plano" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Todos os planos</SelectItem>
                      <SelectItem value="BASIC">Plano Básico</SelectItem>
                      <SelectItem value="MEDIUM">Plano Padrão</SelectItem>
                      <SelectItem value="ADVANCED">Plano Avançado</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Tabela Moderna e Minimalista */}
              <div className="rounded-2xl border border-border/60 bg-card overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent border-border/60 bg-muted/25">
                      <TableHead className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider py-3 pl-5">
                        Empresa
                      </TableHead>
                      <TableHead className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider py-3">
                        WhatsApp
                      </TableHead>
                      <TableHead className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider py-3">
                        Plano
                      </TableHead>
                      <TableHead className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider py-3">
                        Assinatura
                      </TableHead>
                      <TableHead className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider py-3 pr-5">
                        E-mail
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredClinics.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-12 text-muted-foreground text-sm">
                          Nenhuma empresa encontrada com os filtros informados.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredClinics.map((clinic) => {
                        const isVerified = clinic.owner?.email_verified === true;
                        const statusInfo = formatSubscriptionStatus(
                          clinic.subscription_status,
                          clinic.trial_days_left,
                          clinic.current_period_end
                        );

                        const statusDotColor =
                          clinic.subscription_status === "CANCELLED" ||
                          clinic.subscription_status === "PAST_DUE" ||
                          clinic.subscription_status === "SUSPENDED" ||
                          (clinic.is_overdue && (clinic.grace_days_left ?? 0) === 0)
                            ? "bg-red-500"
                            : clinic.is_overdue
                              ? "bg-orange-500"
                              : clinic.subscription_status === "TRIAL" ||
                                  clinic.is_expiring_soon
                                ? "bg-amber-500"
                                : "bg-emerald-500";

                        const subtitle =
                          clinic.responsible_display_name ||
                          clinic.responsible_name ||
                          clinic.email_admin;

                        return (
                          <TableRow
                            key={clinic.id}
                            onClick={() => setSelectedClinic(clinic)}
                            className="hover:bg-muted/30 border-border/40 transition-colors cursor-pointer group"
                          >
                            {/* Empresa com avatar e subtítulo */}
                            <TableCell className="py-3.5 pl-5">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="size-9 rounded-xl bg-muted/70 text-foreground/80 flex items-center justify-center shrink-0 text-xs font-semibold">
                                  {clinic.name.charAt(0).toUpperCase()}
                                </div>
                                <div className="flex flex-col min-w-0">
                                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                                    <span className="font-medium text-sm text-foreground group-hover:text-primary transition-colors truncate">
                                      {clinic.name}
                                    </span>
                                    {clinic.exclude_from_reports && (
                                      <span className="inline-flex items-center rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shrink-0">
                                        Teste
                                      </span>
                                    )}
                                  </div>
                                  {subtitle && (
                                    <span className="text-xs text-muted-foreground truncate max-w-[240px]">
                                      {subtitle}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </TableCell>

                            {/* WhatsApp */}
                            <TableCell className="py-3.5 text-sm text-muted-foreground tabular-nums">
                              {clinic.phone_whatsapp ? formatPhone(clinic.phone_whatsapp) : "—"}
                            </TableCell>

                            {/* Plano */}
                            <TableCell className="py-3.5 text-sm">
                              <span className="inline-flex items-center rounded-lg bg-muted/50 px-2.5 py-1 text-xs font-medium text-foreground/85">
                                {OFFICIAL_PLANS[clinic.plan]?.name || "Plano Avançado"}
                              </span>
                            </TableCell>

                            {/* Assinatura (dot minimalista) */}
                            <TableCell className="py-3.5 text-sm">
                              <span
                                className="inline-flex items-center gap-2 text-xs font-medium text-foreground"
                                title={
                                  clinic.exclude_from_reports
                                    ? "Conta de teste ou cortesia — não contabilizada nos relatórios nem nos ativos"
                                    : undefined
                                }
                              >
                                <span
                                  className={cn("size-2 rounded-full shrink-0", statusDotColor)}
                                  aria-hidden="true"
                                />
                                <span>
                                  {statusInfo.label}
                                  {clinic.exclude_from_reports && (
                                    <span className="ml-0.5 text-muted-foreground">*</span>
                                  )}
                                </span>
                              </span>
                            </TableCell>

                            {/* E-mail + seta discreta */}
                            <TableCell className="py-3.5 pr-5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                  <span
                                    className={cn(
                                      "size-1.5 rounded-full shrink-0",
                                      isVerified ? "bg-emerald-500" : "bg-amber-500",
                                    )}
                                    aria-hidden="true"
                                  />
                                  {isVerified ? "Verificado" : "Pendente"}
                                </span>
                                <ChevronRight className="h-4 w-4 text-muted-foreground/40 group-hover:text-foreground group-hover:translate-x-0.5 transition-all shrink-0" />
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </TabsContent>

        {/* Tab 2: Central de E-mails & Marketing */}
        <TabsContent value="emails" className="mt-0 flex flex-col gap-6 focus-visible:outline-none">
          <MasterEmailCenter clinics={data.clinics} />
        </TabsContent>

        {/* Tab 3: Relatório Financeiro e Estratégico */}
        <TabsContent value="reports" className="mt-0 flex flex-col gap-6 focus-visible:outline-none">
          <MasterFinancialReports
            clinics={data.clinics}
            invoices={data.invoices}
            onInvoiceCreated={(inv) =>
              setData((prev) => ({
                ...prev,
                invoices: [inv, ...prev.invoices],
              }))
            }
          />
        </TabsContent>

        {/* Tab 4: Sugestões dos Clientes */}
        <TabsContent value="suggestions" className="mt-0 flex flex-col gap-6 focus-visible:outline-none">
          <MasterSuggestions
            suggestions={suggestions}
            onSuggestionUpdated={(id, patch) =>
              setSuggestions((prev) =>
                prev.map((item) =>
                  item.id === id ? { ...item, ...patch } : item,
                ),
              )
            }
            onSuggestionDeleted={(id) =>
              setSuggestions((prev) => prev.filter((item) => item.id !== id))
            }
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
