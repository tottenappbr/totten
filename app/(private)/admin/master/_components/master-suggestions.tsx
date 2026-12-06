"use client";

import { useMemo, useState } from "react";
import {
  Building2,
  Eye,
  Lightbulb,
  Loader2,
  Mail,
  MessageCircle,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteSuggestion,
  updateSuggestionStatus,
} from "@/app/actions/suggestions";
import { OFFICIAL_PLANS } from "@/lib/plans";
import {
  SUGGESTION_CATEGORIES,
  SUGGESTION_CATEGORY_META,
  SUGGESTION_STATUSES,
  SUGGESTION_STATUS_META,
  type MasterSuggestionItem,
  type SuggestionCategory,
  type SuggestionStatus,
} from "@/lib/suggestions";
import { cn, formatPhone } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface MasterSuggestionsProps {
  suggestions: MasterSuggestionItem[];
  onSuggestionUpdated: (
    id: string,
    patch: Partial<MasterSuggestionItem>,
  ) => void;
  onSuggestionDeleted: (id: string) => void;
}

type KpiFilter = "ALL" | "NEW" | "IN_PROGRESS" | "DONE";

function formatSuggestionDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/Sao_Paulo",
    });
  } catch {
    return "";
  }
}

function buildWhatsAppHref(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  const normalized = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${normalized}`;
}

export function MasterSuggestions({
  suggestions,
  onSuggestionUpdated,
  onSuggestionDeleted,
}: MasterSuggestionsProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [detailItem, setDetailItem] = useState<MasterSuggestionItem | null>(
    null,
  );
  const [notesDraft, setNotesDraft] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<MasterSuggestionItem | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

  const kpiCounts = useMemo(() => {
    const newCount = suggestions.filter((s) => s.status === "NEW").length;
    const inProgressCount = suggestions.filter(
      (s) => s.status === "REVIEWING" || s.status === "PLANNED",
    ).length;
    const doneCount = suggestions.filter((s) => s.status === "DONE").length;
    return {
      total: suggestions.length,
      newCount,
      inProgressCount,
      doneCount,
    };
  }, [suggestions]);

  const activeKpi: KpiFilter =
    statusFilter === "NEW"
      ? "NEW"
      : statusFilter === "IN_PROGRESS"
        ? "IN_PROGRESS"
        : statusFilter === "DONE"
          ? "DONE"
          : statusFilter === "ALL"
            ? "ALL"
            : "ALL";

  const filteredSuggestions = useMemo(() => {
    const query = search.toLowerCase().trim();
    return suggestions.filter((item) => {
      const matchSearch =
        !query ||
        item.title.toLowerCase().includes(query) ||
        item.message.toLowerCase().includes(query) ||
        item.organization_name.toLowerCase().includes(query) ||
        item.author_name.toLowerCase().includes(query) ||
        (item.author_email || "").toLowerCase().includes(query);

      const matchStatus =
        statusFilter === "ALL" ||
        (statusFilter === "IN_PROGRESS" &&
          (item.status === "REVIEWING" || item.status === "PLANNED")) ||
        item.status === statusFilter;

      const matchCategory =
        categoryFilter === "ALL" || item.category === categoryFilter;

      return matchSearch && matchStatus && matchCategory;
    });
  }, [suggestions, search, statusFilter, categoryFilter]);

  const handleStatusChange = async (
    item: MasterSuggestionItem,
    nextStatus: SuggestionStatus,
  ) => {
    setUpdatingId(item.id);
    try {
      const res = await updateSuggestionStatus(item.id, nextStatus);
      if (!res.success) {
        toast.error(res.error || "Erro ao atualizar status.");
        return;
      }

      onSuggestionUpdated(item.id, {
        status: res.data.status,
        updated_at: res.data.updated_at,
      });
      if (detailItem?.id === item.id) {
        setDetailItem((prev) =>
          prev
            ? {
                ...prev,
                status: res.data.status,
                updated_at: res.data.updated_at,
              }
            : null,
        );
      }
      toast.success(
        `Status alterado para "${SUGGESTION_STATUS_META[res.data.status].adminLabel}".`,
      );
    } catch {
      toast.error("Erro inesperado ao atualizar status.");
    } finally {
      setUpdatingId(null);
    }
  };

  const openDetails = (item: MasterSuggestionItem) => {
    setDetailItem(item);
    setNotesDraft(item.admin_notes || "");
  };

  const handleSaveNotes = async () => {
    if (!detailItem) return;
    setSavingNotes(true);
    try {
      const res = await updateSuggestionStatus(
        detailItem.id,
        detailItem.status,
        notesDraft,
      );
      if (!res.success) {
        toast.error(res.error || "Erro ao salvar anotações.");
        return;
      }
      onSuggestionUpdated(detailItem.id, {
        admin_notes: res.data.admin_notes,
        updated_at: res.data.updated_at,
      });
      setDetailItem((prev) =>
        prev
          ? {
              ...prev,
              admin_notes: res.data.admin_notes,
              updated_at: res.data.updated_at,
            }
          : null,
      );
      toast.success("Anotação salva com sucesso.");
    } catch {
      toast.error("Erro inesperado ao salvar anotação.");
    } finally {
      setSavingNotes(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await deleteSuggestion(deleteTarget.id);
      if (!res.success) {
        toast.error(res.error || "Erro ao excluir sugestão.");
        return;
      }
      onSuggestionDeleted(deleteTarget.id);
      if (detailItem?.id === deleteTarget.id) {
        setDetailItem(null);
      }
      setDeleteTarget(null);
      toast.success("Sugestão excluída.");
    } catch {
      toast.error("Erro inesperado ao excluir sugestão.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 w-full">
      {/* Strip de KPIs clicáveis */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter("ALL")}
          className={cn(
            "text-left rounded-2xl border p-4 transition-all cursor-pointer",
            activeKpi === "ALL" && statusFilter === "ALL"
              ? "border-primary/50 bg-card ring-1 ring-primary/30 shadow-xs"
              : "border-border/60 bg-card/70 hover:border-border hover:bg-card",
          )}
        >
          <span className="text-xs font-medium text-muted-foreground">
            Total de sugestões
          </span>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {kpiCounts.total}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((prev) => (prev === "NEW" ? "ALL" : "NEW"))
          }
          className={cn(
            "text-left rounded-2xl border p-4 transition-all cursor-pointer",
            statusFilter === "NEW"
              ? "border-primary/50 bg-card ring-1 ring-primary/30 shadow-xs"
              : "border-border/60 bg-card/70 hover:border-border hover:bg-card",
          )}
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <span
              className="size-2 rounded-full bg-sky-500"
              aria-hidden="true"
            />
            Novas
          </span>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {kpiCounts.newCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((prev) =>
              prev === "IN_PROGRESS" ? "ALL" : "IN_PROGRESS",
            )
          }
          className={cn(
            "text-left rounded-2xl border p-4 transition-all cursor-pointer",
            statusFilter === "IN_PROGRESS"
              ? "border-primary/50 bg-card ring-1 ring-primary/30 shadow-xs"
              : "border-border/60 bg-card/70 hover:border-border hover:bg-card",
          )}
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <span
              className="size-2 rounded-full bg-amber-500"
              aria-hidden="true"
            />
            Em análise / Planejadas
          </span>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {kpiCounts.inProgressCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((prev) => (prev === "DONE" ? "ALL" : "DONE"))
          }
          className={cn(
            "text-left rounded-2xl border p-4 transition-all cursor-pointer",
            statusFilter === "DONE"
              ? "border-primary/50 bg-card ring-1 ring-primary/30 shadow-xs"
              : "border-border/60 bg-card/70 hover:border-border hover:bg-card",
          )}
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <span
              className="size-2 rounded-full bg-emerald-500"
              aria-hidden="true"
            />
            Concluídas
          </span>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {kpiCounts.doneCount}
          </div>
        </button>
      </div>

      {/* Busca e Filtros */}
      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por assunto, mensagem, empresa, autor ou e-mail..."
            className="pl-10 h-10 rounded-xl bg-card border-border/70 text-sm"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-10 min-w-[175px] rounded-xl bg-card border-border/70 text-xs sm:text-sm">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Todos os status</SelectItem>
              <SelectItem value="IN_PROGRESS">
                Em análise + Planejadas
              </SelectItem>
              {SUGGESTION_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>
                  {SUGGESTION_STATUS_META[st].adminLabel}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-10 min-w-[175px] rounded-xl bg-card border-border/70 text-xs sm:text-sm">
              <SelectValue placeholder="Categoria" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Todas as categorias</SelectItem>
              {SUGGESTION_CATEGORIES.map((cat: SuggestionCategory) => (
                <SelectItem key={cat} value={cat}>
                  {SUGGESTION_CATEGORY_META[cat].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Lista de sugestões */}
      <div className="rounded-2xl border border-border/60 bg-card overflow-hidden">
        {filteredSuggestions.length === 0 ? (
          <div className="py-14 px-4 text-center flex flex-col items-center gap-2">
            <div className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Lightbulb className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-foreground">
              {suggestions.length === 0
                ? "Nenhuma sugestão recebida ainda"
                : "Nenhuma sugestão encontrada com os filtros informados"}
            </p>
            <p className="text-xs text-muted-foreground max-w-md">
              {suggestions.length === 0
                ? "Quando os clientes enviarem sugestões pela aba Feedback > Sugestões do sistema, todas as mensagens aparecerão aqui."
                : "Tente limpar a busca ou selecionar outro filtro de status ou categoria."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/40">
            {filteredSuggestions.map((item) => {
              const catMeta = SUGGESTION_CATEGORY_META[item.category];
              const statusMeta = SUGGESTION_STATUS_META[item.status];
              const whatsappHref = buildWhatsAppHref(item.phone_whatsapp);

              return (
                <div
                  key={item.id}
                  className="p-4 sm:p-5 hover:bg-muted/20 transition-colors flex flex-col lg:flex-row lg:items-start justify-between gap-4"
                >
                  <div className="flex flex-col gap-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.status === "NEW" && (
                        <span
                          className="size-2 rounded-full bg-sky-500 shrink-0"
                          title="Nova sugestão"
                        />
                      )}
                      <h3 className="text-sm sm:text-base font-semibold text-foreground">
                        {item.title}
                      </h3>
                      <span
                        className={cn(
                          "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium",
                          catMeta.badgeClass,
                        )}
                      >
                        {catMeta.label}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground rounded-full border border-border/60 bg-background px-2 py-0.5">
                        <span
                          className={cn(
                            "size-1.5 rounded-full shrink-0",
                            statusMeta.dotClass,
                          )}
                          aria-hidden="true"
                        />
                        {statusMeta.adminLabel}
                      </span>
                    </div>

                    <p className="text-sm text-foreground/85 whitespace-pre-wrap leading-relaxed line-clamp-3">
                      {item.message}
                    </p>

                    {item.admin_notes && (
                      <p className="text-xs text-muted-foreground bg-muted/40 border border-border/50 rounded-lg px-2.5 py-1.5">
                        <span className="font-semibold text-foreground/80">
                          Anotação interna:
                        </span>{" "}
                        {item.admin_notes}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground/85">
                        <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                        {item.organization_name}
                        <span
                          className={cn(
                            "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                            OFFICIAL_PLANS[item.organization_plan]?.badgeClass,
                          )}
                        >
                          {OFFICIAL_PLANS[item.organization_plan]?.shortName ||
                            item.organization_plan}
                        </span>
                      </span>

                      <span>Por: {item.author_name}</span>

                      {item.author_email && (
                        <span className="inline-flex items-center gap-1">
                          <Mail className="h-3 w-3" />
                          {item.author_email}
                        </span>
                      )}

                      {whatsappHref && (
                        <a
                          href={whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline"
                        >
                          <MessageCircle className="h-3 w-3" />
                          {formatPhone(item.phone_whatsapp)}
                        </a>
                      )}

                      <span className="tabular-nums">
                        {formatSuggestionDate(item.created_at)}
                      </span>
                    </div>
                  </div>

                  {/* Controles */}
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                    <Select
                      value={item.status}
                      disabled={updatingId === item.id}
                      onValueChange={(val) =>
                        handleStatusChange(item, val as SuggestionStatus)
                      }
                    >
                      <SelectTrigger className="h-9 w-[150px] rounded-xl bg-background border-border/70 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SUGGESTION_STATUSES.map((st) => (
                          <SelectItem key={st} value={st}>
                            {SUGGESTION_STATUS_META[st].adminLabel}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openDetails(item)}
                      className="h-9 rounded-xl gap-1.5 text-xs cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Detalhes</span>
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setDeleteTarget(item)}
                      aria-label={`Excluir sugestão ${item.title}`}
                      className="h-9 w-9 rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal de Detalhes e Anotação Interna */}
      <Dialog
        open={Boolean(detailItem)}
        onOpenChange={(open) => {
          if (!open) setDetailItem(null);
        }}
      >
        <DialogContent className="sm:max-w-xl rounded-2xl">
          {detailItem && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span
                    className={cn(
                      "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium",
                      SUGGESTION_CATEGORY_META[detailItem.category].badgeClass,
                    )}
                  >
                    {SUGGESTION_CATEGORY_META[detailItem.category].label}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground rounded-full border border-border/60 px-2 py-0.5">
                    <span
                      className={cn(
                        "size-1.5 rounded-full shrink-0",
                        SUGGESTION_STATUS_META[detailItem.status].dotClass,
                      )}
                      aria-hidden="true"
                    />
                    {SUGGESTION_STATUS_META[detailItem.status].adminLabel}
                  </span>
                </div>
                <DialogTitle className="text-lg leading-snug">
                  {detailItem.title}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {detailItem.organization_name} • {detailItem.author_name}
                  {detailItem.author_email ? ` (${detailItem.author_email})` : ""} •{" "}
                  {formatSuggestionDate(detailItem.created_at)}
                </DialogDescription>
              </DialogHeader>

              <div className="flex flex-col gap-4 py-2">
                <div className="rounded-xl border border-border/60 bg-muted/25 p-3.5 max-h-60 overflow-y-auto custom-scrollbar">
                  <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                    {detailItem.message}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="master-suggestion-status" className="text-xs">
                      Status
                    </Label>
                    <Select
                      value={detailItem.status}
                      disabled={updatingId === detailItem.id}
                      onValueChange={(val) =>
                        handleStatusChange(detailItem, val as SuggestionStatus)
                      }
                    >
                      <SelectTrigger
                        id="master-suggestion-status"
                        className="h-9 rounded-xl text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SUGGESTION_STATUSES.map((st) => (
                          <SelectItem key={st} value={st}>
                            {SUGGESTION_STATUS_META[st].adminLabel}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="master-suggestion-notes" className="text-xs">
                    Anotações internas (visível apenas no painel Master)
                  </Label>
                  <Textarea
                    id="master-suggestion-notes"
                    rows={4}
                    maxLength={2000}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Ex.: Priorizado para próxima sprint, cliente contactado via WhatsApp..."
                    className="rounded-xl resize-y text-sm"
                  />
                </div>
              </div>

              <DialogFooter className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setDeleteTarget(detailItem)}
                  className="rounded-xl text-destructive hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4 mr-1.5" />
                  Excluir
                </Button>

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setDetailItem(null)}
                    className="rounded-xl cursor-pointer"
                  >
                    Fechar
                  </Button>
                  <Button
                    type="button"
                    disabled={savingNotes}
                    onClick={handleSaveNotes}
                    className="rounded-xl cursor-pointer"
                  >
                    {savingNotes ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                        Salvando...
                      </>
                    ) : (
                      "Salvar anotação"
                    )}
                  </Button>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirmação de exclusão */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir sugestão?</AlertDialogTitle>
            <AlertDialogDescription>
              A sugestão{" "}
              <strong className="text-foreground">
                {deleteTarget?.title}
              </strong>{" "}
              será removida permanentemente do banco de dados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting} className="rounded-xl">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleConfirmDelete();
              }}
              disabled={deleting}
              className="rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Excluindo..." : "Excluir"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
