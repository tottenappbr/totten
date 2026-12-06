"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Minus } from "@boxicons/react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  QrCode,
  Receipt,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InteractiveHoverButton } from "@/components/ui/interactive-hover-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  OFFICIAL_PLANS,
  PLAN_LIMITS,
  PLAN_PRICES,
  PLAN_RANK,
  type OfficialPlan,
} from "@/lib/plans";
import {
  cancelMySubscriptionAction,
  createBillingPortalSessionAction,
  createSubscriptionCheckoutAction,
  getMySubscriptionInvoicesAction,
  syncMySubscriptionAction,
  type MyPlanData,
  type SubscriptionInvoiceItem,
} from "../actions";
import type { StripeCheckoutPaymentMethod } from "@/lib/stripe";

type PlanId = "basic" | "medium" | "advanced";
type ComparisonValue = string | boolean;

interface PlanOption {
  id: PlanId;
  officialId: OfficialPlan;
  name: string;
  shortName: string;
  capacityLabel: string;
  priceMonthly: string;
  priceYearly: string;
  featured?: boolean;
}

const PLANS: PlanOption[] = [
  {
    id: "basic",
    officialId: "BASIC",
    name: "Plano Básico",
    shortName: "Básico",
    capacityLabel: "1 profissional",
    priceMonthly: "29,90",
    priceYearly: "299,00",
  },
  {
    id: "medium",
    officialId: "MEDIUM",
    name: "Plano Padrão",
    shortName: "Padrão",
    capacityLabel: "Até 4 profissionais",
    priceMonthly: "49,90",
    priceYearly: "499,00",
    featured: true,
  },
  {
    id: "advanced",
    officialId: "ADVANCED",
    name: "Plano Avançado",
    shortName: "Avançado",
    capacityLabel: "Até 30 profissionais",
    priceMonthly: "89,90",
    priceYearly: "899,00",
  },
];

const COMPARISON_SECTIONS: {
  title: string;
  rows: { label: string; values: Record<PlanId, ComparisonValue> }[];
}[] = [
    {
      title: "Agenda e atendimento",
      rows: [
        {
          label: "Dashboard e Agenda",
          values: { basic: true, medium: true, advanced: true },
        },
        {
          label: "Confirmações manuais e check-in",
          values: { basic: true, medium: true, advanced: true },
        },
        {
          label: "Aniversariantes e notas",
          values: { basic: true, medium: true, advanced: true },
        },
        {
          label: "Gestão de pacotes e Registros",
          values: { basic: true, medium: true, advanced: true },
        },
        {
          label: "Área do Cliente e Regras e Horários",
          values: { basic: true, medium: true, advanced: true },
        },
      ],
    },
    {
      title: "Cadastros e limites",
      rows: [
        {
          label: "Clientes, anamnese, serviços, pacotes e estoque",
          values: {
            basic: "Sem limite",
            medium: "Sem limite",
            advanced: "Sem limite",
          },
        },
        {
          label: "Profissionais cadastrados",
          values: { basic: "1", medium: "Até 4", advanced: "Até 30" },
        },
        {
          label: "Pacotes ativos por cliente",
          values: { basic: "Até 1", medium: "Até 3", advanced: "Sem limite" },
        },
      ],
    },
    {
      title: "Módulos",
      rows: [
        { label: "Financeiro", values: { basic: true, medium: true, advanced: true } },
        {
          label: "Programa de Fidelidade",
          values: { basic: false, medium: true, advanced: true },
        },
        {
          label: "Autoatendimento completo",
          values: { basic: false, medium: false, advanced: true },
        },
      ],
    },
  ];

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatDatePtBr(iso?: string | null): string {
  if (!iso) return "Não definido";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Não definido";
  return d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
}

function getSummaryFeaturesLine(plan: OfficialPlan): string {
  const limits = PLAN_LIMITS[plan];
  const items = ["Agenda"];
  if (limits.hasFinance) items.push("Financeiro");
  if (limits.hasLoyalty) items.push("Fidelidade");
  if (limits.hasSelfService) items.push("Autoatendimento");
  if (!limits.hasFinance && !limits.hasLoyalty && !limits.hasSelfService) {
    items.push("Pacotes");
  }
  return items.join(" · ");
}

function getPlanCtaMeta(
  card: PlanOption,
  billingCycle: "monthly" | "yearly",
  planData: MyPlanData
): {
  label: string;
  isCurrent: boolean;
  isPrimaryAction: boolean;
} {
  const isActive =
    planData.subscriptionStatus === "ACTIVE" || planData.isMasterExempt;
  const isBlockedStatus =
    planData.subscriptionStatus === "PAST_DUE" ||
    planData.subscriptionStatus === "SUSPENDED" ||
    planData.subscriptionStatus === "CANCELLED" ||
    planData.subscriptionStatus === "INACTIVE";

  if (isActive && card.officialId === planData.plan) {
    if (billingCycle === planData.billingCycle) {
      if (planData.isOverdue) {
        return {
          label: "Regularizar plano",
          isCurrent: false,
          isPrimaryAction: true,
        };
      }
      return { label: "Plano atual", isCurrent: true, isPrimaryAction: false };
    }
    return {
      label: billingCycle === "yearly" ? "Mudar para anual" : "Mudar para mensal",
      isCurrent: false,
      isPrimaryAction: true,
    };
  }

  if (isActive) {
    if (PLAN_RANK[card.officialId] > PLAN_RANK[planData.plan]) {
      return { label: "Fazer upgrade", isCurrent: false, isPrimaryAction: true };
    }
    return {
      label: "Mudar para este plano",
      isCurrent: false,
      isPrimaryAction: false,
    };
  }

  if (isBlockedStatus && card.officialId === planData.plan) {
    return { label: "Reativar plano", isCurrent: false, isPrimaryAction: true };
  }

  return {
    label: "Assinar plano",
    isCurrent: false,
    isPrimaryAction: Boolean(card.featured),
  };
}

function ComparisonCell({ value }: { value: ComparisonValue }) {
  if (typeof value === "string") {
    return (
      <span className="text-sm text-zinc-700 dark:text-zinc-300">{value}</span>
    );
  }

  return value ? (
    <span
      className="inline-flex size-5 items-center justify-center rounded-full bg-lime-200 text-zinc-950"
      aria-label="Incluído"
    >
      <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
    </span>
  ) : (
    <span
      className="inline-flex size-5 items-center justify-center text-zinc-300 dark:text-zinc-600"
      aria-label="Não incluído"
    >
      <Minus className="size-4" aria-hidden="true" />
    </span>
  );
}

export function PlanManagementView({ initialData }: { initialData: MyPlanData }) {
  const searchParams = useSearchParams();
  const hasSyncedFromQuery = useRef(false);

  const [planData, setPlanData] = useState<MyPlanData>(initialData);
  const [activeTab, setActiveTab] = useState<"plans" | "invoices">("plans");
  const [invoices, setInvoices] = useState<SubscriptionInvoiceItem[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [invoicesLoaded, setInvoicesLoaded] = useState(false);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">(
    initialData.billingCycle
  );
  const [mobilePlanId, setMobilePlanId] = useState<PlanId>(
    (initialData.plan.toLowerCase() as PlanId) || "medium"
  );
  const [loadingPlanId, setLoadingPlanId] = useState<string | null>(null);
  const [chosenMethod, setChosenMethod] =
    useState<StripeCheckoutPaymentMethod>("subscription");
  const [selectedCheckoutMethod, setSelectedCheckoutMethod] =
    useState<StripeCheckoutPaymentMethod | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [checkoutTarget, setCheckoutTarget] = useState<{
    planId: PlanId;
    officialId: OfficialPlan;
    name: string;
    cycle: "monthly" | "yearly";
    isPlanOrCycleSwitch: boolean;
  } | null>(null);
  const [, startTransition] = useTransition();

  const isActive =
    planData.subscriptionStatus === "ACTIVE" || planData.isMasterExempt;
  const isTrial = planData.subscriptionStatus === "TRIAL" && !planData.isMasterExempt;
  const isBlockedStatus =
    !planData.isMasterExempt &&
    (planData.subscriptionStatus === "PAST_DUE" ||
      planData.subscriptionStatus === "SUSPENDED" ||
      planData.subscriptionStatus === "CANCELLED" ||
      planData.subscriptionStatus === "INACTIVE");

  const currentPlanMeta = OFFICIAL_PLANS[planData.plan];
  const currentLimits = PLAN_LIMITS[planData.effectivePlan];
  const currentPlanOption =
    PLANS.find((p) => p.officialId === planData.plan) ?? PLANS[0];

  // Sincronização automática no retorno do checkout (Stripe ou Mercado Pago legado)
  useEffect(() => {
    if (hasSyncedFromQuery.current) return;
    const statusParam = searchParams.get("status");
    const sessionIdParam = searchParams.get("session_id");
    const preapprovalIdParam = searchParams.get("preapproval_id");

    if (statusParam === "cancelled") {
      hasSyncedFromQuery.current = true;
      toast.info("Checkout cancelado. Seu plano atual permanece inalterado.");
      if (typeof window !== "undefined") {
        window.history.replaceState({}, "", "/admin/plan");
      }
      return;
    }

    if (statusParam === "success" || sessionIdParam || preapprovalIdParam) {
      hasSyncedFromQuery.current = true;
      setIsSyncing(true);

      syncMySubscriptionAction({
        sessionId: sessionIdParam || undefined,
        preapprovalId: preapprovalIdParam || undefined,
      })
        .then((res) => {
          if (res.data) {
            setPlanData(res.data);
            setBillingCycle(res.data.billingCycle);
            setMobilePlanId(res.data.plan.toLowerCase() as PlanId);
          }
          if (res.success && res.synced) {
            setInvoicesLoaded(false);
            toast.success(res.message || "Assinatura sincronizada com sucesso!");
          } else if (res.success) {
            toast.info(
              "Recebemos o retorno do pagamento. A confirmação final pode levar alguns instantes."
            );
          } else if (res.error) {
            toast.error(res.error);
          }
        })
        .catch(() => {
          toast.error("Não foi possível verificar o status da assinatura agora.");
        })
        .finally(() => {
          setIsSyncing(false);
          if (typeof window !== "undefined") {
            window.history.replaceState({}, "", "/admin/plan");
          }
        });
    }
  }, [searchParams]);

  const scrollToPlans = () => {
    const el = document.getElementById("plan-comparison");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const startCheckout = (
    planId: PlanId,
    cycle: "monthly" | "yearly",
    paymentMethod: StripeCheckoutPaymentMethod = "subscription"
  ) => {
    setLoadingPlanId(planId);
    setSelectedCheckoutMethod(paymentMethod);
    toast.loading(
      paymentMethod === "pix"
        ? "Gerando pagamento Pix seguro..."
        : "Iniciando checkout seguro na Stripe...",
      { id: "sub-loading" }
    );

    startTransition(async () => {
      try {
        const res = await createSubscriptionCheckoutAction(
          planId,
          cycle,
          paymentMethod
        );
        if (res.success && res.initPoint) {
          toast.success("Redirecionando para a Stripe...", {
            id: "sub-loading",
          });
          window.location.href = res.initPoint;
        } else {
          toast.error(res.error || "Erro ao iniciar assinatura.", {
            id: "sub-loading",
          });
          setLoadingPlanId(null);
          setSelectedCheckoutMethod(null);
        }
      } catch {
        toast.error(
          "Ocorreu um erro inesperado ao conectar à Stripe.",
          { id: "sub-loading" }
        );
        setLoadingPlanId(null);
        setSelectedCheckoutMethod(null);
      }
    });
  };

  const handleSelectPlan = (
    plan: PlanOption,
    overrideCycle?: "monthly" | "yearly"
  ) => {
    const targetCycle = overrideCycle ?? billingCycle;

    if (planData.isSystemOwner || planData.isMasterExempt) {
      toast.info(
        "A sua conta administrativa já possui acesso completo e vitalício à plataforma."
      );
      return;
    }

    const isAlreadyActiveSamePlan =
      isActive &&
      !planData.isOverdue &&
      plan.officialId === planData.plan &&
      targetCycle === planData.billingCycle;

    if (isAlreadyActiveSamePlan) {
      toast.info("Este já é o seu plano e ciclo de cobrança atual.");
      return;
    }

    const hasActiveRecurring = Boolean(
      planData.stripeSubscriptionId || planData.mpSubscriptionId
    );

    setChosenMethod("subscription");
    setCheckoutTarget({
      planId: plan.id,
      officialId: plan.officialId,
      name: plan.name,
      cycle: targetCycle,
      isPlanOrCycleSwitch: isActive && hasActiveRecurring && !planData.isOverdue,
    });
  };

  const handleOpenBillingPortal = async () => {
    setIsOpeningPortal(true);
    try {
      const res = await createBillingPortalSessionAction();
      if (res.success && res.url) {
        window.location.href = res.url;
      } else {
        toast.error(res.error || "Não foi possível abrir o portal de cobrança.");
        setIsOpeningPortal(false);
      }
    } catch {
      toast.error("Erro inesperado ao abrir o portal de cobrança.");
      setIsOpeningPortal(false);
    }
  };

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      const res = await syncMySubscriptionAction();
      if (res.data) {
        setPlanData(res.data);
        setBillingCycle(res.data.billingCycle);
        setMobilePlanId(res.data.plan.toLowerCase() as PlanId);
      }
      if (res.success) {
        toast.success(res.message || "Status do plano atualizado.");
      } else {
        toast.error(res.error || "Não foi possível atualizar o status.");
      }
    } catch {
      toast.error("Erro inesperado ao consultar status do plano.");
    } finally {
      setIsSyncing(false);
    }
  };

  const handleConfirmCancel = async () => {
    setIsCancelling(true);
    try {
      const res = await cancelMySubscriptionAction();
      if (res.success) {
        if (res.data) {
          setPlanData(res.data);
        }
        toast.success(res.message || "Assinatura cancelada com sucesso.");
        setCancelDialogOpen(false);
      } else {
        toast.error(res.error || "Não foi possível cancelar a assinatura.");
      }
    } catch {
      toast.error("Erro inesperado ao cancelar assinatura.");
    } finally {
      setIsCancelling(false);
    }
  };

  // Status inline limpo (sem excesso de badges/tags)
  const trialDaysLeft = planData.trialDaysLeft ?? 0;
  const statusDot = (() => {
    if (planData.isMasterExempt) {
      return { dotClass: "bg-lime-500", label: "Acesso vitalício" };
    }
    if (isActive && planData.isOverdue) {
      return {
        dotClass: "bg-orange-500",
        label: `Vencida há ${planData.overdueDays} ${planData.overdueDays === 1 ? "dia" : "dias"}`,
      };
    }
    if (isActive && planData.isExpiringSoon) {
      return {
        dotClass: "bg-amber-500",
        label: "Vencimento próximo",
      };
    }
    if (isActive) {
      return { dotClass: "bg-lime-500", label: "Ativo" };
    }
    if (isTrial) {
      return trialDaysLeft > 0
        ? { dotClass: "bg-amber-500", label: "Teste gratuito" }
        : { dotClass: "bg-red-500", label: "Teste expirado" };
    }
    if (planData.subscriptionStatus === "PAST_DUE") {
      return { dotClass: "bg-red-500", label: "Pagamento pendente" };
    }
    if (planData.subscriptionStatus === "SUSPENDED") {
      return { dotClass: "bg-red-500", label: "Suspenso" };
    }
    if (planData.subscriptionStatus === "CANCELLED") {
      return { dotClass: "bg-red-500", label: "Cancelado" };
    }
    return { dotClass: "bg-red-500", label: "Inativo" };
  })();

  const summaryHeadline = isTrial
    ? "Período de Teste"
    : currentPlanMeta.name;

  const summaryMicroLabel = isTrial
    ? "Período de teste"
    : isActive
      ? "Sua assinatura"
      : "Assinatura";

  const summarySubtitle = (() => {
    if (planData.isMasterExempt) {
      return `${planData.organizationName} · Acesso administrativo completo`;
    }
    if (isActive) {
      const cycleText =
        planData.billingCycle === "yearly" ? "Cobrança anual" : "Cobrança mensal";
      if (!planData.currentPeriodEnd) {
        return `${cycleText} · Sem vencimento definido`;
      }
      const dateStr = formatDatePtBr(planData.currentPeriodEnd);
      if (planData.isOverdue) {
        return `${cycleText} · Venceu em ${dateStr}`;
      }
      if (planData.isManagedManually) {
        return `${cycleText} · Válido até ${dateStr}`;
      }
      return `${cycleText} · Renova em ${dateStr}`;
    }
    if (isTrial) {
      if (trialDaysLeft > 0) {
        return `Restam ${trialDaysLeft} ${trialDaysLeft === 1 ? "dia" : "dias"
          } do teste gratuito com recursos do Plano Padrão (até ${formatDatePtBr(planData.trialEndsAt)})`;
      }
      return "Seu período de teste de 14 dias foi encerrado.";
    }
    const baseMsg =
      planData.blockReason ||
      "Identificamos uma pendência ou cancelamento na sua assinatura.";
    return planData.currentPeriodEnd
      ? `${baseMsg} Último vencimento: ${formatDatePtBr(planData.currentPeriodEnd)}.`
      : baseMsg;
  })();

  const originLabel = (() => {
    switch (planData.billingProvider) {
      case "exempt":
        return "Conta administrativa";
      case "stripe_subscription":
        return "Cobrança recorrente via Stripe";
      case "stripe_pix":
        return "Pagamento via Pix (Stripe)";
      case "mercadopago":
        return "Cobrança via Mercado Pago";
      case "manual":
        return "Liberação manual pela equipe Totten";
      default:
        return "Nenhuma assinatura ativa";
    }
  })();

  const profPercent = Math.min(
    100,
    Math.round(
      (planData.usage.activeProfessionals / currentLimits.maxProfessionals) * 100
    )
  );
  const profOverOrAtLimit =
    planData.usage.activeProfessionals >= currentLimits.maxProfessionals;
  const trialProgressPercent = Math.min(
    100,
    Math.max(0, Math.round(((14 - trialDaysLeft) / 14) * 100))
  );

  const activeMobilePlan =
    PLANS.find((p) => p.id === mobilePlanId) ?? PLANS[1];

  const supportWhatsappUrl = `https://wa.me/5579998752198?text=${encodeURIComponent(
    `Olá! Gostaria de regularizar o pagamento da assinatura da ${planData.organizationName} (${currentPlanMeta.name}).`
  )}`;

  useEffect(() => {
    if (activeTab !== "invoices" || invoicesLoaded) return;
    let active = true;
    setLoadingInvoices(true);
    getMySubscriptionInvoicesAction()
      .then((res) => {
        if (!active) return;
        if (res.success) {
          setInvoices(res.invoices);
        }
        setInvoicesLoaded(true);
      })
      .catch(() => {
        if (active) setInvoicesLoaded(true);
      })
      .finally(() => {
        if (active) setLoadingInvoices(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, invoicesLoaded]);

  return (
    <div className="flex flex-col gap-6 w-full">
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as "plans" | "invoices")}
        className="w-full flex flex-col gap-6"
      >
        <div className="flex items-center justify-between gap-4">
          <TabsList className="h-auto bg-muted/60 p-1 rounded-full border border-border/40">
            <TabsTrigger
              value="plans"
              className="rounded-full px-5 py-2 text-xs sm:text-sm font-medium data-[state=active]:bg-background data-[state=active]:shadow-sm cursor-pointer"
            >
              Planos
            </TabsTrigger>
            <TabsTrigger
              value="invoices"
              className="rounded-full px-5 py-2 text-xs sm:text-sm font-medium data-[state=active]:bg-background data-[state=active]:shadow-sm cursor-pointer flex items-center gap-1.5"
            >
              Faturas
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="plans" className="mt-0 flex flex-col gap-8 focus-visible:outline-none">
          {planData.isBlocked && !planData.isMasterExempt && (
            <div className="rounded-2xl border border-red-500/35 bg-red-500/10 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="size-5 shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-semibold text-red-950 dark:text-red-100">
                    {isTrial
                      ? "Seu período de teste terminou"
                      : planData.subscriptionStatus === "PAST_DUE"
                        ? "Acesso bloqueado por pagamento pendente"
                        : planData.subscriptionStatus === "CANCELLED"
                          ? "Assinatura cancelada — seus dados continuam preservados"
                          : "Acesso temporariamente suspenso"}
                  </p>
                  <p className="text-xs text-red-900/90 dark:text-red-200/90 leading-relaxed">
                    {planData.blockReason ||
                      "Regularize sua assinatura abaixo para liberar o acesso imediatamente. Todos os seus dados continuam salvos."}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(loadingPlanId)}
                  onClick={() =>
                    handleSelectPlan(currentPlanOption, planData.billingCycle)
                  }
                  className="rounded-xl h-9 px-4 text-xs font-semibold bg-lime-300 text-zinc-950 hover:bg-lime-400 cursor-pointer gap-1.5"
                >
                  {loadingPlanId === currentPlanOption.id && (
                    <Loader2 className="size-3.5 animate-spin" />
                  )}
                  {isTrial ? "Escolher plano" : "Regularizar agora"}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isSyncing}
                  onClick={handleManualSync}
                  className="rounded-xl h-9 px-3 text-xs border-red-500/30 bg-white/80 dark:bg-background gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={cn("size-3.5", isSyncing && "animate-spin")} />
                  Já paguei, verificar
                </Button>
              </div>
            </div>
          )}

          {isActive && planData.isOverdue && !planData.isMasterExempt && (
            <div className="rounded-2xl border border-orange-500/35 bg-orange-500/10 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-semibold text-orange-950 dark:text-orange-100">
                    Sua assinatura venceu em {formatDatePtBr(planData.currentPeriodEnd)}
                  </p>
                  <p className="text-xs text-orange-800 dark:text-orange-200/90">
                    {(planData.graceDaysLeft ?? 0) > 0
                      ? `Você ainda tem ${planData.graceDaysLeft} ${planData.graceDaysLeft === 1 ? "dia" : "dias"} de tolerância antes da suspensão automática do acesso.`
                      : "O prazo de tolerância está encerrando hoje. Regularize para evitar a suspensão do acesso."}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(loadingPlanId)}
                  onClick={() =>
                    handleSelectPlan(currentPlanOption, planData.billingCycle)
                  }
                  className="rounded-xl h-9 px-4 text-xs font-semibold bg-lime-300 text-zinc-950 hover:bg-lime-400 cursor-pointer gap-1.5"
                >
                  {loadingPlanId === currentPlanOption.id && (
                    <Loader2 className="size-3.5 animate-spin" />
                  )}
                  Regularizar agora
                </Button>
                {planData.isManagedManually && (
                  <Button
                    asChild
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-xl h-9 px-3 text-xs border-orange-500/30 bg-white/80 dark:bg-background"
                  >
                    <a href={supportWhatsappUrl} target="_blank" rel="noopener noreferrer">
                      Já paguei!
                    </a>
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* BLOCO 1: RESUMO MINIMALISTA DA ASSINATURA */}
          <section
            aria-label="Resumo da assinatura"
            className="rounded-2xl border border-zinc-200 bg-white dark:border-border dark:bg-card divide-y divide-zinc-100 dark:divide-border/60"
          >
            {/* Linha 1: Identidade do plano + Gasto ativo */}
            <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-zinc-500 dark:text-muted-foreground">
                  {summaryMicroLabel}
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-foreground">
                    {summaryHeadline}
                  </h1>
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    <span
                      className={cn("size-2 rounded-full shrink-0", statusDot.dotClass)}
                      aria-hidden="true"
                    />
                    {statusDot.label}
                  </span>
                </div>
                <p className="text-sm text-zinc-500 dark:text-muted-foreground">
                  {summarySubtitle}
                </p>
              </div>

              <div className="flex flex-col sm:items-end shrink-0">
                {planData.isMasterExempt ? (
                  <>
                    <span className="text-2xl sm:text-3xl font-semibold tracking-[-0.04em] text-zinc-950 dark:text-foreground">
                      Isento
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-muted-foreground">
                      Acesso irrestrito
                    </span>
                  </>
                ) : isActive ? (
                  <>
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl sm:text-3xl font-semibold tracking-[-0.04em] text-zinc-950 dark:text-foreground">
                        {formatBRL(planData.activeCyclePrice)}
                      </span>
                      <span className="text-xs text-zinc-500 dark:text-muted-foreground">
                        / {planData.billingCycle === "yearly" ? "ano" : "mês"}
                      </span>
                    </div>
                    <span className="text-xs text-zinc-500 dark:text-muted-foreground">
                      {planData.billingCycle === "yearly"
                        ? `Equivalente a ${formatBRL(planData.activeMonthlySpend)}/mês`
                        : "Gasto ativo mensal"}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-2xl sm:text-3xl font-semibold tracking-[-0.04em] text-zinc-950 dark:text-foreground">
                      R$ 0,00
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-muted-foreground">
                      Sem cobrança ativa
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Linha 2: Uso e limites atuais (3 colunas limpas) */}
            <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-3 gap-6">
              {/* Coluna 1: Profissionais / Progresso do Trial */}
              <div className="flex flex-col gap-2">
                {isTrial ? (
                  <>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-500 dark:text-muted-foreground">
                        Período de teste
                      </span>
                      <span className="font-semibold text-zinc-950 dark:text-foreground">
                        {trialDaysLeft > 0
                          ? `Restam ${trialDaysLeft} de 14 dias`
                          : "0 de 14 dias"}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          trialDaysLeft <= 3 ? "bg-amber-500" : "bg-lime-400"
                        )}
                        style={{ width: `${trialProgressPercent}%` }}
                      />
                    </div>
                    <span className="text-xs text-zinc-500 dark:text-muted-foreground">
                      {planData.usage.activeProfessionals} profissionais ativos agora
                    </span>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-500 dark:text-muted-foreground">
                        Profissionais
                      </span>
                      <span className="font-semibold text-zinc-950 dark:text-foreground">
                        {planData.usage.activeProfessionals} de{" "}
                        {currentLimits.maxProfessionals}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          profOverOrAtLimit ? "bg-amber-500" : "bg-lime-400"
                        )}
                        style={{ width: `${profPercent}%` }}
                      />
                    </div>
                    <span className="text-xs text-zinc-500 dark:text-muted-foreground">
                      {planData.usage.totalProfessionals} cadastrados no total
                    </span>
                  </>
                )}
              </div>

              {/* Coluna 2: Pacotes por cliente */}
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-zinc-500 dark:text-muted-foreground">
                  Pacotes por cliente
                </span>
                <span className="text-sm font-semibold text-zinc-950 dark:text-foreground">
                  {currentLimits.maxActivePackagesPerClient === null
                    ? "Sem limite"
                    : `Até ${currentLimits.maxActivePackagesPerClient}`}
                </span>
                <span className="text-xs text-zinc-500 dark:text-muted-foreground">
                  {planData.usage.totalClients} clientes cadastrados
                </span>
              </div>

              {/* Coluna 3: Recursos incluídos */}
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-zinc-500 dark:text-muted-foreground">
                  Recursos incluídos
                </span>
                <span className="text-sm font-semibold text-zinc-950 dark:text-foreground">
                  {getSummaryFeaturesLine(planData.effectivePlan)}
                </span>
                <span className="text-xs text-zinc-500 dark:text-muted-foreground">
                  {isBlockedStatus
                    ? "Acesso restrito até a regularização"
                    : "Todos os recursos do plano liberados"}
                </span>
              </div>
            </div>

            {/* Linha 3: Rodapé com origem e ações intuitivas */}
            <div className="px-5 py-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-xs text-zinc-500 dark:text-muted-foreground">
                {originLabel}
              </span>

              <div className="flex flex-wrap items-center gap-2">
                {isActive && !planData.isMasterExempt && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      onClick={scrollToPlans}
                      className="rounded-xl h-9 px-4 text-xs font-semibold bg-lime-300 text-zinc-950 hover:bg-lime-400 cursor-pointer"
                    >
                      Alterar plano
                    </Button>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isSyncing}
                          className="rounded-xl h-9 px-3 text-xs gap-1.5 cursor-pointer"
                        >
                          {isSyncing && (
                            <Loader2 className="size-3.5 animate-spin" />
                          )}
                          Gerenciar
                          <ChevronDown className="size-3.5 text-muted-foreground" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-60">
                        {planData.stripeCustomerId && (
                          <DropdownMenuItem
                            onClick={handleOpenBillingPortal}
                            disabled={isOpeningPortal}
                            className="cursor-pointer text-xs"
                          >
                            {isOpeningPortal ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <ExternalLink className="size-3.5" />
                            )}
                            Portal de cobrança e faturas
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          onClick={handleManualSync}
                          disabled={isSyncing}
                          className="cursor-pointer text-xs"
                        >
                          <RefreshCw className="size-3.5" />
                          Verificar status do pagamento
                        </DropdownMenuItem>
                        {planData.adminRole === "OWNER" &&
                          Boolean(
                            planData.stripeSubscriptionId || planData.mpSubscriptionId
                          ) && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setCancelDialogOpen(true)}
                                className="cursor-pointer text-xs"
                              >
                                <XCircle className="size-3.5" />
                                Cancelar assinatura
                              </DropdownMenuItem>
                            </>
                          )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                )}

                {isTrial && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      onClick={scrollToPlans}
                      className="rounded-xl h-9 px-4 text-xs font-semibold bg-lime-300 text-zinc-950 hover:bg-lime-400 cursor-pointer"
                    >
                      Escolher um plano
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleManualSync}
                      disabled={isSyncing}
                      className="rounded-xl h-9 px-3 text-xs text-zinc-600 dark:text-muted-foreground cursor-pointer gap-1.5"
                    >
                      {isSyncing && <Loader2 className="size-3.5 animate-spin" />}
                      Já assinei? Verificar
                    </Button>
                  </>
                )}

                {isBlockedStatus && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      disabled={Boolean(loadingPlanId)}
                      onClick={() =>
                        handleSelectPlan(currentPlanOption, planData.billingCycle)
                      }
                      className="rounded-xl h-9 px-4 text-xs font-semibold bg-lime-300 text-zinc-950 hover:bg-lime-400 cursor-pointer gap-1.5"
                    >
                      {loadingPlanId === currentPlanOption.id && (
                        <Loader2 className="size-3.5 animate-spin" />
                      )}
                      Reativar {currentPlanMeta.name}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleManualSync}
                      disabled={isSyncing}
                      className="rounded-xl h-9 px-3 text-xs cursor-pointer gap-1.5"
                    >
                      {isSyncing && <Loader2 className="size-3.5 animate-spin" />}
                      Já paguei, verificar
                    </Button>
                  </>
                )}
              </div>
            </div>
          </section>

          {/* BLOCO 2: TABELA UNIFICADA DE PLANOS E RECURSOS (COM TOGGLE MENSAL / ANUAL INTEGRADO) */}
          <section
            id="plan-comparison"
            aria-labelledby="comparison-heading"
            className="flex flex-col gap-5 scroll-mt-6"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2
                  id="comparison-heading"
                  className="text-xl font-semibold tracking-tight text-zinc-950 dark:text-foreground"
                >
                  O que está incluído em cada plano
                </h2>
                <p className="mt-1 text-sm text-zinc-500 dark:text-muted-foreground">
                  Compare os recursos e troque de plano ou ciclo quando precisar.
                </p>
              </div>

              {/* Seletor Mensal / Anual integrado diretamente à tabela */}
              <div
                className="inline-flex w-fit items-center gap-1 rounded-full border border-zinc-200 bg-white p-1 dark:border-border dark:bg-card"
                aria-label="Periodicidade de cobrança"
              >
                <button
                  type="button"
                  aria-pressed={billingCycle === "monthly"}
                  onClick={() => setBillingCycle("monthly")}
                  className={cn(
                    "rounded-full px-4 py-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer",
                    billingCycle === "monthly"
                      ? "bg-zinc-950 text-white dark:bg-white dark:text-zinc-950"
                      : "text-zinc-500 hover:text-zinc-950 dark:text-muted-foreground dark:hover:text-foreground"
                  )}
                >
                  Mensal
                </button>
                <button
                  type="button"
                  aria-pressed={billingCycle === "yearly"}
                  onClick={() => setBillingCycle("yearly")}
                  className={cn(
                    "flex items-center gap-2 rounded-full px-4 py-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer",
                    billingCycle === "yearly"
                      ? "bg-zinc-950 text-white dark:bg-white dark:text-zinc-950"
                      : "text-zinc-500 hover:text-zinc-950 dark:text-muted-foreground dark:hover:text-foreground"
                  )}
                >
                  Anual
                  <span className="rounded-full bg-lime-200 px-2 py-0.5 text-[10px] font-semibold text-zinc-950">
                    2 meses grátis
                  </span>
                </button>
              </div>
            </div>

            {/* DESKTOP: Tabela comparativa unificada com preços e ações integrados */}
            <div className="hidden md:block overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-border dark:bg-card">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[740px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-border align-top">
                      <th
                        scope="col"
                        className="w-[37%] px-5 py-5 text-xs font-medium text-zinc-500 dark:text-muted-foreground align-bottom"
                      >
                        Recursos
                      </th>
                      {PLANS.map((plan) => {
                        const price =
                          billingCycle === "monthly"
                            ? plan.priceMonthly
                            : plan.priceYearly;
                        const isCurrentColumn =
                          isActive && plan.officialId === planData.plan;
                        const cta = getPlanCtaMeta(plan, billingCycle, planData);
                        const isLoading = loadingPlanId === plan.id;

                        return (
                          <th
                            key={plan.id}
                            scope="col"
                            className={cn(
                              "w-[21%] px-4 py-5 font-normal text-left",
                              isCurrentColumn &&
                              "bg-lime-50/70 dark:bg-lime-300/[0.04]"
                            )}
                          >
                            <div className="flex flex-col gap-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-zinc-950 dark:text-foreground">
                                  {plan.name}
                                </span>
                                {isCurrentColumn && (
                                  <span className="rounded-full bg-lime-200 px-2 py-0.5 text-[10px] font-semibold text-zinc-950">
                                    Atual
                                  </span>
                                )}
                              </div>

                              <div className="flex items-baseline gap-1">
                                <span className="text-2xl font-semibold tracking-[-0.03em] text-zinc-950 dark:text-foreground">
                                  R$ {price}
                                </span>
                                <span className="text-xs text-zinc-500 dark:text-muted-foreground">
                                  / {billingCycle === "monthly" ? "mês" : "ano"}
                                </span>
                              </div>

                              <div className="flex flex-col gap-0.5">
                                <p className="text-xs text-zinc-500 dark:text-muted-foreground">
                                  {plan.capacityLabel}
                                </p>
                              </div>

                              {cta.isCurrent ? (
                                <Button
                                  type="button"
                                  disabled
                                  size="sm"
                                  variant="outline"
                                  className="w-full rounded-xl h-9 border-lime-400/50 bg-lime-100/70 text-zinc-800 dark:bg-lime-300/10 dark:text-lime-200 text-xs font-semibold gap-1.5"
                                >
                                  <Check className="size-3.5" strokeWidth={2.5} />
                                  Plano atual
                                </Button>
                              ) : (
                                <InteractiveHoverButton
                                  type="button"
                                  disabled={Boolean(loadingPlanId)}
                                  onClick={() => handleSelectPlan(plan)}
                                  className={cn(
                                    "h-9 w-full rounded-xl border px-4 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400 focus-visible:ring-offset-2 disabled:opacity-60 disabled:pointer-events-none",
                                    cta.isPrimaryAction
                                      ? "border-zinc-800 bg-zinc-900 text-white dark:border-zinc-700 dark:bg-zinc-900"
                                      : "border-zinc-300 bg-white text-zinc-900 dark:border-border dark:bg-transparent dark:text-foreground",
                                  )}
                                  fillClassName="bg-lime-300"
                                  fillTextClassName="text-zinc-950"
                                >
                                  {isLoading ? "Conectando..." : cta.label}
                                </InteractiveHoverButton>
                              )}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {COMPARISON_SECTIONS.map((section) => (
                      <FragmentSection key={section.title} title={section.title}>
                        {section.rows.map((row) => (
                          <tr
                            key={row.label}
                            className="border-b border-zinc-100 last:border-0 dark:border-border/60"
                          >
                            <th
                              scope="row"
                              className="px-5 py-3.5 text-left text-sm font-medium text-zinc-700 dark:text-zinc-300"
                            >
                              {row.label}
                            </th>
                            {PLANS.map((plan) => {
                              const isCurrentColumn =
                                isActive && plan.officialId === planData.plan;

                              return (
                                <td
                                  key={plan.id}
                                  className={cn(
                                    "px-4 py-3.5 text-center",
                                    isCurrentColumn &&
                                    "bg-lime-50/40 dark:bg-lime-300/[0.03]"
                                  )}
                                >
                                  <ComparisonCell value={row.values[plan.id]} />
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </FragmentSection>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-zinc-200 dark:border-border">
                      <td className="px-5 py-4 text-xs font-medium text-zinc-500 dark:text-muted-foreground">
                        {isActive ? "Trocar ou gerenciar" : "Escolha seu plano"}
                      </td>
                      {PLANS.map((plan) => {
                        const isCurrentColumn =
                          isActive && plan.officialId === planData.plan;
                        const cta = getPlanCtaMeta(plan, billingCycle, planData);
                        const isLoading = loadingPlanId === plan.id;

                        return (
                          <td
                            key={plan.id}
                            className={cn(
                              "px-4 py-3.5 text-center",
                              isCurrentColumn &&
                              "bg-lime-50/40 dark:bg-lime-300/[0.03]"
                            )}
                          >
                            {cta.isCurrent ? (
                              <Button
                                type="button"
                                disabled
                                variant="outline"
                                size="sm"
                                className="w-full rounded-xl h-8 border-lime-400/50 bg-lime-100/70 text-zinc-800 dark:bg-lime-300/10 dark:text-lime-200 text-xs font-semibold"
                              >
                                Plano atual
                              </Button>
                            ) : (
                              <InteractiveHoverButton
                                type="button"
                                disabled={Boolean(loadingPlanId)}
                                onClick={() => handleSelectPlan(plan)}
                                className={cn(
                                  "h-9 w-full rounded-xl border px-4 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400 focus-visible:ring-offset-2 disabled:opacity-60 disabled:pointer-events-none",
                                  cta.isPrimaryAction
                                    ? "border-zinc-800 bg-zinc-900 text-white dark:border-zinc-700 dark:bg-zinc-900"
                                    : "border-zinc-300 bg-white text-zinc-900 dark:border-border dark:bg-transparent dark:text-foreground",
                                )}
                                fillClassName="bg-lime-300"
                                fillTextClassName="text-zinc-950"
                              >
                                {isLoading ? "Aguarde..." : cta.label}
                              </InteractiveHoverButton>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* MOBILE: Seletor segmentado compacto + checklist de recursos */}
            <div className="md:hidden flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-border dark:bg-card">
              <div
                className="grid grid-cols-3 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900"
                role="tablist"
                aria-label="Selecionar plano para comparar"
              >
                {PLANS.map((plan) => {
                  const selected = plan.id === mobilePlanId;
                  const isCurrentBadge =
                    isActive && plan.officialId === planData.plan;

                  return (
                    <button
                      key={plan.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setMobilePlanId(plan.id)}
                      className={cn(
                        "rounded-lg py-2 px-2 text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1",
                        selected
                          ? "bg-white text-zinc-950 shadow-xs dark:bg-card dark:text-foreground"
                          : "text-zinc-500 dark:text-muted-foreground"
                      )}
                    >
                      <span>{plan.shortName}</span>
                      {isCurrentBadge && (
                        <span
                          className="size-1.5 rounded-full bg-lime-500 shrink-0"
                          aria-label="Atual"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {(() => {
                const price =
                  billingCycle === "monthly"
                    ? activeMobilePlan.priceMonthly
                    : activeMobilePlan.priceYearly;
                const cta = getPlanCtaMeta(activeMobilePlan, billingCycle, planData);
                const isCurrentColumn =
                  isActive && activeMobilePlan.officialId === planData.plan;
                const isLoading = loadingPlanId === activeMobilePlan.id;

                return (
                  <div className="flex flex-col gap-5">
                    <div className="flex items-start justify-between gap-3 border-b border-zinc-100 dark:border-border/60 pb-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-semibold text-zinc-950 dark:text-foreground">
                            {activeMobilePlan.name}
                          </h3>
                          {isCurrentColumn && (
                            <span className="rounded-full bg-lime-200 px-2 py-0.5 text-[10px] font-semibold text-zinc-950">
                              Atual
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-zinc-500 dark:text-muted-foreground">
                          {activeMobilePlan.capacityLabel}
                        </p>
                      </div>

                      <div className="text-right">
                        <span className="text-2xl font-semibold tracking-[-0.03em] text-zinc-950 dark:text-foreground">
                          R$ {price}
                        </span>
                        <span className="ml-1 text-xs text-zinc-500 dark:text-muted-foreground">
                          / {billingCycle === "monthly" ? "mês" : "ano"}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-4">
                      {COMPARISON_SECTIONS.map((section) => (
                        <div key={section.title} className="space-y-2">
                          <h4 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500 dark:text-muted-foreground">
                            {section.title}
                          </h4>
                          <ul className="space-y-2">
                            {section.rows.map((row) => {
                              const val = row.values[activeMobilePlan.id];
                              const included = val !== false;
                              return (
                                <li
                                  key={row.label}
                                  className="flex items-center justify-between gap-3 text-xs"
                                >
                                  <span
                                    className={
                                      included
                                        ? "text-zinc-700 dark:text-zinc-200"
                                        : "text-zinc-400 dark:text-zinc-600"
                                    }
                                  >
                                    {row.label}
                                  </span>
                                  {typeof val === "string" ? (
                                    <span className="font-semibold text-zinc-950 dark:text-foreground shrink-0">
                                      {val}
                                    </span>
                                  ) : (
                                    <ComparisonCell value={val} />
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ))}
                    </div>

                    {cta.isCurrent ? (
                      <Button
                        type="button"
                        disabled
                        variant="outline"
                        className="w-full rounded-xl h-11 border-lime-400/50 bg-lime-100/70 text-zinc-800 dark:bg-lime-300/10 dark:text-lime-200 text-sm font-semibold gap-1.5"
                      >
                        <Check className="size-4" strokeWidth={2.5} />
                        Plano atual
                      </Button>
                    ) : (
                      <InteractiveHoverButton
                        type="button"
                        disabled={Boolean(loadingPlanId)}
                        onClick={() => handleSelectPlan(activeMobilePlan)}
                        className={cn(
                          "min-h-11 w-full rounded-xl border px-6 py-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400 focus-visible:ring-offset-2 disabled:opacity-60 disabled:pointer-events-none",
                          cta.isPrimaryAction
                            ? "border-zinc-800 bg-zinc-900 text-white dark:border-zinc-700 dark:bg-zinc-900"
                            : "border-zinc-300 bg-white text-zinc-900 dark:border-border dark:bg-transparent dark:text-foreground",
                        )}
                        fillClassName="bg-lime-300"
                        fillTextClassName="text-zinc-950"
                      >
                        {isLoading ? "Conectando..." : cta.label}
                      </InteractiveHoverButton>
                    )}
                  </div>
                );
              })()}
            </div>
          </section>

          {/* Modal de Escolha de Forma de Pagamento / Confirmação de Troca */}
          <Dialog
            open={Boolean(checkoutTarget)}
            onOpenChange={(open) => {
              if (!open && !loadingPlanId) setCheckoutTarget(null);
            }}
          >
            <DialogContent className="p-0 overflow-hidden rounded-2xl sm:max-w-[460px] gap-0 border-zinc-200 dark:border-border">
              {checkoutTarget && (
                <>
                  <DialogHeader className="bg-zinc-50/90 dark:bg-muted/30 border-b border-zinc-100 dark:border-border/60 p-5 sm:p-6 text-left">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-500 dark:text-muted-foreground">
                      {checkoutTarget.isPlanOrCycleSwitch
                        ? "Alteração de plano"
                        : "Assinatura Totten"}
                    </span>
                    <DialogTitle className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-foreground">
                      Escolha como pagar
                    </DialogTitle>
                    <DialogDescription className="sr-only">
                      Selecione a forma de pagamento para continuar para a Stripe.
                    </DialogDescription>

                    <div className="mt-3 rounded-xl border border-zinc-200/80 dark:border-border bg-white dark:bg-card p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        {checkoutTarget.isPlanOrCycleSwitch && (
                          <p className="text-[11px] text-zinc-500 dark:text-muted-foreground truncate">
                            {currentPlanMeta.name} →{" "}
                            <span className="font-medium text-zinc-900 dark:text-foreground">
                              {checkoutTarget.name}
                            </span>
                          </p>
                        )}
                        {!checkoutTarget.isPlanOrCycleSwitch && (
                          <p className="text-sm font-semibold text-zinc-950 dark:text-foreground truncate">
                            {checkoutTarget.name}
                          </p>
                        )}
                        <p className="text-xs text-zinc-500 dark:text-muted-foreground">
                          {checkoutTarget.cycle === "yearly"
                            ? "Anual · 2 meses grátis"
                            : "Mensal"}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-lg font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-foreground">
                          {formatBRL(
                            PLAN_PRICES[checkoutTarget.officialId][
                              checkoutTarget.cycle
                            ]
                          )}
                        </span>
                        <span className="block text-[11px] text-zinc-500 dark:text-muted-foreground">
                          /{checkoutTarget.cycle === "yearly" ? "ano" : "mês"}
                        </span>
                      </div>
                    </div>
                  </DialogHeader>

                  <div className="p-5 sm:p-6 space-y-4">
                    {planData.usage.activeProfessionals >
                      PLAN_LIMITS[checkoutTarget.officialId]
                        .maxProfessionals && (
                      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                        <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                        <span>
                          Você possui{" "}
                          <strong>
                            {planData.usage.activeProfessionals}
                          </strong>{" "}
                          profissionais ativos, mas o {checkoutTarget.name}{" "}
                          permite até{" "}
                          <strong>
                            {
                              PLAN_LIMITS[checkoutTarget.officialId]
                                .maxProfessionals
                            }
                          </strong>
                          . Ao concluir, os colaboradores excedentes serão
                          pausados automaticamente (sem excluir dados ou
                          histórico) e você poderá escolher quem manter ativo em
                          Equipe.
                        </span>
                      </div>
                    )}

                    <div
                      role="radiogroup"
                      aria-label="Forma de pagamento"
                      className="grid gap-2.5"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={chosenMethod === "subscription"}
                        disabled={Boolean(loadingPlanId)}
                        onClick={() => setChosenMethod("subscription")}
                        className={cn(
                          "w-full text-left rounded-xl border p-3.5 transition-all cursor-pointer disabled:opacity-60 flex items-start gap-3",
                          chosenMethod === "subscription"
                            ? "border-zinc-950 dark:border-lime-400 bg-zinc-50/70 dark:bg-lime-400/[0.06] ring-1 ring-zinc-950/10 dark:ring-lime-400/30"
                            : "border-zinc-200 dark:border-border bg-white dark:bg-card hover:border-zinc-300 dark:hover:border-zinc-700"
                        )}
                      >
                        <span
                          className={cn(
                            "mt-1 size-4 rounded-full border flex items-center justify-center shrink-0 transition-colors",
                            chosenMethod === "subscription"
                              ? "border-zinc-950 dark:border-lime-400"
                              : "border-zinc-300 dark:border-zinc-600"
                          )}
                          aria-hidden="true"
                        >
                          {chosenMethod === "subscription" && (
                            <span className="size-2 rounded-full bg-zinc-950 dark:bg-lime-400" />
                          )}
                        </span>

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-950 dark:text-foreground">
                              <CreditCard className="size-4 text-zinc-700 dark:text-zinc-300" />
                              Cartão de crédito
                            </span>
                            <span className="rounded-full bg-lime-200 px-2 py-0.5 text-[10px] font-semibold text-zinc-950 shrink-0">
                              Recomendado
                            </span>
                          </div>
                          <p className="text-xs text-zinc-500 dark:text-muted-foreground leading-relaxed">
                            Renovação automática · Aceita Apple Pay e Google Pay
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        role="radio"
                        aria-checked={chosenMethod === "pix"}
                        disabled={Boolean(loadingPlanId)}
                        onClick={() => setChosenMethod("pix")}
                        className={cn(
                          "w-full text-left rounded-xl border p-3.5 transition-all cursor-pointer disabled:opacity-60 flex items-start gap-3",
                          chosenMethod === "pix"
                            ? "border-zinc-950 dark:border-lime-400 bg-zinc-50/70 dark:bg-lime-400/[0.06] ring-1 ring-zinc-950/10 dark:ring-lime-400/30"
                            : "border-zinc-200 dark:border-border bg-white dark:bg-card hover:border-zinc-300 dark:hover:border-zinc-700"
                        )}
                      >
                        <span
                          className={cn(
                            "mt-1 size-4 rounded-full border flex items-center justify-center shrink-0 transition-colors",
                            chosenMethod === "pix"
                              ? "border-zinc-950 dark:border-lime-400"
                              : "border-zinc-300 dark:border-zinc-600"
                          )}
                          aria-hidden="true"
                        >
                          {chosenMethod === "pix" && (
                            <span className="size-2 rounded-full bg-zinc-950 dark:bg-lime-400" />
                          )}
                        </span>

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-950 dark:text-foreground">
                              <QrCode className="size-4 text-emerald-600 dark:text-emerald-400" />
                              Pix
                            </span>
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                              Instantâneo
                            </span>
                          </div>
                          <p className="text-xs text-zinc-500 dark:text-muted-foreground leading-relaxed">
                            QR Code na hora · Libera{" "}
                            {checkoutTarget.cycle === "yearly"
                              ? "1 ano"
                              : "30 dias"}{" "}
                            sem renovação automática
                          </p>
                        </div>
                      </button>
                    </div>

                    {checkoutTarget.isPlanOrCycleSwitch && (
                      <p className="text-[11px] text-zinc-500 dark:text-muted-foreground leading-relaxed">
                        Ao confirmar o novo pagamento, a assinatura anterior é
                        substituída automaticamente para evitar cobrança
                        duplicada.
                      </p>
                    )}
                  </div>

                  <div className="px-5 pb-5 sm:px-6 sm:pb-6 space-y-3">
                    <Button
                      type="button"
                      disabled={Boolean(loadingPlanId)}
                      onClick={() => {
                        const target = checkoutTarget;
                        const method = chosenMethod;
                        setCheckoutTarget(null);
                        startCheckout(target.planId, target.cycle, method);
                      }}
                      className="w-full h-11 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-lime-300 dark:text-zinc-950 dark:hover:bg-lime-400 font-semibold text-sm gap-2 cursor-pointer"
                    >
                      {loadingPlanId === checkoutTarget.planId ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          Redirecionando...
                        </>
                      ) : chosenMethod === "pix" ? (
                        <>
                          Gerar QR Code Pix
                          <ArrowRight className="size-4" />
                        </>
                      ) : (
                        <>
                          Continuar com Cartão
                          <ArrowRight className="size-4" />
                        </>
                      )}
                    </Button>

                    <div className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500 dark:text-muted-foreground">
                      <Lock className="size-3 shrink-0" />
                      <span>Pagamento seguro processado pela Stripe</span>
                    </div>
                  </div>
                </>
              )}
            </DialogContent>
          </Dialog>

          {/* Modal de Confirmação de Cancelamento */}
          <AlertDialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Cancelar assinatura atual?</AlertDialogTitle>
                <AlertDialogDescription>
                  Ao cancelar a assinatura do{" "}
                  <strong className="text-foreground">{currentPlanMeta.name}</strong>, as
                  próximas cobranças recorrentes serão interrompidas e o acesso da sua
                  organização será bloqueado. Você poderá reativar ou escolher outro plano
                  a qualquer momento nesta mesma página.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={isCancelling}>
                  Manter assinatura
                </AlertDialogCancel>
                <AlertDialogAction
                  disabled={isCancelling}
                  onClick={(e) => {
                    e.preventDefault();
                    handleConfirmCancel();
                  }}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  {isCancelling ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />
                      Cancelando...
                    </>
                  ) : (
                    "Confirmar cancelamento"
                  )}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </TabsContent>

        <TabsContent value="invoices" className="mt-0 focus-visible:outline-none">
          <section className="rounded-2xl border border-zinc-200 bg-white dark:border-border dark:bg-card overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-zinc-100 dark:border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-zinc-950 dark:text-foreground">
                  Histórico de Faturas
                </h2>
                <p className="text-xs sm:text-sm text-zinc-500 dark:text-muted-foreground">
                  Consulte cobranças e comprovantes da assinatura da sua organização.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {planData.stripeCustomerId && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isOpeningPortal}
                    onClick={handleOpenBillingPortal}
                    className="rounded-xl h-9 px-3 text-xs gap-1.5 w-fit cursor-pointer"
                  >
                    {isOpeningPortal ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="size-3.5" />
                    )}
                    Portal de cobrança
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loadingInvoices}
                  onClick={() => {
                    setInvoicesLoaded(false);
                  }}
                  className="rounded-xl h-9 px-3 text-xs gap-1.5 w-fit cursor-pointer"
                >
                  <RefreshCw className={cn("size-3.5", loadingInvoices && "animate-spin")} />
                  Atualizar faturas
                </Button>
              </div>
            </div>

            {loadingInvoices ? (
              <div className="p-5 sm:p-6 space-y-3">
                <Skeleton className="h-12 w-full rounded-xl" />
                <Skeleton className="h-12 w-full rounded-xl" />
                <Skeleton className="h-12 w-full rounded-xl" />
              </div>
            ) : invoices.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Receipt className="size-8 mx-auto text-muted-foreground/60" />
                <p className="text-sm font-medium text-foreground">
                  Nenhuma fatura registrada ainda
                </p>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  {isTrial
                    ? "Você está no período de teste gratuito. Suas faturas aparecerão aqui após a contratação de um plano."
                    : planData.isMasterExempt
                      ? "Esta conta possui acesso administrativo isento de cobrança."
                      : "Assim que um pagamento for confirmado, sua fatura será listada aqui."}
                </p>
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-zinc-100 dark:border-border/60 text-[11px] uppercase tracking-wider text-muted-foreground">
                        <th className="px-6 py-3.5 font-semibold">Data</th>
                        <th className="px-6 py-3.5 font-semibold">Plano</th>
                        <th className="px-6 py-3.5 font-semibold">Ciclo</th>
                        <th className="px-6 py-3.5 font-semibold">Valor</th>
                        <th className="px-6 py-3.5 font-semibold">Status</th>
                        <th className="px-6 py-3.5 font-semibold text-right">Comprovante</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-border/60 text-sm">
                      {invoices.map((inv) => {
                        const planLabel =
                          OFFICIAL_PLANS[inv.plan as OfficialPlan]?.name || inv.plan;
                        const statusMeta =
                          inv.status === "PAID"
                            ? { label: "Pago", className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20" }
                            : inv.status === "FAILED"
                              ? { label: "Falhou", className: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20" }
                              : inv.status === "REFUNDED"
                                ? { label: "Estornado", className: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/20" }
                                : { label: "Pendente", className: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20" };

                        return (
                          <tr key={inv.id} className="hover:bg-muted/20 transition-colors">
                            <td className="px-6 py-4 text-foreground font-medium">
                              {formatDatePtBr(inv.paidAt || inv.createdAt)}
                            </td>
                            <td className="px-6 py-4 text-muted-foreground">{planLabel}</td>
                            <td className="px-6 py-4 text-muted-foreground">
                              {inv.billingCycle === "yearly" ? "Anual" : "Mensal"}
                            </td>
                            <td className="px-6 py-4 font-semibold text-foreground">
                              {formatBRL(inv.amount)}
                            </td>
                            <td className="px-6 py-4">
                              <Badge variant="outline" className={statusMeta.className}>
                                {statusMeta.label}
                              </Badge>
                            </td>
                            <td className="px-6 py-4 text-right">
                              {inv.receiptUrl ? (
                                <a
                                  href={inv.receiptUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                >
                                  Ver recibo
                                  <ExternalLink className="size-3" />
                                </a>
                              ) : inv.mpPaymentId?.startsWith("PIX-") ||
                                inv.stripeInvoiceId?.startsWith("cs_") ? (
                                <span className="text-xs text-muted-foreground">
                                  Pix
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground font-mono">
                                  {inv.mpPaymentId
                                    ? `#${inv.mpPaymentId}`
                                    : inv.stripeInvoiceId
                                      ? `#${inv.stripeInvoiceId.slice(-8)}`
                                      : "—"}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden divide-y divide-zinc-100 dark:divide-border/60">
                  {invoices.map((inv) => {
                    const planLabel =
                      OFFICIAL_PLANS[inv.plan as OfficialPlan]?.name || inv.plan;
                    const isPaid = inv.status === "PAID";
                    return (
                      <div key={inv.id} className="p-4 flex items-center justify-between gap-3">
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-foreground">{planLabel}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatDatePtBr(inv.paidAt || inv.createdAt)} ·{" "}
                            {inv.billingCycle === "yearly" ? "Anual" : "Mensal"}
                          </p>
                        </div>
                        <div className="text-right space-y-1 flex flex-col items-end">
                          <p className="text-sm font-bold text-foreground">
                            {formatBRL(inv.amount)}
                          </p>
                          <div className="flex items-center gap-2">
                            {inv.receiptUrl && (
                              <a
                                href={inv.receiptUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                              >
                                Ver recibo
                                <ExternalLink className="size-2.5" />
                              </a>
                            )}
                            <Badge
                              variant="outline"
                              className={
                                isPaid
                                  ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20 text-[10px]"
                                  : "bg-amber-500/10 text-amber-600 border-amber-500/20 text-[10px]"
                              }
                            >
                              {isPaid ? "Pago" : inv.status}
                            </Badge>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function FragmentSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <>
      <tr className="border-b border-zinc-200 bg-zinc-50 dark:border-border dark:bg-muted/40">
        <th
          colSpan={4}
          className="px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-500 dark:text-muted-foreground"
        >
          {title}
        </th>
      </tr>
      {children}
    </>
  );
}
