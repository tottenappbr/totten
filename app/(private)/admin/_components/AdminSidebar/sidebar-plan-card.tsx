"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "@boxicons/react";
import { motion, type MotionProps } from "motion/react";
import { cn } from "@/lib/utils";
import { useSidebar } from "@/components/ui/sidebar";
import { formatPlanShortName } from "@/lib/plans";

interface SidebarPlanCardProps {
  onNavigate?: () => void;
  isSystemOwner?: boolean;
  subscriptionPlan?: string;
  subscriptionStatus?: string;
  daysRemaining?: number;
  isOverdue?: boolean;
  isExpiringSoon?: boolean;
  overdueDays?: number;
  graceDaysLeft?: number | null;
  daysUntilDue?: number | null;
}

const animationProps: MotionProps = {
  initial: { "--x": "100%", scale: 0.98 } as any,
  animate: { "--x": "-100%", scale: 1 } as any,
  whileTap: { scale: 0.97 },
  transition: {
    repeat: Infinity,
    repeatType: "loop",
    repeatDelay: 1.5,
    type: "spring",
    stiffness: 20,
    damping: 15,
    mass: 2,
    scale: {
      type: "spring",
      stiffness: 200,
      damping: 5,
      mass: 0.5,
    },
  },
};

export function SidebarPlanCard({
  onNavigate,
  isSystemOwner = false,
  subscriptionPlan,
  subscriptionStatus,
  daysRemaining,
  isOverdue = false,
  isExpiringSoon = false,
  overdueDays = 0,
  graceDaysLeft,
  daysUntilDue,
}: SidebarPlanCardProps) {
  const pathname = usePathname();
  const { state, isMobile } = useSidebar();
  const isCollapsed = state === "collapsed" && !isMobile;
  const isPlanPage = pathname.startsWith("/admin/plan");

  // O dono do sistema não possui cartão de assinatura/plano.
  // Se a sidebar estiver recolhida (3rem de largura), também não renderizamos o botão.
  if (isCollapsed || isSystemOwner) {
    return null;
  }

  const normalizedStatus = (subscriptionStatus || "").toUpperCase();
  const isTrial = normalizedStatus === "TRIAL";
  const isBlockedStatus =
    normalizedStatus === "PAST_DUE" ||
    normalizedStatus === "SUSPENDED" ||
    normalizedStatus === "CANCELLED" ||
    normalizedStatus === "INACTIVE";
  const isActive = normalizedStatus === "ACTIVE";
  const hasAttentionAlert = isBlockedStatus || isOverdue;

  const badgeLabel = hasAttentionAlert
    ? isOverdue
      ? "Vencido"
      : "Pendente"
    : isActive
    ? formatPlanShortName(subscriptionPlan)
    : isTrial
    ? "Teste"
    : subscriptionPlan
    ? formatPlanShortName(subscriptionPlan)
    : "Plano";

  const subtitle = isOverdue
    ? `Venceu há ${overdueDays}d · Regularize`
    : isBlockedStatus
    ? "Regularizar assinatura"
    : isExpiringSoon && isActive
    ? daysUntilDue === 0
      ? "Vence hoje · Renove"
      : `Vence em ${daysUntilDue}d`
    : isActive
    ? "Plano ativo"
    : isTrial
    ? typeof daysRemaining === "number"
      ? daysRemaining > 0
        ? `${daysRemaining} dias de teste`
        : "Teste expirado"
      : "Período de teste"
    : "Gerenciar assinatura";

  return (
    <div className="px-3 py-1.5 w-full">
      <Link href="/admin/plan" prefetch={false} onClick={onNavigate} className="block w-full">
        <motion.div
          className={cn(
            "group relative flex w-full items-center justify-between overflow-hidden rounded-xl p-2.5 backdrop-blur-xl transition-all duration-300 ease-in-out hover:shadow-xs",
            hasAttentionAlert
              ? "bg-orange-500/10 hover:bg-orange-500/20 border border-orange-500/30"
              : isExpiringSoon && isActive
              ? "bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/25"
              : "bg-muted/40 hover:bg-muted/70",
            "dark:bg-[radial-gradient(circle_at_50%_0%,var(--primary)/12%_0%,transparent_70%)]",
            isPlanPage && "bg-primary/10 shadow-xs",
          )}
          {...animationProps}
        >
          {/* Conteúdo com efeito Shiny suave */}
          <span
            className="relative flex items-center justify-between w-full"
            style={{
              maskImage:
                "linear-gradient(-75deg,var(--primary) calc(var(--x) + 20%),transparent calc(var(--x) + 30%),var(--primary) calc(var(--x) + 100%))",
              WebkitMaskImage:
                "linear-gradient(-75deg,var(--primary) calc(var(--x) + 20%),transparent calc(var(--x) + 30%),var(--primary) calc(var(--x) + 100%))",
            }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {hasAttentionAlert && (
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-500 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-orange-500" />
                </span>
              )}
              <div className="flex flex-col min-w-0 text-left">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-foreground tracking-tight">
                    Meu Plano
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.2 text-[9px] font-semibold",
                      hasAttentionAlert
                        ? "bg-orange-500/20 text-orange-700 dark:text-orange-300"
                        : isExpiringSoon && isActive
                        ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                        : isActive
                        ? "bg-lime-200 text-zinc-950 dark:bg-lime-300/20 dark:text-lime-300"
                        : "bg-primary/15 text-primary"
                    )}
                  >
                    {badgeLabel}
                  </span>
                </div>
                <span className="truncate text-[10px] text-muted-foreground">
                  {subtitle}
                </span>
              </div>
            </div>

            <ChevronRight
              size="xs"
              className="text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground shrink-0"
            />
          </span>
        </motion.div>
      </Link>
    </div>
  );
}
