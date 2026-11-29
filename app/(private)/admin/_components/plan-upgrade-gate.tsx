import Link from "next/link";
import { Lock } from "@boxicons/react";
import { ArrowRight, Check } from "lucide-react";
import {
  FEATURE_META,
  OFFICIAL_PLANS,
  type OfficialPlan,
  type PlanFeature,
} from "@/lib/plans";
import { Button } from "@/components/ui/button";

interface PlanUpgradeGateProps {
  feature: PlanFeature;
  currentPlan: OfficialPlan;
  isTrial?: boolean;
}

export function PlanUpgradeGate({
  feature,
  currentPlan,
  isTrial = false,
}: PlanUpgradeGateProps) {
  const meta = FEATURE_META[feature];
  const requiredPlanName = OFFICIAL_PLANS[meta.requiredPlan].name;
  const currentPlanLabel = isTrial
    ? "Período de teste (recursos do Plano Padrão)"
    : OFFICIAL_PLANS[currentPlan].name;

  return (
    <div className="flex flex-col gap-6 p-4 md:p-6 max-w-400 mx-auto w-full animate-in fade-in duration-500 min-h-[calc(100vh-140px)] justify-center">
      <div className="max-w-xl mx-auto w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-card p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-5">
          <div className="h-11 w-11 rounded-full bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700/70 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-zinc-700 dark:text-zinc-300" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">
              Recurso do {requiredPlanName}
            </p>
            <h2 className="text-lg sm:text-xl font-bold text-foreground tracking-tight">
              {meta.title}
            </h2>
          </div>
        </div>

        <p className="text-sm text-muted-foreground leading-relaxed mb-6">
          {meta.description}
        </p>

        <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200/80 dark:border-zinc-800 p-4 mb-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
            O que você libera com este módulo
          </p>
          <ul className="space-y-2.5">
            {meta.highlights.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2.5 text-sm text-foreground"
              >
                <span className="mt-0.5 h-4 w-4 rounded-full bg-lime-200 dark:bg-lime-400/20 text-zinc-900 dark:text-lime-300 flex items-center justify-center shrink-0">
                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-border/60">
          <p className="text-xs text-muted-foreground">
            Seu plano atual:{" "}
            <span className="font-semibold text-foreground">
              {currentPlanLabel}
            </span>
          </p>

          <Button
            asChild
            className="bg-lime-300 hover:bg-lime-400 text-zinc-950 font-semibold rounded-xl h-10 px-5 shadow-none"
          >
            <Link href="/admin/plan">
              Ver planos e fazer upgrade
              <ArrowRight className="w-4 h-4 ml-2" />
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
