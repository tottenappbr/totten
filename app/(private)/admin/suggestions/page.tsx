import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AdminHeader } from "@/app/(private)/admin/_components/admin-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentAdmin } from "@/lib/auth";
import { getMyOrganizationSuggestions } from "@/app/actions/suggestions";
import { SuggestionsView } from "./_components/suggestions-view";

export const dynamic = "force-dynamic";

function SuggestionsLoadingSkeleton() {
  return (
    <div className="flex flex-col gap-6 w-full">
      <div className="space-y-2">
        <Skeleton className="h-7 w-64 rounded-lg" />
        <Skeleton className="h-4 w-96 max-w-full rounded-md" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-border/60 bg-card p-5 md:p-6 space-y-5">
          <div className="space-y-2">
            <Skeleton className="h-4 w-24 rounded-md" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-14 rounded-xl" />
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-20 rounded-md" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-32 rounded-md" />
            <Skeleton className="h-36 w-full rounded-xl" />
          </div>
          <div className="flex justify-end">
            <Skeleton className="h-10 w-40 rounded-xl" />
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-border/60 bg-card p-5 md:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-40 rounded-md" />
            <Skeleton className="h-5 w-8 rounded-full" />
          </div>
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="rounded-xl border border-border/50 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-4 w-36 rounded-md" />
                <Skeleton className="h-4 w-20 rounded-full" />
              </div>
              <Skeleton className="h-3.5 w-full rounded-md" />
              <Skeleton className="h-3.5 w-4/5 rounded-md" />
              <Skeleton className="h-3 w-28 rounded-md" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

async function SuggestionsContent() {
  const admin = await getCurrentAdmin();
  if (!admin) {
    redirect("/login");
  }

  const suggestions = await getMyOrganizationSuggestions();
  return <SuggestionsView initialSuggestions={suggestions} />;
}

export default function SuggestionsPage() {
  return (
    <>
      <AdminHeader title="Sugestões" />
      <div className="flex flex-col gap-6 p-4 md:p-6 max-w-400 mx-auto w-full pb-24 md:pb-6 relative animate-in fade-in duration-500 min-h-[calc(100vh-100px)]">
        <Suspense fallback={<SuggestionsLoadingSkeleton />}>
          <SuggestionsContent />
        </Suspense>
      </div>
    </>
  );
}
