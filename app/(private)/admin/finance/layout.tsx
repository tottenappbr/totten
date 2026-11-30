// app/(private)/admin/finance/layout.tsx
"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import { AdminHeader } from "@/app/(private)/admin/_components/admin-header";
import { PlanUpgradeGate } from "@/app/(private)/admin/_components/plan-upgrade-gate";
import { getSubscriptionStatusAction } from "@/app/(private)/admin/_actions/get-subscription-status";
import { resolvePlanEntitlements, type PlanEntitlements } from "@/lib/plans";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dashboard,
  ArrowRightLeft,
  Wallet,
  Cog,
} from "@boxicons/react";

import { SWRConfig } from "swr";

const mobileNavItems = [
  { id: "/admin/finance/dashboard", label: "Dashboard", icon: Dashboard },
  { id: "/admin/finance/transactions", label: "Extrato", icon: ArrowRightLeft },
  { id: "/admin/finance/receivables", label: "A Receber", icon: Wallet },
  {
    id: "/admin/finance/settings",
    label: "Configurações",
    icon: Cog,
  },
];

export default function FinanceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  // 🛡️ Pegando a sessão para verificar as permissões
  const { data: session, status } = useSession();
  const [entitlements, setEntitlements] = useState<PlanEntitlements | null>(null);
  const [checkingPlan, setCheckingPlan] = useState(true);

  // 🛡️ LÓGICA DE PROTEÇÃO DE ROTA (RBAC)
  useEffect(() => {
    if (status === "loading") return; // Espera carregar

    const isOwner = session?.user?.role === "OWNER";
    const hasFinancePermission =
      session?.user?.permissions?.includes("FINANCE");

    // Se NÃO for Owner E NÃO tiver permissão de Finanças, expulsa para o Dashboard
    if (!isOwner && !hasFinancePermission) {
      router.replace("/admin/dashboard");
    }
  }, [session, status, router]);

  const orgId = session?.user?.organizationId;
  const userId = session?.user?.id;

  useEffect(() => {
    if (status !== "authenticated" || !orgId) return;

    let active = true;
    setEntitlements(null);
    setCheckingPlan(true);

    getSubscriptionStatusAction()
      .then((sub) => {
        if (!active) return;
        const resolved =
          sub.entitlements ??
          resolvePlanEntitlements({
            plan: sub.plan,
            status: sub.status,
            isMasterExempt: sub.isMasterExempt,
          });
        setEntitlements(resolved);
      })
      .catch(() => {
        if (!active) return;
        setEntitlements(resolvePlanEntitlements({ plan: "MEDIUM", status: "ACTIVE" }));
      })
      .finally(() => {
        if (active) setCheckingPlan(false);
      });

    return () => {
      active = false;
    };
  }, [pathname, status, orgId, userId]);

  const hideBottomNavRoutes: string[] = [];
  const shouldHideBottomNav = hideBottomNavRoutes.includes(pathname);

  // ⏳ Evita aquele "flash" na tela mostrando dados proibidos antes de validar
  if (status === "loading" || checkingPlan) {
    return (
      <>
        <AdminHeader title="Financeiro" />
        <div className="flex flex-col gap-6 p-4 md:p-6 max-w-400 mx-auto w-full">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
          </div>
          <Skeleton className="h-72 w-full rounded-2xl" />
        </div>
      </>
    );
  }

  // Trava de segurança final na renderização (RBAC)
  const isOwner = session?.user?.role === "OWNER";
  const hasFinancePermission = session?.user?.permissions?.includes("FINANCE");
  if (!isOwner && !hasFinancePermission) {
    return null; // Retorna nulo enquanto o useEffect faz o redirecionamento
  }

  // Trava de segurança por plano (Módulo Financeiro disponível a partir do Plano Básico)
  if (entitlements && !entitlements.hasFinance) {
    return (
      <>
        <AdminHeader title="Financeiro" />
        <PlanUpgradeGate
          feature="finance"
          currentPlan={entitlements.effectivePlan}
          isTrial={entitlements.isTrial}
        />
      </>
    );
  }

  return (
    <SWRConfig
      value={{
        revalidateOnFocus: false,
        revalidateOnReconnect: true,
        revalidateIfStale: true,
        dedupingInterval: 5000,
        keepPreviousData: false,
      }}
    >
      <div
        className={shouldHideBottomNav ? "w-full pb-6" : "w-full pb-24 md:pb-6"}
      >
        {children}
      </div>

      {!shouldHideBottomNav && (
        <div className="md:hidden">
          <MobileBottomNav
            items={mobileNavItems}
            activeId={pathname}
            onChange={(value) => router.push(value)}
          />
        </div>
      )}
    </SWRConfig>
  );
}
