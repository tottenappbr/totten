import { mutateActiveSwrCache } from "@/lib/client/swr-cache";

/**
 * Utilitário centralizado para invalidação reativa de cache do módulo Financeiro.
 * Chamado sempre que houver mutação (criar, editar, excluir, quitar recebimento).
 */
export function invalidateFinanceCaches() {
  mutateActiveSwrCache("finance-dashboard-action-data");
  mutateActiveSwrCache("finance-reports-data");
  mutateActiveSwrCache("finance-reports-action-data");
  mutateActiveSwrCache("finance-pending-receivables");
  mutateActiveSwrCache("finance-payment-methods");
  mutateActiveSwrCache("finance-settings");
  mutateActiveSwrCache(
    (key) =>
      (typeof key === "string" && key.startsWith("finance-")) ||
      (Array.isArray(key) &&
        typeof key[0] === "string" &&
        key[0].startsWith("finance-")),
  );
}
