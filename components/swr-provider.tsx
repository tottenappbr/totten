// swr-provider.tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { SWRConfig, useSWRConfig } from "swr";
import {
  clearDynamicBrowserCaches,
  clearSwrInMemoryCache,
  createIsolatedSwrCache,
  registerActiveSwrMutate,
} from "@/lib/client/swr-cache";

function SwrMutateRegistry() {
  const { mutate } = useSWRConfig();

  useEffect(() => {
    registerActiveSwrMutate(mutate);
    return () => {
      registerActiveSwrMutate(null);
    };
  }, [mutate]);

  return null;
}

export function SWRProvider({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const [cacheGeneration, setCacheGeneration] = useState(0);

  const userScope =
    status === "authenticated" && session?.user?.id
      ? `${session.user.organizationId ?? "no-org"}:${session.user.id}`
      : null;

  const prevStateRef = useRef<{ status: string; userScope: string | null }>({
    status,
    userScope,
  });

  useEffect(() => {
    const prev = prevStateRef.current;

    const switchedAccount =
      prev.userScope !== null &&
      userScope !== null &&
      prev.userScope !== userScope;
    const loggedOut = prev.userScope !== null && status === "unauthenticated";
    const loggedInAfterUnauthenticated =
      prev.status === "unauthenticated" &&
      status === "authenticated" &&
      userScope !== null;

    if (switchedAccount || loggedOut || loggedInAfterUnauthenticated) {
      clearSwrInMemoryCache();
      setCacheGeneration((gen) => gen + 1);

      if (switchedAccount || loggedOut) {
        void clearDynamicBrowserCaches();
      }
    }

    if (status !== "loading") {
      prevStateRef.current = { status, userScope };
    }
  }, [status, userScope]);

  return (
    <SWRConfig
      key={cacheGeneration}
      value={{
        provider: createIsolatedSwrCache,
        // Desliga a revalidação ao focar na janela globalmente
        revalidateOnFocus: false,
        dedupingInterval: 2000,
        fetcher: (url: string) =>
          fetch(url).then(async (res) => {
            if (!res.ok) {
              const error: any = new Error("Erro ao carregar dados");
              error.status = res.status;
              try {
                error.info = await res.json();
              } catch {
                // Ignora corpo não-JSON
              }
              throw error;
            }
            return res.json();
          }),
      }}
    >
      <SwrMutateRegistry />
      {children}
    </SWRConfig>
  );
}
