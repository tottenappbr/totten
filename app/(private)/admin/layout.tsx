// app/admin/layout.tsx
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { AlertTriangle } from "lucide-react";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { AdminSidebar } from "./_components/AdminSidebar/admin-sidebar";
import { getSubscriptionStatusAction } from "./_actions/get-subscription-status";
import { SubscriptionBlockedView } from "./_components/subscription-blocked-view";
import type { PlanEntitlements } from "@/lib/plans";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();
  const isLogin = pathname === "/login";
  const isPlanPage = pathname.startsWith("/admin/plan");
  const isOwner = session?.user?.role === "OWNER";

  const [subscriptionState, setSubscriptionState] = useState<{
    isBlocked: boolean;
    isMemberDeactivated?: boolean;
    status?: "TRIAL" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "CANCELLED" | "INACTIVE";
    plan?: string;
    daysRemaining?: number;
    reason?: string;
    entitlements?: PlanEntitlements;
    currentPeriodEnd?: string | null;
    isOverdue?: boolean;
    isExpiringSoon?: boolean;
    overdueDays?: number;
    graceDaysLeft?: number | null;
    daysUntilDue?: number | null;
  } | null>(null);

  const orgId = session?.user?.organizationId;
  const userId = session?.user?.id;

  useEffect(() => {
    let active = true;
    setSubscriptionState(null);

    if (!orgId) {
      return () => {
        active = false;
      };
    }

    // Checa o status da assinatura em segundo plano
    getSubscriptionStatusAction().then((sub) => {
      if (!active) return;
      setSubscriptionState({
        isBlocked: Boolean(sub.isBlocked),
        isMemberDeactivated: Boolean(sub.isMemberDeactivated),
        status: sub.status,
        plan: sub.plan,
        daysRemaining: sub.daysRemaining,
        reason: sub.reason,
        entitlements: sub.entitlements,
        currentPeriodEnd: sub.currentPeriodEnd,
        isOverdue: sub.isOverdue,
        isExpiringSoon: sub.isExpiringSoon,
        overdueDays: sub.overdueDays,
        graceDaysLeft: sub.graceDaysLeft,
        daysUntilDue: sub.daysUntilDue,
      });
    }).catch(() => {
      if (!active) return;
      // Em caso de falha de conexão temporária, não bloqueia
      setSubscriptionState({ isBlocked: false });
    });

    return () => {
      active = false;
    };
  }, [pathname, orgId, userId]);

  // Se for login, renderiza apenas o conteúdo (sem sidebar)
  if (isLogin) {
    return <div className="min-h-screen bg-background">{children}</div>;
  }

  // Se estiver bloqueado:
  // - Colaborador pausado, conta CANCELLED ou não-owner bloqueado vê a tela de bloqueio em todas as páginas (inclusive /admin/plan)
  // - OWNER bloqueado por pendência/teste (não CANCELLED) é redirecionado automaticamente para /admin/plan
  const isSubscriptionBlocked =
    Boolean(subscriptionState?.isBlocked) &&
    !Boolean(subscriptionState?.isMemberDeactivated);
  const isCancelledAccount = subscriptionState?.status === "CANCELLED";
  const shouldRedirectOwnerToPlan =
    isSubscriptionBlocked && isOwner && !isPlanPage && !isCancelledAccount;
  const shouldBlockAccess =
    Boolean(subscriptionState?.isMemberDeactivated) ||
    (isSubscriptionBlocked && (isCancelledAccount || !isOwner || !isPlanPage));
  const showOverdueBanner =
    !shouldBlockAccess && !isPlanPage && isOwner && Boolean(subscriptionState?.isOverdue);

  useEffect(() => {
    if (shouldRedirectOwnerToPlan) {
      router.replace("/admin/plan");
    }
  }, [shouldRedirectOwnerToPlan, router]);

  const formattedDueDate = subscriptionState?.currentPeriodEnd
    ? new Date(subscriptionState.currentPeriodEnd).toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background">
        <AdminSidebar
          isBlocked={subscriptionState?.isBlocked}
          subscriptionPlan={subscriptionState?.plan}
          subscriptionStatus={subscriptionState?.status}
          daysRemaining={subscriptionState?.daysRemaining}
          entitlements={subscriptionState?.entitlements}
          isOverdue={subscriptionState?.isOverdue}
          isExpiringSoon={subscriptionState?.isExpiringSoon}
          overdueDays={subscriptionState?.overdueDays}
          graceDaysLeft={subscriptionState?.graceDaysLeft}
          daysUntilDue={subscriptionState?.daysUntilDue}
        />
        <SidebarInset className="flex flex-col flex-1">
          <main className="flex-1 overflow-y-auto custom-scrollbar">
            {showOverdueBanner && (
              <div className="border-b border-orange-500/25 bg-orange-500/10 px-4 py-2.5">
                <div className="max-w-400 mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-orange-900 dark:text-orange-200">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600 dark:text-orange-400" />
                    <span>
                      <strong>Assinatura vencida{formattedDueDate ? ` em ${formattedDueDate}` : ""}.</strong>{" "}
                      {(subscriptionState?.graceDaysLeft ?? 0) > 0
                        ? `Regularize em até ${subscriptionState?.graceDaysLeft} ${subscriptionState?.graceDaysLeft === 1 ? "dia" : "dias"} para evitar a suspensão do acesso.`
                        : "Regularize hoje para evitar a suspensão do acesso."}
                    </span>
                  </div>
                  <Link
                    href="/admin/plan"
                    className="inline-flex items-center justify-center rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-semibold px-3 py-1.5 text-xs shrink-0 transition-colors"
                  >
                    Regularizar agora
                  </Link>
                </div>
              </div>
            )}
            {shouldBlockAccess ? (
              <SubscriptionBlockedView
                reason={subscriptionState?.reason}
                status={subscriptionState?.status}
                isMemberDeactivated={subscriptionState?.isMemberDeactivated}
                isOwner={isOwner}
              />
            ) : (
              children
            )}
          </main>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}
