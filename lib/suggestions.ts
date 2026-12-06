import type { OfficialPlan } from "@/lib/plans";

export type SuggestionCategory =
  | "IMPROVEMENT"
  | "NEW_FEATURE"
  | "BUG"
  | "OTHER";

export type SuggestionStatus =
  | "NEW"
  | "REVIEWING"
  | "PLANNED"
  | "DONE"
  | "ARCHIVED";

export interface UserSuggestionItem {
  id: string;
  title: string;
  message: string;
  category: SuggestionCategory;
  status: SuggestionStatus;
  author_name: string;
  created_at: string;
}

export interface MasterSuggestionItem {
  id: string;
  title: string;
  message: string;
  category: SuggestionCategory;
  status: SuggestionStatus;
  admin_notes: string | null;
  author_name: string;
  author_email: string | null;
  organization_id: string;
  organization_name: string;
  organization_plan: OfficialPlan;
  phone_whatsapp: string;
  created_at: string;
  updated_at: string;
}

export const SUGGESTION_CATEGORIES: SuggestionCategory[] = [
  "IMPROVEMENT",
  "NEW_FEATURE",
  "BUG",
  "OTHER",
];

export const SUGGESTION_STATUSES: SuggestionStatus[] = [
  "NEW",
  "REVIEWING",
  "PLANNED",
  "DONE",
  "ARCHIVED",
];

export const SUGGESTION_CATEGORY_META: Record<
  SuggestionCategory,
  { label: string; description: string; badgeClass: string }
> = {
  IMPROVEMENT: {
    label: "Melhoria",
    description: "Aperfeiçoar algo que já existe",
    badgeClass:
      "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  NEW_FEATURE: {
    label: "Nova funcionalidade",
    description: "Algo novo que falta no sistema",
    badgeClass:
      "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  },
  BUG: {
    label: "Problema / Bug",
    description: "Algo que não está funcionando bem",
    badgeClass:
      "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
  OTHER: {
    label: "Outro",
    description: "Ideias ou observações gerais",
    badgeClass:
      "border-border/70 bg-muted/60 text-muted-foreground",
  },
};

export const SUGGESTION_STATUS_META: Record<
  SuggestionStatus,
  { adminLabel: string; clientLabel: string; dotClass: string }
> = {
  NEW: {
    adminLabel: "Nova",
    clientLabel: "Recebida",
    dotClass: "bg-sky-500",
  },
  REVIEWING: {
    adminLabel: "Em análise",
    clientLabel: "Em análise",
    dotClass: "bg-amber-500",
  },
  PLANNED: {
    adminLabel: "Planejada",
    clientLabel: "Planejada",
    dotClass: "bg-violet-500",
  },
  DONE: {
    adminLabel: "Concluída",
    clientLabel: "Concluída",
    dotClass: "bg-emerald-500",
  },
  ARCHIVED: {
    adminLabel: "Arquivada",
    clientLabel: "Arquivada",
    dotClass: "bg-muted-foreground/60",
  },
};

export function normalizeSuggestionCategory(value: string): SuggestionCategory {
  if (
    value === "IMPROVEMENT" ||
    value === "NEW_FEATURE" ||
    value === "BUG" ||
    value === "OTHER"
  ) {
    return value;
  }
  return "IMPROVEMENT";
}

export function normalizeSuggestionStatus(value: string): SuggestionStatus {
  if (
    value === "NEW" ||
    value === "REVIEWING" ||
    value === "PLANNED" ||
    value === "DONE" ||
    value === "ARCHIVED"
  ) {
    return value;
  }
  return "NEW";
}
