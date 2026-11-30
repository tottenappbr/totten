// app/(private)/admin/finance/_components/finance-visibility-context.tsx
"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import { useSession } from "next-auth/react";
import { FinanceViewMode } from "@/types/finance";
import { getScopedStorageKey } from "@/lib/client/swr-cache";

type FinanceVisibilityContextType = {
  hideValues: boolean;
  toggleHideValues: () => void;
  formatMasked: (formattedValue: string) => string;
  viewMode: FinanceViewMode;
  setViewMode: (mode: FinanceViewMode) => void;
};

const FinanceVisibilityContext = createContext<FinanceVisibilityContextType>({
  hideValues: false,
  toggleHideValues: () => {},
  formatMasked: (val) => val,
  viewMode: "COMPETENCIA",
  setViewMode: () => {},
});

export function FinanceVisibilityProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { data: session } = useSession();
  const userScope = session?.user?.id
    ? `${session.user.organizationId ?? "no-org"}:${session.user.id}`
    : null;
  const hideValuesKey = getScopedStorageKey("totten_finance_hide_values", userScope);
  const viewModeKey = getScopedStorageKey("totten_finance_view_mode", userScope);

  const [hideValues, setHideValues] = useState<boolean>(false);
  const [viewMode, setViewModeState] = useState<FinanceViewMode>("COMPETENCIA");

  useEffect(() => {
    setHideValues(false);
    setViewModeState("COMPETENCIA");

    if (!hideValuesKey || !viewModeKey) return;

    try {
      const savedHide = localStorage.getItem(hideValuesKey);
      if (savedHide === "true") {
        setHideValues(true);
      }
      const savedMode = localStorage.getItem(viewModeKey) as FinanceViewMode | null;
      if (savedMode === "COMPETENCIA" || savedMode === "CAIXA") {
        setViewModeState(savedMode);
      }
    } catch {
      // Ignora erro caso localStorage não esteja acessível
    }
  }, [hideValuesKey, viewModeKey]);

  const toggleHideValues = () => {
    setHideValues((prev) => {
      const next = !prev;
      if (hideValuesKey) {
        try {
          localStorage.setItem(hideValuesKey, String(next));
        } catch {
          // Ignora erro
        }
      }
      return next;
    });
  };

  const setViewMode = (mode: FinanceViewMode) => {
    setViewModeState(mode);
    if (!viewModeKey) return;
    try {
      localStorage.setItem(viewModeKey, mode);
    } catch {
      // Ignora erro
    }
  };

  const formatMasked = (formattedValue: string) => {
    if (!hideValues) return formattedValue;
    return "••••••";
  };

  return (
    <FinanceVisibilityContext.Provider
      value={{
        hideValues,
        toggleHideValues,
        formatMasked,
        viewMode,
        setViewMode,
      }}
    >
      {children}
    </FinanceVisibilityContext.Provider>
  );
}

export function useFinanceVisibility() {
  return useContext(FinanceVisibilityContext);
}
