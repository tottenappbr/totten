"use client";

import { mutate as globalMutate, type Cache, type ScopedMutator } from "swr";

let activeSwrCache: Map<string, any> = new Map();
let activeSwrMutate: ScopedMutator | null = null;

const ADMIN_LOCAL_STORAGE_PREFIXES = [
  "totten_birthday_msg",
  "totten_master_costs",
  "totten_master_goal",
  "totten_read_notifications",
  "totten_notifications_last_read",
  "totten_notification_preferences",
  "totten_last_import",
  "totten_finance_hide_values",
  "totten_finance_view_mode",
  "totten_show_inactive_services",
  "totem_catalog_show_inactive",
  "totten_kickoff_dismissed_",
  "totten_pro_site_draft_",
];

const DYNAMIC_BROWSER_CACHE_NAMES = new Set([
  "apis",
  "pages",
  "pages-rsc",
  "pages-rsc-prefetch",
  "next-data",
  "start-url",
  "cross-origin",
]);

/**
 * Cria um Map isolado para o cache em memória do SWR e limpa o cache anterior.
 */
export function createIsolatedSwrCache(): Cache<any> {
  activeSwrCache.clear();
  activeSwrCache = new Map();
  return activeSwrCache as Cache<any>;
}

/**
 * Registra o ScopedMutator da instância ativa do SWRConfig.
 */
export function registerActiveSwrMutate(mutateFn: ScopedMutator | null): void {
  activeSwrMutate = mutateFn;
}

/**
 * Invoca `mutate` sobre o cache isolado do SWRProvider ativo (com fallback seguro).
 */
export const mutateActiveSwrCache: ScopedMutator = ((...args: any[]) => {
  const target = activeSwrMutate ?? globalMutate;
  return (target as (...a: any[]) => any)(...args);
}) as ScopedMutator;

/**
 * Gera uma chave de armazenamento local isolada por organização/usuário.
 */
export function getScopedStorageKey(
  baseKey: string,
  scopeId?: string | null,
): string | null {
  return scopeId ? `${baseKey}::${scopeId}` : null;
}

/**
 * Limpa todo o cache em memória do SWR (isolado e global).
 */
export function clearSwrInMemoryCache(): void {
  activeSwrCache.clear();

  if (activeSwrMutate) {
    Promise.resolve(
      (activeSwrMutate as (...args: any[]) => any)(
        () => true,
        undefined,
        { revalidate: false },
      ),
    ).catch(() => {});
  }

  Promise.resolve(
    globalMutate(() => true, undefined, { revalidate: false }),
  ).catch(() => {});
}

/**
 * Remove chaves legadas e escopadas de dados do painel admin no localStorage,
 * preservando preferências globais de interface como tema e banner de instalação.
 */
export function clearAdminLocalStorage(): void {
  if (typeof window === "undefined") return;

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;

      const matchesAdminKey = ADMIN_LOCAL_STORAGE_PREFIXES.some(
        (prefix) =>
          key === prefix ||
          key.startsWith(`${prefix}::`) ||
          key.startsWith(prefix),
      );

      if (matchesAdminKey) {
        keysToRemove.push(key);
      }
    }

    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignora falha de acesso ao localStorage
  }
}

/**
 * Limpa caches dinâmicos armazenados pelo Service Worker / Cache API do navegador.
 */
export async function clearDynamicBrowserCaches(): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;

  try {
    const cacheNames = await window.caches.keys();
    await Promise.all(
      cacheNames
        .filter((name) => DYNAMIC_BROWSER_CACHE_NAMES.has(name))
        .map((name) => window.caches.delete(name)),
    );
  } catch {
    // Ignora falha ao acessar CacheStorage
  }
}

/**
 * Limpa caches em memória, localStorage administrativo e CacheStorage dinâmico.
 */
export async function clearAllClientCaches(options?: {
  clearBrowserCaches?: boolean;
  clearAdminStorage?: boolean;
}): Promise<void> {
  clearSwrInMemoryCache();

  if (options?.clearAdminStorage) {
    clearAdminLocalStorage();
  }

  if (options?.clearBrowserCaches) {
    await clearDynamicBrowserCaches();
  }
}
