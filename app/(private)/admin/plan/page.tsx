import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AdminHeader } from "@/app/(private)/admin/_components/admin-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getMyPlanDetailsAction } from "./actions";
import { PlanManagementView } from "./_components/plan-management-view";

export const dynamic = "force-dynamic";

function PlanPageSkeleton() {
  return (
    <div className="flex flex-col gap-8 w-full">
      {/* Skeleton do card minimalista de assinatura */}
      <div className="rounded-2xl border border-zinc-200 bg-white dark:border-border dark:bg-card divide-y divide-zinc-100 dark:divide-border/60">
        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3.5 w-24 rounded-md" />
            <div className="flex items-center gap-3">
              <Skeleton className="h-7 w-40 rounded-lg" />
              <Skeleton className="h-4 w-20 rounded-md" />
            </div>
            <Skeleton className="h-4 w-60 rounded-md" />
          </div>
          <div className="flex flex-col sm:items-end gap-2">
            <Skeleton className="h-8 w-36 rounded-lg" />
            <Skeleton className="h-3.5 w-28 rounded-md" />
          </div>
        </div>

        <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="h-3.5 w-28 rounded-md" />
              <Skeleton className="h-5 w-32 rounded-md" />
              <Skeleton className="h-1.5 w-full rounded-full" />
            </div>
          ))}
        </div>

        <div className="px-5 py-4 sm:px-6 flex items-center justify-between gap-4">
          <Skeleton className="h-3.5 w-44 rounded-md" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-28 rounded-xl" />
            <Skeleton className="h-9 w-24 rounded-xl" />
          </div>
        </div>
      </div>

      {/* Skeleton da tabela unificada de comparação */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-6 w-72 rounded-md" />
            <Skeleton className="h-4 w-96 max-w-full rounded-md" />
          </div>
          <Skeleton className="h-10 w-52 rounded-full" />
        </div>

        <div className="rounded-2xl border border-zinc-200 bg-white dark:border-border dark:bg-card overflow-hidden">
          <div className="grid grid-cols-4 gap-4 p-5 border-b border-zinc-200 dark:border-border">
            <Skeleton className="h-5 w-24 rounded-md" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
          <div className="p-5 space-y-4">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-5 w-full rounded-md" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

async function PlanContent() {
  const data = await getMyPlanDetailsAction();

  if (!data) {
    redirect("/login");
  }

  return <PlanManagementView initialData={data} />;
}

export default function PlanPage() {
  return (
    <>
      <AdminHeader title="Meu Plano" />
      <div className="relative mx-auto flex min-h-[calc(100vh-100px)] w-full max-w-400 flex-col gap-8 bg-[#f7f7f5] p-4 pb-24 text-zinc-950 animate-in fade-in duration-500 md:p-6 md:pb-10 dark:bg-background dark:text-foreground">
        <Suspense fallback={<PlanPageSkeleton />}>
          <PlanContent />
        </Suspense>
      </div>
    </>
  );
}
