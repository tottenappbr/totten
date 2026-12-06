"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { getScopedStorageKey } from "@/lib/client/swr-cache";
import {
  type MasterClinicItem,
  type MasterInfraTelemetry,
  type MasterInvoiceItem,
  type MasterPaymentMethod,
  getMasterInfraTelemetry,
  recordManualSubscriptionPayment,
} from "@/app/actions/master";
import { OFFICIAL_PLANS, PLAN_PRICES, type OfficialPlan } from "@/lib/plans";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface MasterFinancialReportsProps {
  clinics: MasterClinicItem[];
  invoices: MasterInvoiceItem[];
  onInvoiceCreated?: (invoice: MasterInvoiceItem) => void;
}

interface ServiceTierPreset {
  id: string;
  label: string;
  amount: number;
  currency: "BRL" | "USD";
  note: string;
}

interface CostItem {
  id: string;
  name: string;
  note: string;
  amount: number;
  currency: "BRL" | "USD";
  enabled: boolean;
  isDefault?: boolean;
  tierId?: string;
}

interface StoredFinanceConfig {
  usdRate: number;
  stripeCardFeePercent: number;
  stripeCardFixedFee: number;
  stripePixFeePercent: number;
  taxPercent: number;
  goal: number;
  useRealStripeFees: boolean;
  costItems: CostItem[];
}

type SimPaymentMode = "card" | "pix" | "mixed" | "manual";

const SERVICE_TIERS: Record<string, ServiceTierPreset[]> = {
  "cloudflare-workers": [
    {
      id: "paid",
      label: "Workers Paid (US$ 5)",
      amount: 5,
      currency: "USD",
      note: "10 milhões de reqs incluídas",
    },
    {
      id: "custom",
      label: "Personalizado",
      amount: 5,
      currency: "USD",
      note: "Valor personalizado",
    },
  ],
  "neon-postgres": [
    {
      id: "free",
      label: "Free (US$ 0)",
      amount: 0,
      currency: "USD",
      note: "100 CU-h e 512 MB",
    },
    {
      id: "launch",
      label: "Launch (US$ 19)",
      amount: 19,
      currency: "USD",
      note: "300 CU-h e 10 GB",
    },
    {
      id: "scale",
      label: "Scale (US$ 69)",
      amount: 69,
      currency: "USD",
      note: "750 CU-h e 50 GB",
    },
    {
      id: "custom",
      label: "Personalizado",
      amount: 0,
      currency: "USD",
      note: "Valor personalizado",
    },
  ],
  "resend-email": [
    {
      id: "free",
      label: "Free (US$ 0)",
      amount: 0,
      currency: "USD",
      note: "Até 3.000 envios mensais",
    },
    {
      id: "pro",
      label: "Pro (US$ 20)",
      amount: 20,
      currency: "USD",
      note: "Até 50.000 envios mensais",
    },
    {
      id: "scale",
      label: "Scale (US$ 90)",
      amount: 90,
      currency: "USD",
      note: "Até 100.000 envios mensais",
    },
    {
      id: "custom",
      label: "Personalizado",
      amount: 0,
      currency: "USD",
      note: "Valor personalizado",
    },
  ],
  "cloudflare-r2": [
    {
      id: "free",
      label: "Free (US$ 0)",
      amount: 0,
      currency: "USD",
      note: "Até 10 GB grátis",
    },
    {
      id: "r2_50",
      label: "50 GB (~US$ 0,60)",
      amount: 0.6,
      currency: "USD",
      note: "Excedente de 40 GB",
    },
    {
      id: "r2_100",
      label: "100 GB (~US$ 1,35)",
      amount: 1.35,
      currency: "USD",
      note: "Excedente de 90 GB",
    },
    {
      id: "custom",
      label: "Personalizado",
      amount: 0,
      currency: "USD",
      note: "Valor personalizado",
    },
  ],
  "domain-br": [
    {
      id: "registro_br",
      label: "Anual (R$ 3,33)",
      amount: 3.33,
      currency: "BRL",
      note: "Registro.br rateado no mês",
    },
    {
      id: "custom",
      label: "Personalizado",
      amount: 3.33,
      currency: "BRL",
      note: "Valor personalizado",
    },
  ],
};

const DEFAULT_COST_ITEMS: CostItem[] = [
  {
    id: "cloudflare-workers",
    name: "Cloudflare Workers",
    note: "10 milhões de reqs incluídas",
    amount: 5,
    currency: "USD",
    enabled: true,
    isDefault: true,
    tierId: "paid",
  },
  {
    id: "neon-postgres",
    name: "Neon PostgreSQL",
    note: "100 CU-h e 512 MB",
    amount: 0,
    currency: "USD",
    enabled: true,
    isDefault: true,
    tierId: "free",
  },
  {
    id: "resend-email",
    name: "Resend E-mails",
    note: "Até 3.000 envios mensais",
    amount: 0,
    currency: "USD",
    enabled: true,
    isDefault: true,
    tierId: "free",
  },
  {
    id: "cloudflare-r2",
    name: "Cloudflare R2",
    note: "Até 10 GB grátis",
    amount: 0,
    currency: "USD",
    enabled: true,
    isDefault: true,
    tierId: "free",
  },
  {
    id: "domain-br",
    name: "Domínio totten.com.br",
    note: "Registro.br rateado no mês",
    amount: 3.33,
    currency: "BRL",
    enabled: true,
    isDefault: true,
    tierId: "registro_br",
  },
];

const DEFAULT_FINANCE_CONFIG: StoredFinanceConfig = {
  usdRate: 5.8,
  stripeCardFeePercent: 3.99,
  stripeCardFixedFee: 0.39,
  stripePixFeePercent: 1.19,
  taxPercent: 0,
  goal: 5000,
  useRealStripeFees: true,
  costItems: DEFAULT_COST_ITEMS,
};

const STORAGE_KEY_FINANCE_V4 = "totten_master_finance_v4";
const STORAGE_KEY_FINANCE_V3 = "totten_master_finance_v3";

function getClinicMonthlyValue(clinic: MasterClinicItem): number {
  const prices = PLAN_PRICES[clinic.plan] ?? PLAN_PRICES.BASIC;
  return clinic.billing_cycle === "yearly"
    ? Number((prices.yearly / 12).toFixed(2))
    : prices.monthly;
}

function toMonthKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function formatMonthInfo(monthKey: string): {
  key: string;
  label: string;
  shortLabel: string;
} {
  const [yStr, mStr] = monthKey.split("-");
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, 1));
  const labelRaw = d.toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const shortRaw = d.toLocaleDateString("pt-BR", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
  return {
    key: monthKey,
    label: labelRaw.charAt(0).toUpperCase() + labelRaw.slice(1),
    shortLabel: shortRaw.replace(".", ""),
  };
}

function getEndOfMonthUtc(monthKey: string): Date {
  const [yStr, mStr] = monthKey.split("-");
  return new Date(Date.UTC(Number(yStr), Number(mStr), 0, 23, 59, 59, 999));
}

function formatBRL(val: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(val);
}

function formatPaymentMethodLabel(method: MasterPaymentMethod): string {
  switch (method) {
    case "stripe_card":
      return "Cartão Stripe";
    case "stripe_pix":
      return "Pix Stripe";
    case "mercadopago":
      return "Mercado Pago";
    default:
      return "Manual";
  }
}

function estimateInfraForScale(
  totalClients: number,
  usdRate: number,
  baseInfraBrl: number,
): { infraBrl: number; tierSummary: string } {
  if (totalClients <= 20) {
    return {
      infraBrl: baseInfraBrl,
      tierSummary: "Estrutura atual suporta esta escala",
    };
  }
  if (totalClients <= 80) {
    return {
      infraBrl: baseInfraBrl + 19 * usdRate,
      tierSummary: "Inclui migração estimada para Neon Launch (+US$ 19)",
    };
  }
  if (totalClients <= 200) {
    return {
      infraBrl: baseInfraBrl + (69 + 20) * usdRate,
      tierSummary: "Inclui Neon Scale (+US$ 69) e Resend Pro (+US$ 20)",
    };
  }
  return {
    infraBrl: baseInfraBrl + (69 + 20 + 15) * usdRate,
    tierSummary: "Inclui Neon Scale + Resend Pro + folga R2 e Workers",
  };
}

function hydrateCostItems(rawItems?: CostItem[]): CostItem[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return DEFAULT_COST_ITEMS;
  }

  return rawItems.map((item) => {
    const presets = SERVICE_TIERS[item.id];
    if (!presets) return item;
    if (item.tierId) return item;
    const matched = presets.find(
      (p) =>
        p.id !== "custom" &&
        p.currency === item.currency &&
        Math.abs(p.amount - item.amount) < 0.02,
    );
    return {
      ...item,
      isDefault: true,
      tierId: matched ? matched.id : "custom",
    };
  });
}

export function MasterFinancialReports({
  clinics,
  invoices,
  onInvoiceCreated,
}: MasterFinancialReportsProps) {
  const { data: session } = useSession();
  const userScope = session?.user?.id
    ? `${session.user.organizationId ?? "no-org"}:${session.user.id}`
    : null;
  const financeKeyV4 = getScopedStorageKey(STORAGE_KEY_FINANCE_V4, userScope);
  const financeKeyV3 = getScopedStorageKey(STORAGE_KEY_FINANCE_V3, userScope);

  const currentMonthKey = useMemo(() => toMonthKey(new Date()), []);

  // Filtra empresas e faturas contabilizáveis
  const reportableClinics = useMemo(
    () => clinics.filter((c) => !c.exclude_from_reports),
    [clinics],
  );
  const excludedClinics = useMemo(
    () => clinics.filter((c) => c.exclude_from_reports),
    [clinics],
  );
  const excludedIds = useMemo(
    () => new Set(excludedClinics.map((c) => c.id)),
    [excludedClinics],
  );
  const reportableInvoices = useMemo(
    () => invoices.filter((inv) => !excludedIds.has(inv.organization_id)),
    [invoices, excludedIds],
  );

  // Meses exibidos: APENAS mês atual + meses com pagamentos registrados
  const availableMonths = useMemo(() => {
    const keys = new Set<string>([currentMonthKey]);
    for (const inv of reportableInvoices) {
      const k = toMonthKey(new Date(inv.paid_at));
      if (k) keys.add(k);
    }
    return Array.from(keys)
      .sort((a, b) => b.localeCompare(a))
      .map(formatMonthInfo);
  }, [currentMonthKey, reportableInvoices]);

  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);
  const [profitBasis, setProfitBasis] = useState<"mrr" | "cash">("mrr");
  const [chartTab, setChartTab] = useState<"history" | "projection">("history");

  useEffect(() => {
    if (!availableMonths.some((m) => m.key === selectedMonth)) {
      setSelectedMonth(availableMonths[0]?.key ?? currentMonthKey);
    }
  }, [availableMonths, selectedMonth, currentMonthKey]);

  // Telemetria real da infraestrutura e Stripe
  const [telemetry, setTelemetry] = useState<MasterInfraTelemetry | null>(null);
  const [loadingTelemetry, setLoadingTelemetry] = useState(true);

  const fetchTelemetry = useCallback(async (monthKey: string) => {
    setLoadingTelemetry(true);
    try {
      const res = await getMasterInfraTelemetry(monthKey);
      if (res.success && res.data) {
        setTelemetry(res.data);
      }
    } catch {
      // Silencioso para não bloquear o relatório
    } finally {
      setLoadingTelemetry(false);
    }
  }, []);

  useEffect(() => {
    void fetchTelemetry(selectedMonth);
  }, [selectedMonth, fetchTelemetry]);

  // Configuração financeira persistida
  const [config, setConfig] = useState<StoredFinanceConfig>(DEFAULT_FINANCE_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);

  // Novo custo customizado
  const [newCostName, setNewCostName] = useState("");
  const [newCostAmount, setNewCostAmount] = useState("");
  const [newCostCurrency, setNewCostCurrency] = useState<"BRL" | "USD">("BRL");
  const [showAddCost, setShowAddCost] = useState(false);

  // Projeção 12 meses
  const [projNewClientsPerMonth, setProjNewClientsPerMonth] = useState<number>(2);
  const [projDefaultPlan, setProjDefaultPlan] = useState<OfficialPlan>("MEDIUM");
  const [projMonthlyChurn, setProjMonthlyChurn] = useState<number>(3);

  // Simulador de escala
  const [simBasic, setSimBasic] = useState<number>(10);
  const [simMedium, setSimMedium] = useState<number>(15);
  const [simAdvanced, setSimAdvanced] = useState<number>(5);
  const [simPaymentMode, setSimPaymentMode] = useState<SimPaymentMode>("card");
  const [simAutoScaleInfra, setSimAutoScaleInfra] = useState<boolean>(true);

  // Modal de pagamento manual
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [manualOrgId, setManualOrgId] = useState<string>("");
  const [manualAmount, setManualAmount] = useState<string>("49.90");
  const [manualDate, setManualDate] = useState<string>(() =>
    new Date().toISOString().split("T")[0],
  );
  const [savingPayment, setSavingPayment] = useState(false);

  // Carregar configuração persistida
  useEffect(() => {
    setConfigLoaded(false);
    if (!financeKeyV4) {
      setConfig(DEFAULT_FINANCE_CONFIG);
      return;
    }

    try {
      const savedV4 = localStorage.getItem(financeKeyV4);
      if (savedV4) {
        const parsed = JSON.parse(savedV4) as Partial<StoredFinanceConfig>;
        setConfig({
          usdRate: Number(parsed.usdRate) > 0 ? Number(parsed.usdRate) : 5.8,
          stripeCardFeePercent:
            parsed.stripeCardFeePercent !== undefined
              ? Math.max(0, Number(parsed.stripeCardFeePercent) || 0)
              : 3.99,
          stripeCardFixedFee:
            parsed.stripeCardFixedFee !== undefined
              ? Math.max(0, Number(parsed.stripeCardFixedFee) || 0)
              : 0.39,
          stripePixFeePercent:
            parsed.stripePixFeePercent !== undefined
              ? Math.max(0, Number(parsed.stripePixFeePercent) || 0)
              : 1.19,
          taxPercent:
            parsed.taxPercent !== undefined
              ? Math.max(0, Number(parsed.taxPercent) || 0)
              : 0,
          goal: Number(parsed.goal) > 0 ? Number(parsed.goal) : 5000,
          useRealStripeFees: parsed.useRealStripeFees !== false,
          costItems: hydrateCostItems(parsed.costItems),
        });
      } else {
        const savedV3 = financeKeyV3 ? localStorage.getItem(financeKeyV3) : null;
        if (savedV3) {
          const parsedV3 = JSON.parse(savedV3) as Partial<StoredFinanceConfig>;
          setConfig({
            ...DEFAULT_FINANCE_CONFIG,
            ...parsedV3,
            useRealStripeFees: true,
            costItems: hydrateCostItems(parsedV3.costItems),
          });
        } else {
          setConfig(DEFAULT_FINANCE_CONFIG);
        }
      }
    } catch {
      setConfig(DEFAULT_FINANCE_CONFIG);
    } finally {
      setConfigLoaded(true);
    }
  }, [financeKeyV4, financeKeyV3]);

  useEffect(() => {
    if (!configLoaded || !financeKeyV4) return;
    try {
      localStorage.setItem(financeKeyV4, JSON.stringify(config));
    } catch {}
  }, [config, configLoaded, financeKeyV4]);

  useEffect(() => {
    if (!manualOrgId && reportableClinics.length > 0) {
      const firstActive =
        reportableClinics.find((c) => c.subscription_status === "ACTIVE") ??
        reportableClinics[0];
      setManualOrgId(firstActive.id);
      setManualAmount(getClinicMonthlyValue(firstActive).toFixed(2));
    }
  }, [manualOrgId, reportableClinics]);

  const computeFeeForPayment = (
    amount: number,
    method: MasterPaymentMethod,
  ): number => {
    if (amount <= 0) return 0;
    if (method === "stripe_card") {
      return (amount * config.stripeCardFeePercent) / 100 + config.stripeCardFixedFee;
    }
    if (method === "stripe_pix") {
      return (amount * config.stripePixFeePercent) / 100;
    }
    if (method === "mercadopago") {
      return (amount * config.stripeCardFeePercent) / 100;
    }
    return 0;
  };

  // Custo fixo de infraestrutura + excedente Cloudflare se detectado
  const infraCostsBRL = useMemo(() => {
    const baseBrl = config.costItems.reduce((sum, item) => {
      if (!item.enabled) return sum;
      const valueBrl =
        item.currency === "USD" ? item.amount * config.usdRate : item.amount;
      return sum + valueBrl;
    }, 0);
    const overageUsd = telemetry?.cloudflare.estimatedOverageUSD ?? 0;
    return baseBrl + overageUsd * config.usdRate;
  }, [config.costItems, config.usdRate, telemetry]);

  // Métricas do mês selecionado
  const selectedMonthMetrics = useMemo(() => {
    const isCurrentMonth = selectedMonth === currentMonthKey;
    const endOfMonth = getEndOfMonthUtc(selectedMonth);

    const activeClinicsInMonth = reportableClinics.filter((c) => {
      if (c.subscription_status !== "ACTIVE") return false;
      if (isCurrentMonth) return true;
      return new Date(c.created_at) <= endOfMonth;
    });

    const overdueClinics = reportableClinics.filter(
      (c) => c.is_overdue || c.subscription_status === "PAST_DUE",
    );
    const trialClinics = reportableClinics.filter(
      (c) => c.subscription_status === "TRIAL",
    );

    const basicClinics = activeClinicsInMonth.filter((c) => c.plan === "BASIC");
    const mediumClinics = activeClinicsInMonth.filter((c) => c.plan === "MEDIUM");
    const advancedClinics = activeClinicsInMonth.filter((c) => c.plan === "ADVANCED");

    const basicRevenue = basicClinics.reduce(
      (sum, c) => sum + getClinicMonthlyValue(c),
      0,
    );
    const mediumRevenue = mediumClinics.reduce(
      (sum, c) => sum + getClinicMonthlyValue(c),
      0,
    );
    const advancedRevenue = advancedClinics.reduce(
      (sum, c) => sum + getClinicMonthlyValue(c),
      0,
    );

    const mrr = Number((basicRevenue + mediumRevenue + advancedRevenue).toFixed(2));
    const arr = Number((mrr * 12).toFixed(2));

    const monthInvoices = reportableInvoices.filter(
      (inv) => toMonthKey(new Date(inv.paid_at)) === selectedMonth,
    );
    const cashReceived = Number(
      monthInvoices.reduce((sum, inv) => sum + inv.amount, 0).toFixed(2),
    );

    const entriesForFee =
      profitBasis === "cash"
        ? monthInvoices.map((inv) => ({
            amount: inv.amount,
            method: inv.payment_method,
          }))
        : activeClinicsInMonth.map((c) => ({
            amount: getClinicMonthlyValue(c),
            method: c.payment_method,
          }));

    let cardCount = 0;
    let cardVolume = 0;
    let cardFees = 0;
    let pixCount = 0;
    let pixVolume = 0;
    let pixFees = 0;
    let manualCount = 0;
    let manualVolume = 0;

    for (const entry of entriesForFee) {
      const fee = computeFeeForPayment(entry.amount, entry.method);
      if (entry.method === "stripe_card" || entry.method === "mercadopago") {
        cardCount++;
        cardVolume += entry.amount;
        cardFees += fee;
      } else if (entry.method === "stripe_pix") {
        pixCount++;
        pixVolume += entry.amount;
        pixFees += fee;
      } else {
        manualCount++;
        manualVolume += entry.amount;
      }
    }

    const canApplyRealStripeFee =
      profitBasis === "cash" &&
      config.useRealStripeFees &&
      Boolean(telemetry?.stripe.connected) &&
      (telemetry?.stripe.chargesCount ?? 0) > 0;

    const estimatedFees = Number((cardFees + pixFees).toFixed(2));
    const paymentFeesBRL = canApplyRealStripeFee
      ? telemetry!.stripe.realFeesBRL
      : estimatedFees;

    const revenueBase = profitBasis === "cash" ? cashReceived : mrr;
    const taxesBRL = Number(((revenueBase * config.taxPercent) / 100).toFixed(2));
    const totalCosts = Number(
      (infraCostsBRL + paymentFeesBRL + taxesBRL).toFixed(2),
    );
    const netProfit = Number((revenueBase - totalCosts).toFixed(2));
    const netMarginPercent =
      revenueBase > 0 ? Number(((netProfit / revenueBase) * 100).toFixed(1)) : 0;

    const arpu =
      activeClinicsInMonth.length > 0
        ? mrr / activeClinicsInMonth.length
        : 0;
    const revenueAtRisk = Number(
      overdueClinics
        .reduce((sum, c) => sum + getClinicMonthlyValue(c), 0)
        .toFixed(2),
    );
    const trialPotentialMin = trialClinics.length * PLAN_PRICES.BASIC.monthly;
    const trialPotentialMax = trialClinics.length * PLAN_PRICES.ADVANCED.monthly;

    const avgEffectiveFeeRate =
      revenueBase > 0 ? paymentFeesBRL / revenueBase : config.stripeCardFeePercent / 100;
    const netUnitMedium =
      PLAN_PRICES.MEDIUM.monthly *
      Math.max(0.1, 1 - avgEffectiveFeeRate - config.taxPercent / 100);
    const breakEvenClients =
      infraCostsBRL > 0 ? Math.ceil(infraCostsBRL / netUnitMedium) : 0;

    const progressPercent =
      config.goal > 0 ? Math.min(100, (mrr / config.goal) * 100) : 0;
    const remainingToGoal = Math.max(0, config.goal - mrr);

    return {
      activeCount: activeClinicsInMonth.length,
      basicCount: basicClinics.length,
      mediumCount: mediumClinics.length,
      advancedCount: advancedClinics.length,
      basicRevenue,
      mediumRevenue,
      advancedRevenue,
      mrr,
      arr,
      cashReceived,
      monthInvoices,
      revenueBase,
      paymentFeesBRL,
      usingRealStripeFee: canApplyRealStripeFee,
      taxesBRL,
      totalCosts,
      netProfit,
      netMarginPercent,
      cardCount,
      cardVolume,
      cardFees: Number(cardFees.toFixed(2)),
      pixCount,
      pixVolume,
      pixFees: Number(pixFees.toFixed(2)),
      manualCount,
      manualVolume,
      arpu,
      overdueCount: overdueClinics.length,
      revenueAtRisk,
      trialCount: trialClinics.length,
      trialPotentialMin,
      trialPotentialMax,
      breakEvenClients,
      progressPercent,
      remainingToGoal,
      neededBasic:
        remainingToGoal > 0
          ? Math.ceil(remainingToGoal / PLAN_PRICES.BASIC.monthly)
          : 0,
      neededMedium:
        remainingToGoal > 0
          ? Math.ceil(remainingToGoal / PLAN_PRICES.MEDIUM.monthly)
          : 0,
      neededAdvanced:
        remainingToGoal > 0
          ? Math.ceil(remainingToGoal / PLAN_PRICES.ADVANCED.monthly)
          : 0,
    };
  }, [
    selectedMonth,
    currentMonthKey,
    reportableClinics,
    reportableInvoices,
    profitBasis,
    config.stripeCardFeePercent,
    config.stripeCardFixedFee,
    config.stripePixFeePercent,
    config.taxPercent,
    config.goal,
    config.useRealStripeFees,
    infraCostsBRL,
    telemetry,
  ]);

  // Gráfico 1: histórico apenas dos meses com movimento
  const historyChartData = useMemo(() => {
    const selectedIndex = availableMonths.findIndex((m) => m.key === selectedMonth);
    const startIndex = selectedIndex >= 0 ? selectedIndex : 0;
    const windowMonths = availableMonths.slice(startIndex, startIndex + 6).reverse();

    return windowMonths.map((m) => {
      const endOfM = getEndOfMonthUtc(m.key);
      const isCur = m.key === currentMonthKey;

      const activeInM = reportableClinics.filter((c) => {
        if (c.subscription_status !== "ACTIVE") return false;
        if (isCur) return true;
        return new Date(c.created_at) <= endOfM;
      });

      const mrrMonth = activeInM.reduce(
        (sum, c) => sum + getClinicMonthlyValue(c),
        0,
      );

      const invoicesInM = reportableInvoices.filter(
        (inv) => toMonthKey(new Date(inv.paid_at)) === m.key,
      );
      const receivedMonth = invoicesInM.reduce((sum, inv) => sum + inv.amount, 0);

      const feesMonth =
        profitBasis === "cash"
          ? invoicesInM.reduce(
              (sum, inv) => sum + computeFeeForPayment(inv.amount, inv.payment_method),
              0,
            )
          : activeInM.reduce(
              (sum, c) =>
                sum + computeFeeForPayment(getClinicMonthlyValue(c), c.payment_method),
              0,
            );
      const baseMonth = profitBasis === "cash" ? receivedMonth : mrrMonth;
      const costsMonth = infraCostsBRL + feesMonth + (baseMonth * config.taxPercent) / 100;

      return {
        name: m.shortLabel,
        Previsto: Number(mrrMonth.toFixed(2)),
        Recebido: Number(receivedMonth.toFixed(2)),
        Custos: Number(costsMonth.toFixed(2)),
      };
    });
  }, [
    availableMonths,
    selectedMonth,
    currentMonthKey,
    reportableClinics,
    reportableInvoices,
    profitBasis,
    infraCostsBRL,
    config.stripeCardFeePercent,
    config.stripeCardFixedFee,
    config.stripePixFeePercent,
    config.taxPercent,
  ]);

  // Gráfico 2: Projeção próximos 12 meses
  const projectionChartData = useMemo(() => {
    const baseMrr = selectedMonthMetrics.mrr;
    const unitPrice = PLAN_PRICES[projDefaultPlan].monthly;
    const churnRate = Math.max(0, Math.min(50, projMonthlyChurn)) / 100;
    const avgFeeRate =
      selectedMonthMetrics.revenueBase > 0
        ? selectedMonthMetrics.paymentFeesBRL / selectedMonthMetrics.revenueBase
        : config.stripeCardFeePercent / 100;
    const totalRate = avgFeeRate + config.taxPercent / 100;

    const now = new Date();
    const rows: { name: string; Receita: number; Lucro: number }[] = [];

    let runningMrr = baseMrr;
    for (let i = 1; i <= 12; i++) {
      runningMrr = Math.max(
        0,
        runningMrr * (1 - churnRate) + projNewClientsPerMonth * unitPrice,
      );
      const totalCosts = infraCostsBRL + runningMrr * totalRate;
      const profit = runningMrr - totalCosts;

      const futureDate = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1),
      );
      const label = futureDate
        .toLocaleDateString("pt-BR", {
          month: "short",
          year: "2-digit",
          timeZone: "UTC",
        })
        .replace(".", "");

      rows.push({
        name: label,
        Receita: Number(runningMrr.toFixed(2)),
        Lucro: Number(profit.toFixed(2)),
      });
    }

    return rows;
  }, [
    selectedMonthMetrics.mrr,
    selectedMonthMetrics.revenueBase,
    selectedMonthMetrics.paymentFeesBRL,
    projDefaultPlan,
    projMonthlyChurn,
    projNewClientsPerMonth,
    infraCostsBRL,
    config.stripeCardFeePercent,
    config.taxPercent,
  ]);

  const projectedYearEndMrr =
    projectionChartData[projectionChartData.length - 1]?.Receita ?? 0;
  const projectedAccumulatedProfit = useMemo(
    () => projectionChartData.reduce((sum, r) => sum + r.Lucro, 0),
    [projectionChartData],
  );

  // Simulador com escalonamento automático de infraestrutura
  const simulationData = useMemo(() => {
    const totalClients = simBasic + simMedium + simAdvanced;
    const gross =
      simBasic * PLAN_PRICES.BASIC.monthly +
      simMedium * PLAN_PRICES.MEDIUM.monthly +
      simAdvanced * PLAN_PRICES.ADVANCED.monthly;

    let stripeFees = 0;
    if (simPaymentMode === "card") {
      stripeFees =
        (gross * config.stripeCardFeePercent) / 100 +
        totalClients * config.stripeCardFixedFee;
    } else if (simPaymentMode === "pix") {
      stripeFees = (gross * config.stripePixFeePercent) / 100;
    } else if (simPaymentMode === "mixed") {
      const cardRate = config.stripeCardFeePercent / 100;
      const pixRate = config.stripePixFeePercent / 100;
      stripeFees =
        gross * 0.5 * cardRate +
        totalClients * 0.5 * config.stripeCardFixedFee +
        gross * 0.5 * pixRate;
    }

    const scaleInfra = simAutoScaleInfra
      ? estimateInfraForScale(totalClients, config.usdRate, infraCostsBRL)
      : { infraBrl: infraCostsBRL, tierSummary: "Usando apenas infraestrutura fixa atual" };

    const tax = (gross * config.taxPercent) / 100;
    const totalCosts = scaleInfra.infraBrl + stripeFees + tax;
    const net = gross - totalCosts;
    const margin = gross > 0 ? (net / gross) * 100 : 0;

    return {
      totalClients,
      gross,
      stripeFees,
      infraBrl: scaleInfra.infraBrl,
      tierSummary: scaleInfra.tierSummary,
      net,
      margin,
    };
  }, [
    simBasic,
    simMedium,
    simAdvanced,
    simPaymentMode,
    simAutoScaleInfra,
    config.usdRate,
    infraCostsBRL,
    config.stripeCardFeePercent,
    config.stripeCardFixedFee,
    config.stripePixFeePercent,
    config.taxPercent,
  ]);

  const updateCostItem = (id: string, patch: Partial<CostItem>) => {
    setConfig((prev) => ({
      ...prev,
      costItems: prev.costItems.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));
  };

  const handleSelectCostTier = (itemId: string, tierId: string) => {
    const presets = SERVICE_TIERS[itemId];
    const preset = presets?.find((p) => p.id === tierId);
    if (!preset) return;
    if (preset.id === "custom") {
      updateCostItem(itemId, { tierId: "custom", note: "Valor personalizado" });
      return;
    }
    updateCostItem(itemId, {
      tierId: preset.id,
      amount: preset.amount,
      currency: preset.currency,
      note: preset.note,
    });
  };

  const removeCostItem = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      costItems: prev.costItems.filter((item) => item.id !== id),
    }));
  };

  const handleAddCostItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCostName.trim();
    const numeric = Number(newCostAmount.replace(",", "."));
    if (!trimmed || !Number.isFinite(numeric) || numeric < 0) {
      toast.error("Informe o nome e um valor válido.");
      return;
    }

    setConfig((prev) => ({
      ...prev,
      costItems: [
        ...prev.costItems,
        {
          id: `custom-${Date.now()}`,
          name: trimmed,
          note: "Custo personalizado",
          amount: numeric,
          currency: newCostCurrency,
          enabled: true,
        },
      ],
    }));
    setNewCostName("");
    setNewCostAmount("");
    setShowAddCost(false);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(manualAmount.replace(",", "."));
    if (!manualOrgId || !Number.isFinite(parsed) || parsed <= 0) {
      toast.error("Selecione a empresa e informe um valor válido.");
      return;
    }

    setSavingPayment(true);
    try {
      const selectedClinic = clinics.find((c) => c.id === manualOrgId);
      const res = await recordManualSubscriptionPayment({
        organizationId: manualOrgId,
        amount: parsed,
        paidAt: `${manualDate}T12:00:00.000Z`,
        plan: selectedClinic?.plan,
        billingCycle: selectedClinic?.billing_cycle,
      });

      if (res.success && res.invoice) {
        toast.success(res.message);
        onInvoiceCreated?.(res.invoice);
        setSelectedMonth(toMonthKey(new Date(res.invoice.paid_at)));
        setPaymentModalOpen(false);
      } else {
        toast.error(res.error || "Não foi possível registrar o pagamento.");
      }
    } catch {
      toast.error("Erro inesperado ao registrar pagamento.");
    } finally {
      setSavingPayment(false);
    }
  };

  const selectedMonthIndex = availableMonths.findIndex(
    (m) => m.key === selectedMonth,
  );
  const canGoPrevMonth =
    selectedMonthIndex >= 0 && selectedMonthIndex < availableMonths.length - 1;
  const canGoNextMonth = selectedMonthIndex > 0;

  return (
    <div className="flex flex-col gap-6 w-full animate-in fade-in duration-300">
      {/* Barra superior: apenas meses com movimentação + seletor de base */}
      <div className="rounded-2xl border border-border/60 bg-card p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            {availableMonths.length > 1 && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={!canGoPrevMonth}
                onClick={() => {
                  if (canGoPrevMonth) {
                    setSelectedMonth(availableMonths[selectedMonthIndex + 1].key);
                  }
                }}
                aria-label="Mês anterior"
                className="size-9 rounded-xl cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
            )}

            <Select value={selectedMonth} onValueChange={setSelectedMonth}>
              <SelectTrigger className="h-9 min-w-[180px] rounded-xl text-xs sm:text-sm font-medium bg-background">
                <SelectValue placeholder="Mês de referência" />
              </SelectTrigger>
              <SelectContent>
                {availableMonths.map((m) => (
                  <SelectItem key={m.key} value={m.key}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {availableMonths.length > 1 && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={!canGoNextMonth}
                onClick={() => {
                  if (canGoNextMonth) {
                    setSelectedMonth(availableMonths[selectedMonthIndex - 1].key);
                  }
                }}
                aria-label="Próximo mês"
                className="size-9 rounded-xl cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            )}
          </div>

          {excludedClinics.length > 0 && (
            <span
              className="inline-flex items-center rounded-xl border border-border/60 bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground"
              title={`Contas desconsideradas: ${excludedClinics.map((c) => c.name).join(", ")}`}
            >
              {excludedClinics.length}{" "}
              {excludedClinics.length === 1
                ? "conta de teste ignorada"
                : "contas de teste ignoradas"}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center rounded-xl border border-border/60 bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setProfitBasis("mrr")}
              title="Calcula lucro e taxas considerando o valor mensal de todas as assinaturas ativas"
              className={cn(
                "px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer",
                profitBasis === "mrr"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Receita prevista
            </button>
            <button
              type="button"
              onClick={() => setProfitBasis("cash")}
              title="Calcula lucro e taxas apenas sobre as faturas pagas no mês selecionado"
              className={cn(
                "px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer",
                profitBasis === "cash"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Recebido real
            </button>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={() => setPaymentModalOpen(true)}
            className="rounded-xl text-xs h-9 px-3.5 gap-1.5 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Registrar pagamento
          </Button>
        </div>
      </div>

      {/* 1. KPIs Principais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border/60 bg-card p-5 flex flex-col justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Receita prevista no mês
          </span>
          <div>
            <div className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums text-foreground">
              {formatBRL(selectedMonthMetrics.mrr)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {selectedMonthMetrics.activeCount}{" "}
              {selectedMonthMetrics.activeCount === 1
                ? "assinante ativo"
                : "assinantes ativos"}{" "}
              · anual {formatBRL(selectedMonthMetrics.arr)}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-5 flex flex-col justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Recebido real no mês
          </span>
          <div>
            <div className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums text-foreground">
              {formatBRL(selectedMonthMetrics.cashReceived)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {selectedMonthMetrics.monthInvoices.length}{" "}
              {selectedMonthMetrics.monthInvoices.length === 1
                ? "pagamento confirmado no mês"
                : "pagamentos confirmados no mês"}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-5 flex flex-col justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Custos e taxas
          </span>
          <div>
            <div className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums text-foreground">
              {formatBRL(selectedMonthMetrics.totalCosts)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Infra {formatBRL(infraCostsBRL)} ·{" "}
              {selectedMonthMetrics.usingRealStripeFee
                ? "Taxa real Stripe"
                : "Taxas est."}{" "}
              {formatBRL(selectedMonthMetrics.paymentFeesBRL)}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-border/60 bg-card p-5 flex flex-col justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Lucro líquido
          </span>
          <div>
            <div
              className={cn(
                "text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums",
                selectedMonthMetrics.netProfit >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400",
              )}
            >
              {formatBRL(selectedMonthMetrics.netProfit)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {profitBasis === "cash"
                ? "Calculado sobre o recebido real"
                : "Calculado sobre a receita prevista"}{" "}
              ({selectedMonthMetrics.netMarginPercent}%)
            </p>
          </div>
        </div>
      </div>

      {/* 2. Consumo real da infraestrutura (Banco, Cloudflare e Taxas Stripe) */}
      <section className="rounded-2xl border border-border/60 bg-card divide-y divide-border/50 overflow-hidden">
        <div className="px-5 py-4 sm:px-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Consumo real da infraestrutura
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Medição direta do banco de dados, volume da plataforma e taxas reais cobradas na Stripe
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loadingTelemetry}
            onClick={() => void fetchTelemetry(selectedMonth)}
            className="rounded-xl text-xs h-8 px-3 gap-1.5 cursor-pointer"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", loadingTelemetry && "animate-spin")}
            />
            Atualizar leitura
          </Button>
        </div>

        {loadingTelemetry && !telemetry ? (
          <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex flex-col gap-2.5">
                <Skeleton className="h-4 w-32 rounded-md" />
                <Skeleton className="h-7 w-40 rounded-md" />
                <Skeleton className="h-2 w-full rounded-full" />
              </div>
            ))}
          </div>
        ) : telemetry ? (
          <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Banco Neon PostgreSQL */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">
                  Banco PostgreSQL (Neon)
                </span>
                <span
                  className={cn(
                    "font-semibold tabular-nums",
                    telemetry.database.usagePercent >= 75
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-foreground",
                  )}
                >
                  {telemetry.database.sizeMB} MB de {telemetry.database.freeLimitMB} MB
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted/60 overflow-hidden">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    telemetry.database.usagePercent >= 75
                      ? "bg-amber-500"
                      : "bg-emerald-500",
                  )}
                  style={{
                    width: `${Math.max(2, telemetry.database.usagePercent)}%`,
                  }}
                />
              </div>
              <span className="text-[11px] text-muted-foreground">
                {telemetry.database.neonConnected &&
                telemetry.database.neonCuHoursUsed !== null
                  ? `Compute no mês: ${telemetry.database.neonCuHoursUsed} de ${telemetry.database.neonCuHoursLimit} CU-h`
                  : `${telemetry.database.usagePercent}% do limite gratuito · configure NEON_API_KEY para CU-h`}
              </span>
            </div>

            {/* Cloudflare Workers + Movimento real */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">
                  Cloudflare Workers
                </span>
                <span className="font-semibold tabular-nums text-foreground">
                  {telemetry.cloudflare.connected &&
                  telemetry.cloudflare.monthlyRequests !== null
                    ? `${telemetry.cloudflare.monthlyRequests.toLocaleString("pt-BR")} reqs`
                    : `${telemetry.cloudflare.platformAppointmentsThisMonth} agendamentos no mês`}
                </span>
              </div>
              {telemetry.cloudflare.connected &&
              telemetry.cloudflare.monthlyRequests !== null ? (
                <div className="h-2 w-full rounded-full bg-muted/60 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(
                          2,
                          (telemetry.cloudflare.monthlyRequests /
                            telemetry.cloudflare.includedRequests) *
                            100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              ) : (
                <div className="h-2 w-full rounded-full bg-muted/60 overflow-hidden">
                  <div className="h-full rounded-full bg-primary/40 w-1/4" />
                </div>
              )}
              <span className="text-[11px] text-muted-foreground">
                {telemetry.cloudflare.connected
                  ? telemetry.cloudflare.estimatedOverageUSD > 0
                    ? `Excedente estimado: US$ ${telemetry.cloudflare.estimatedOverageUSD.toFixed(2)}`
                    : "Dentro das 10M requisições do plano Paid"
                  : `${telemetry.cloudflare.platformTotalClients} clientes finais ativos · configure CLOUDFLARE_API_TOKEN para reqs`}
              </span>
            </div>

            {/* Stripe real */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">
                  Taxas reais na Stripe (mês)
                </span>
                <span className="font-semibold tabular-nums text-foreground">
                  {telemetry.stripe.connected
                    ? formatBRL(telemetry.stripe.realFeesBRL)
                    : "Não conectado"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>
                  {telemetry.stripe.connected
                    ? `${telemetry.stripe.chargesCount} cobrança(s) · bruto ${formatBRL(telemetry.stripe.grossBRL)} · líq. ${formatBRL(telemetry.stripe.netBRL)}`
                    : "Conecte STRIPE_SECRET_KEY para ler taxas reais"}
                </span>
              </div>
              {telemetry.stripe.connected && telemetry.stripe.chargesCount > 0 && (
                <label className="inline-flex items-center gap-2 text-[11px] text-foreground cursor-pointer pt-0.5">
                  <Switch
                    checked={config.useRealStripeFees}
                    onCheckedChange={(checked) =>
                      setConfig((prev) => ({
                        ...prev,
                        useRealStripeFees: checked,
                      }))
                    }
                  />
                  Usar taxa real no Recebido real
                </label>
              )}
            </div>
          </div>
        ) : null}
      </section>

      {/* 3. Indicadores de Saúde */}
      <div className="rounded-2xl border border-border/60 bg-card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border/50">
        <div className="p-4 sm:p-5 flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Ticket médio</span>
          <span className="text-lg font-semibold tabular-nums text-foreground">
            {formatBRL(selectedMonthMetrics.arpu)}
          </span>
          <span className="text-[11px] text-muted-foreground">
            Média por clínica ativa
          </span>
        </div>

        <div className="p-4 sm:p-5 flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Receita em risco</span>
          <span
            className={cn(
              "text-lg font-semibold tabular-nums",
              selectedMonthMetrics.revenueAtRisk > 0
                ? "text-orange-600 dark:text-orange-400"
                : "text-foreground",
            )}
          >
            {formatBRL(selectedMonthMetrics.revenueAtRisk)}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {selectedMonthMetrics.overdueCount}{" "}
            {selectedMonthMetrics.overdueCount === 1
              ? "assinatura em atraso"
              : "assinaturas em atraso"}
          </span>
        </div>

        <div className="p-4 sm:p-5 flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Em período de teste</span>
          <span className="text-lg font-semibold tabular-nums text-foreground">
            {selectedMonthMetrics.trialCount}
          </span>
          <span className="text-[11px] text-muted-foreground">
            Potencial de {formatBRL(selectedMonthMetrics.trialPotentialMin)} a{" "}
            {formatBRL(selectedMonthMetrics.trialPotentialMax)}
          </span>
        </div>

        <div className="p-4 sm:p-5 flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Ponto de equilíbrio</span>
          <span className="text-lg font-semibold tabular-nums text-foreground">
            {selectedMonthMetrics.netProfit >= 0 && selectedMonthMetrics.mrr > 0
              ? "Atingido"
              : selectedMonthMetrics.breakEvenClients > 0
                ? `${selectedMonthMetrics.breakEvenClients} clientes Padrão`
                : "Sem custo fixo"}
          </span>
          <span className="text-[11px] text-muted-foreground">
            Para cobrir {formatBRL(infraCostsBRL)} de infraestrutura
          </span>
        </div>
      </div>

      {/* 4. Gráficos: Histórico e Projeção 12 meses */}
      <section className="rounded-2xl border border-border/60 bg-card p-5 sm:p-6 flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              {chartTab === "history"
                ? "Evolução nos meses com movimento"
                : "Projeção de crescimento para 12 meses"}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {chartTab === "history"
                ? "Comparativo entre receita prevista, pagamentos recebidos e custos totais"
                : `Estimativa a partir da receita prevista atual (${formatBRL(selectedMonthMetrics.mrr)})`}
            </p>
          </div>

          <div className="inline-flex items-center rounded-xl border border-border/60 bg-muted/40 p-0.5 text-xs self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setChartTab("history")}
              className={cn(
                "px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer",
                chartTab === "history"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Histórico
            </button>
            <button
              type="button"
              onClick={() => setChartTab("projection")}
              className={cn(
                "px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer",
                chartTab === "projection"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Projeção 12 meses
            </button>
          </div>
        </div>

        {chartTab === "history" ? (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={historyChartData}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke="var(--border)"
                  opacity={0.5}
                />
                <XAxis
                  dataKey="name"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `R$ ${v}`}
                  tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  width={68}
                />
                <Tooltip
                  formatter={(value: number) => formatBRL(Number(value) || 0)}
                  contentStyle={{
                    borderRadius: "12px",
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--card)",
                    color: "var(--foreground)",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey="Previsto"
                  name="Receita prevista"
                  fill="#10b981"
                  radius={[6, 6, 0, 0]}
                  barSize={28}
                />
                <Bar
                  dataKey="Recebido"
                  name="Recebido real"
                  fill="#6366f1"
                  radius={[6, 6, 0, 0]}
                  barSize={28}
                />
                <Line
                  type="monotone"
                  dataKey="Custos"
                  name="Custos e taxas"
                  stroke="#f97316"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-xl border border-border/50 bg-muted/20 p-4 text-xs">
              <div className="flex flex-col gap-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Novos clientes por mês</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    +{projNewClientsPerMonth}
                  </span>
                </div>
                <Slider
                  value={[projNewClientsPerMonth]}
                  min={0}
                  max={25}
                  step={1}
                  onValueChange={([v]) => setProjNewClientsPerMonth(v)}
                />
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-muted-foreground">Plano predominante</span>
                <Select
                  value={projDefaultPlan}
                  onValueChange={(v) => setProjDefaultPlan(v as OfficialPlan)}
                >
                  <SelectTrigger className="h-8 rounded-lg text-xs bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BASIC">Plano Básico (R$ 29,90)</SelectItem>
                    <SelectItem value="MEDIUM">Plano Padrão (R$ 49,90)</SelectItem>
                    <SelectItem value="ADVANCED">Plano Avançado (R$ 89,90)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Cancelamento mensal</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {projMonthlyChurn}%
                  </span>
                </div>
                <Slider
                  value={[projMonthlyChurn]}
                  min={0}
                  max={20}
                  step={1}
                  onValueChange={([v]) => setProjMonthlyChurn(v)}
                />
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={projectionChartData}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="var(--border)"
                    opacity={0.5}
                  />
                  <XAxis
                    dataKey="name"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `R$ ${v}`}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    width={72}
                  />
                  <Tooltip
                    formatter={(value: number) => formatBRL(Number(value) || 0)}
                    contentStyle={{
                      borderRadius: "12px",
                      border: "1px solid var(--border)",
                      backgroundColor: "var(--card)",
                      color: "var(--foreground)",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="Receita"
                    name="Receita mensal"
                    stroke="#6366f1"
                    fill="#6366f1"
                    fillOpacity={0.14}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="Lucro"
                    name="Lucro líquido"
                    stroke="#10b981"
                    fill="#10b981"
                    fillOpacity={0.16}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/40 text-xs">
              <span className="text-muted-foreground">
                Receita prevista no 12º mês:{" "}
                <strong className="text-foreground tabular-nums">
                  {formatBRL(projectedYearEndMrr)}
                </strong>
              </span>
              <span className="text-muted-foreground">
                Lucro líquido acumulado em 12 meses:{" "}
                <strong
                  className={cn(
                    "tabular-nums",
                    projectedAccumulatedProfit >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-amber-600 dark:text-amber-400",
                  )}
                >
                  {formatBRL(projectedAccumulatedProfit)}
                </strong>
              </span>
            </div>
          </div>
        )}
      </section>

      {/* 5. Custos da Plataforma + Planos dos Serviços + Taxas Stripe + Receita por Plano */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Esquerda: Custos da Plataforma */}
        <section className="lg:col-span-7 rounded-2xl border border-border/60 bg-card divide-y divide-border/50 overflow-hidden">
          <div className="p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Custos da plataforma
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Escolha o plano de cada serviço que você usa ou personalize os valores
              </p>
            </div>

            <div className="flex items-center gap-2 text-xs shrink-0">
              <span className="text-muted-foreground">Dólar (USD):</span>
              <div className="flex items-center gap-1">
                <span className="text-muted-foreground">R$</span>
                <Input
                  type="number"
                  step="0.05"
                  min="1"
                  value={config.usdRate}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      usdRate: Math.max(1, parseFloat(e.target.value) || 5.8),
                    }))
                  }
                  className="h-8 w-20 text-xs font-medium rounded-lg bg-background tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="divide-y divide-border/40">
            {config.costItems.map((item) => {
              const convertedBrl =
                item.currency === "USD" ? item.amount * config.usdRate : item.amount;
              const tierOptions = SERVICE_TIERS[item.id];

              return (
                <div
                  key={item.id}
                  className={cn(
                    "px-5 py-3.5 sm:px-6 flex flex-col gap-2.5 transition-opacity",
                    !item.enabled && "opacity-55",
                  )}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <Switch
                        checked={item.enabled}
                        onCheckedChange={(checked) =>
                          updateCostItem(item.id, { enabled: checked })
                        }
                        aria-label={`Ativar ${item.name}`}
                      />
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs sm:text-sm font-medium text-foreground truncate">
                          {item.name}
                        </span>
                        <span className="text-[11px] text-muted-foreground truncate">
                          {item.note}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                      {tierOptions && (
                        <Select
                          value={item.tierId || "custom"}
                          onValueChange={(tierId) =>
                            handleSelectCostTier(item.id, tierId)
                          }
                        >
                          <SelectTrigger className="h-8 min-w-[148px] rounded-lg text-xs bg-background">
                            <SelectValue placeholder="Plano" />
                          </SelectTrigger>
                          <SelectContent>
                            {tierOptions.map((tier) => (
                              <SelectItem key={tier.id} value={tier.id}>
                                {tier.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}

                      <div className="inline-flex rounded-lg border border-border/60 bg-muted/40 p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() =>
                            updateCostItem(item.id, {
                              currency: "BRL",
                              tierId: "custom",
                            })
                          }
                          className={cn(
                            "px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer",
                            item.currency === "BRL"
                              ? "bg-background text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          R$
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateCostItem(item.id, {
                              currency: "USD",
                              tierId: "custom",
                            })
                          }
                          className={cn(
                            "px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer",
                            item.currency === "USD"
                              ? "bg-background text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          US$
                        </button>
                      </div>

                      <Input
                        type="number"
                        min="0"
                        step="0.5"
                        value={item.amount}
                        onChange={(e) =>
                          updateCostItem(item.id, {
                            amount: Math.max(0, parseFloat(e.target.value) || 0),
                            tierId: "custom",
                          })
                        }
                        className="h-8 w-18 text-xs font-medium rounded-lg bg-background text-right tabular-nums"
                      />

                      <span className="text-xs font-medium text-foreground min-w-[74px] text-right tabular-nums">
                        {item.enabled ? formatBRL(convertedBrl) : "—"}
                      </span>

                      {!item.isDefault && (
                        <button
                          type="button"
                          onClick={() => removeCostItem(item.id)}
                          aria-label={`Remover ${item.name}`}
                          className="text-muted-foreground hover:text-destructive p-1 rounded-md cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {showAddCost ? (
            <form
              onSubmit={handleAddCostItem}
              className="px-5 py-4 sm:px-6 bg-muted/20 flex flex-wrap items-center gap-2"
            >
              <Input
                value={newCostName}
                onChange={(e) => setNewCostName(e.target.value)}
                placeholder="Nome do custo (ex: Tráfego pago)"
                className="h-8 flex-1 min-w-[160px] rounded-lg text-xs bg-background"
                required
              />
              <Select
                value={newCostCurrency}
                onValueChange={(v) => setNewCostCurrency(v as "BRL" | "USD")}
              >
                <SelectTrigger className="h-8 w-[74px] rounded-lg text-xs bg-background">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="BRL">BRL</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                </SelectContent>
              </Select>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={newCostAmount}
                onChange={(e) => setNewCostAmount(e.target.value)}
                placeholder="Valor"
                className="h-8 w-24 rounded-lg text-xs bg-background tabular-nums"
                required
              />
              <Button type="submit" size="sm" className="h-8 rounded-lg text-xs cursor-pointer">
                Adicionar
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowAddCost(false)}
                className="h-8 rounded-lg text-xs cursor-pointer"
              >
                Cancelar
              </Button>
            </form>
          ) : (
            <div className="px-5 py-3 sm:px-6 bg-muted/10 flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowAddCost(true)}
                className="h-8 rounded-lg text-xs gap-1.5 px-2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar custo
              </Button>
              <span className="text-xs text-muted-foreground">
                Total fixo mensal:{" "}
                <strong className="text-foreground tabular-nums">
                  {formatBRL(infraCostsBRL)}
                </strong>
              </span>
            </div>
          )}

          {/* Taxas da Stripe por forma de pagamento + Impostos */}
          <div className="p-5 sm:px-6 bg-muted/15 flex flex-col gap-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                Taxas da Stripe por forma de pagamento
              </span>
              <span className="text-[11px] text-muted-foreground">
                Pagamentos manuais têm taxa zero
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex flex-col gap-1.5">
                <span className="text-muted-foreground font-medium">
                  Cartão Stripe (% e R$ fixo)
                </span>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min="0"
                    max="30"
                    step="0.01"
                    value={config.stripeCardFeePercent}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        stripeCardFeePercent: Math.max(
                          0,
                          parseFloat(e.target.value) || 0,
                        ),
                      }))
                    }
                    className="h-8 rounded-lg text-xs bg-background tabular-nums"
                  />
                  <Input
                    type="number"
                    min="0"
                    max="20"
                    step="0.01"
                    value={config.stripeCardFixedFee}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        stripeCardFixedFee: Math.max(
                          0,
                          parseFloat(e.target.value) || 0,
                        ),
                      }))
                    }
                    className="h-8 rounded-lg text-xs bg-background tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-muted-foreground font-medium">
                  Pix na Stripe (%)
                </span>
                <Input
                  type="number"
                  min="0"
                  max="30"
                  step="0.01"
                  value={config.stripePixFeePercent}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      stripePixFeePercent: Math.max(
                        0,
                        parseFloat(e.target.value) || 0,
                      ),
                    }))
                  }
                  className="h-8 rounded-lg text-xs bg-background tabular-nums"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-muted-foreground font-medium">
                  Reserva de impostos (%)
                </span>
                <Input
                  type="number"
                  min="0"
                  max="50"
                  step="0.5"
                  value={config.taxPercent}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      taxPercent: Math.max(
                        0,
                        parseFloat(e.target.value) || 0,
                      ),
                    }))
                  }
                  className="h-8 rounded-lg text-xs bg-background tabular-nums"
                />
              </div>
            </div>

            <div className="rounded-xl border border-border/50 bg-background/70 divide-y divide-border/40">
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  Cartão Stripe ({selectedMonthMetrics.cardCount})
                </span>
                <span className="tabular-nums text-foreground">
                  {formatBRL(selectedMonthMetrics.cardVolume)} ·{" "}
                  <strong className="text-orange-600 dark:text-orange-400">
                    -{formatBRL(selectedMonthMetrics.cardFees)}
                  </strong>{" "}
                  em taxas
                </span>
              </div>

              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  Pix Stripe ({selectedMonthMetrics.pixCount})
                </span>
                <span className="tabular-nums text-foreground">
                  {formatBRL(selectedMonthMetrics.pixVolume)} ·{" "}
                  <strong className="text-orange-600 dark:text-orange-400">
                    -{formatBRL(selectedMonthMetrics.pixFees)}
                  </strong>{" "}
                  em taxas
                </span>
              </div>

              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">
                  Manual direto ({selectedMonthMetrics.manualCount})
                </span>
                <span className="tabular-nums text-foreground">
                  {formatBRL(selectedMonthMetrics.manualVolume)} ·{" "}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    sem taxa
                  </strong>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Direita: Receita por Plano + Pagamentos do Mês */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <section className="rounded-2xl border border-border/60 bg-card p-5 sm:p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                Receita por plano
              </h3>
              <span className="text-xs text-muted-foreground tabular-nums">
                {selectedMonthMetrics.activeCount}{" "}
                {selectedMonthMetrics.activeCount === 1 ? "ativa" : "ativas"}
              </span>
            </div>

            <div className="flex flex-col gap-3.5 text-xs">
              {[
                {
                  label: OFFICIAL_PLANS.BASIC.name,
                  count: selectedMonthMetrics.basicCount,
                  revenue: selectedMonthMetrics.basicRevenue,
                  dot: "bg-blue-500",
                },
                {
                  label: OFFICIAL_PLANS.MEDIUM.name,
                  count: selectedMonthMetrics.mediumCount,
                  revenue: selectedMonthMetrics.mediumRevenue,
                  dot: "bg-purple-500",
                },
                {
                  label: OFFICIAL_PLANS.ADVANCED.name,
                  count: selectedMonthMetrics.advancedCount,
                  revenue: selectedMonthMetrics.advancedRevenue,
                  dot: "bg-emerald-500",
                },
              ].map((row) => {
                const share =
                  selectedMonthMetrics.mrr > 0
                    ? Math.round((row.revenue / selectedMonthMetrics.mrr) * 100)
                    : 0;

                return (
                  <div key={row.label} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 font-medium text-foreground">
                        <span className={cn("size-2 rounded-full", row.dot)} />
                        {row.label}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {row.count} {row.count === 1 ? "cliente" : "clientes"} ·{" "}
                        <strong className="text-foreground">
                          {formatBRL(row.revenue)}
                        </strong>
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-muted/60 overflow-hidden">
                      <div
                        className={cn("h-full rounded-full transition-all", row.dot)}
                        style={{ width: `${share}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-2xl border border-border/60 bg-card divide-y divide-border/50 overflow-hidden">
            <div className="px-5 py-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                Pagamentos registrados no mês
              </h3>
              <span className="text-xs font-medium text-foreground tabular-nums">
                {formatBRL(selectedMonthMetrics.cashReceived)}
              </span>
            </div>

            {selectedMonthMetrics.monthInvoices.length === 0 ? (
              <div className="p-6 text-center flex flex-col items-center gap-2">
                <p className="text-xs text-muted-foreground">
                  Nenhuma fatura paga registrada neste mês ainda.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPaymentModalOpen(true)}
                  className="rounded-xl text-xs h-8 cursor-pointer"
                >
                  Registrar recebimento manual
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-border/40 max-h-72 overflow-y-auto">
                {selectedMonthMetrics.monthInvoices.map((inv) => {
                  const fee = computeFeeForPayment(inv.amount, inv.payment_method);
                  const netAmount = Math.max(0, inv.amount - fee);

                  return (
                    <div
                      key={inv.id}
                      className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="font-medium text-foreground truncate">
                          {inv.organization_name}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {OFFICIAL_PLANS[inv.plan]?.shortName} ·{" "}
                          {new Date(inv.paid_at).toLocaleDateString("pt-BR")} ·{" "}
                          {formatPaymentMethodLabel(inv.payment_method)}
                        </span>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums block">
                          {formatBRL(inv.amount)}
                        </span>
                        {fee > 0 && (
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            líq. {formatBRL(netAmount)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* 6. Planejamento de Metas e Simulador de Escala */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-border/60 bg-card p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Meta mensal de receita
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Acompanhe quanto falta para atingir o objetivo definido
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Meta R$</span>
              <Input
                type="number"
                min="100"
                step="500"
                value={config.goal || ""}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    goal: Math.max(0, parseFloat(e.target.value) || 0),
                  }))
                }
                className="h-9 w-28 text-sm font-semibold rounded-xl bg-background tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-foreground tabular-nums">
                {selectedMonthMetrics.progressPercent.toFixed(1)}% alcançado
              </span>
              <span className="text-muted-foreground tabular-nums">
                {formatBRL(selectedMonthMetrics.mrr)} de {formatBRL(config.goal)}
              </span>
            </div>

            <div className="w-full h-2.5 bg-muted/60 rounded-full overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-all duration-500"
                style={{ width: `${selectedMonthMetrics.progressPercent}%` }}
              />
            </div>

            <p className="text-xs text-muted-foreground">
              {selectedMonthMetrics.remainingToGoal > 0
                ? `Faltam ${formatBRL(selectedMonthMetrics.remainingToGoal)} por mês para atingir a meta.`
                : "Meta mensal alcançada."}
            </p>
          </div>

          {selectedMonthMetrics.remainingToGoal > 0 && (
            <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-border/40 text-xs">
              <div className="rounded-xl bg-muted/30 p-3">
                <span className="text-[11px] text-muted-foreground block">
                  No Básico
                </span>
                <span className="text-base font-semibold tabular-nums text-foreground">
                  +{selectedMonthMetrics.neededBasic}
                </span>
              </div>
              <div className="rounded-xl bg-muted/30 p-3">
                <span className="text-[11px] text-muted-foreground block">
                  No Padrão
                </span>
                <span className="text-base font-semibold tabular-nums text-foreground">
                  +{selectedMonthMetrics.neededMedium}
                </span>
              </div>
              <div className="rounded-xl bg-muted/30 p-3">
                <span className="text-[11px] text-muted-foreground block">
                  No Avançado
                </span>
                <span className="text-base font-semibold tabular-nums text-foreground">
                  +{selectedMonthMetrics.neededAdvanced}
                </span>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-border/60 bg-card p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Simulador de escala
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Projete receita e lucro com escalonamento automático de infraestrutura
              </p>
            </div>

            <Select
              value={simPaymentMode}
              onValueChange={(v) => setSimPaymentMode(v as SimPaymentMode)}
            >
              <SelectTrigger className="h-8 w-[155px] rounded-xl text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="card">Cartão Stripe</SelectItem>
                <SelectItem value="pix">Pix Stripe</SelectItem>
                <SelectItem value="mixed">Metade Cartão e Pix</SelectItem>
                <SelectItem value="manual">Sem taxa</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-4 text-xs">
            <div className="flex flex-col gap-2">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">
                  Plano Básico (R$ 29,90)
                </span>
                <span className="font-semibold text-foreground tabular-nums">
                  {simBasic} clínicas
                </span>
              </div>
              <Slider
                value={[simBasic]}
                min={0}
                max={100}
                step={1}
                onValueChange={([v]) => setSimBasic(v)}
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">
                  Plano Padrão (R$ 49,90)
                </span>
                <span className="font-semibold text-foreground tabular-nums">
                  {simMedium} clínicas
                </span>
              </div>
              <Slider
                value={[simMedium]}
                min={0}
                max={100}
                step={1}
                onValueChange={([v]) => setSimMedium(v)}
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">
                  Plano Avançado (R$ 89,90)
                </span>
                <span className="font-semibold text-foreground tabular-nums">
                  {simAdvanced} clínicas
                </span>
              </div>
              <Slider
                value={[simAdvanced]}
                min={0}
                max={50}
                step={1}
                onValueChange={([v]) => setSimAdvanced(v)}
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-muted-foreground">
                Escalar infraestrutura automaticamente
              </span>
              <Switch
                checked={simAutoScaleInfra}
                onCheckedChange={setSimAutoScaleInfra}
              />
            </div>
          </div>

          <div className="rounded-xl border border-border/50 bg-muted/20 p-4 flex flex-col gap-3 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <span className="text-[11px] text-muted-foreground block">
                  Receita bruta
                </span>
                <span className="text-sm sm:text-base font-semibold tabular-nums text-foreground">
                  {formatBRL(simulationData.gross)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-muted-foreground block">
                  Infra e Stripe
                </span>
                <span className="text-sm sm:text-base font-semibold tabular-nums text-orange-600 dark:text-orange-400">
                  -{formatBRL(simulationData.infraBrl + simulationData.stripeFees)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-muted-foreground block">
                  Lucro líquido ({simulationData.margin.toFixed(0)}%)
                </span>
                <span
                  className={cn(
                    "text-sm sm:text-base font-semibold tabular-nums",
                    simulationData.net >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-destructive",
                  )}
                >
                  {formatBRL(simulationData.net)}
                </span>
              </div>
            </div>
            <span className="text-[11px] text-muted-foreground border-t border-border/40 pt-2">
              {simulationData.tierSummary} ({simulationData.totalClients} clínicas)
            </span>
          </div>
        </section>
      </div>

      {/* Modal: Registrar recebimento manual */}
      <Dialog open={paymentModalOpen} onOpenChange={setPaymentModalOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base">Registrar pagamento recebido</DialogTitle>
            <DialogDescription className="text-xs">
              Adicione um pagamento feito por fora (Pix direto ou transferência) para compor o recebido real no relatório.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRecordPayment} className="flex flex-col gap-4 mt-1 text-xs">
            <div className="flex flex-col gap-1.5">
              <label className="font-medium text-foreground">Empresa</label>
              <Select
                value={manualOrgId}
                onValueChange={(id) => {
                  setManualOrgId(id);
                  const found = clinics.find((c) => c.id === id);
                  if (found) {
                    setManualAmount(getClinicMonthlyValue(found).toFixed(2));
                  }
                }}
              >
                <SelectTrigger className="h-9 rounded-xl text-xs">
                  <SelectValue placeholder="Selecione a empresa" />
                </SelectTrigger>
                <SelectContent>
                  {clinics.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} ({OFFICIAL_PLANS[c.plan]?.shortName})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="font-medium text-foreground">Valor (R$)</label>
                <Input
                  type="number"
                  step="0.01"
                  min="1"
                  value={manualAmount}
                  onChange={(e) => setManualAmount(e.target.value)}
                  className="h-9 rounded-xl text-xs tabular-nums"
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="font-medium text-foreground">Data do pagamento</label>
                <Input
                  type="date"
                  value={manualDate}
                  onChange={(e) => setManualDate(e.target.value)}
                  className="h-9 rounded-xl text-xs"
                  required
                />
              </div>
            </div>

            <DialogFooter className="pt-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPaymentModalOpen(false)}
                className="rounded-xl text-xs h-9 cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={savingPayment}
                className="rounded-xl text-xs h-9 gap-1.5 cursor-pointer"
              >
                {savingPayment && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Salvar pagamento
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
