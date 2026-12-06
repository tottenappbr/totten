"use client";

import { useRef, useState } from "react";
import { Lightbulb, Loader2, MessageSquarePlus, Send } from "lucide-react";
import { toast } from "sonner";
import { createSuggestion } from "@/app/actions/suggestions";
import {
  SUGGESTION_CATEGORIES,
  SUGGESTION_CATEGORY_META,
  SUGGESTION_STATUS_META,
  type SuggestionCategory,
  type UserSuggestionItem,
} from "@/lib/suggestions";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface SuggestionsViewProps {
  initialSuggestions: UserSuggestionItem[];
}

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

export function SuggestionsView({ initialSuggestions }: SuggestionsViewProps) {
  const [suggestions, setSuggestions] =
    useState<UserSuggestionItem[]>(initialSuggestions);
  const [category, setCategory] = useState<SuggestionCategory>("IMPROVEMENT");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [touched, setTouched] = useState<{ title: boolean; message: boolean }>({
    title: false,
    message: false,
  });
  const [submittedAttempt, setSubmittedAttempt] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);

  const trimmedTitle = title.trim();
  const trimmedMessage = message.trim();

  const titleError =
    trimmedTitle.length < 3
      ? "Informe um assunto com pelo menos 3 caracteres."
      : trimmedTitle.length > 120
        ? "O assunto pode ter no máximo 120 caracteres."
        : null;

  const messageError =
    trimmedMessage.length < 10
      ? "Descreva sua sugestão com pelo menos 10 caracteres."
      : trimmedMessage.length > 3000
        ? "A mensagem pode ter no máximo 3000 caracteres."
        : null;

  const showTitleError = (touched.title || submittedAttempt) && Boolean(titleError);
  const showMessageError =
    (touched.message || submittedAttempt) && Boolean(messageError);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmittedAttempt(true);
    setTouched({ title: true, message: true });

    if (titleError) {
      titleInputRef.current?.focus();
      return;
    }

    if (messageError) {
      messageInputRef.current?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createSuggestion({
        title: trimmedTitle,
        message: trimmedMessage,
        category,
      });

      if (!result.success) {
        toast.error(result.error || "Não foi possível enviar sua sugestão.");
        return;
      }

      toast.success("Sugestão enviada! Obrigado por nos ajudar a melhorar o Totten.");
      setSuggestions((prev) => [result.data, ...prev]);
      setCategory("IMPROVEMENT");
      setTitle("");
      setMessage("");
      setTouched({ title: false, message: false });
      setSubmittedAttempt(false);
    } catch {
      toast.error("Erro inesperado ao enviar sua sugestão.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 w-full">
      {/* Cabeçalho da página */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary shrink-0">
            <Lightbulb className="h-5 w-5" />
          </div>
          <h2 className="text-xl md:text-2xl font-bold tracking-tight text-foreground">
            Sugestões de Melhoria
          </h2>
        </div>
        <p className="text-sm text-muted-foreground max-w-2xl">
          Tem alguma ideia, necessidade ou ajuste que facilitaria seu dia a dia?
          Envie sua sugestão diretamente para a equipe do Totten.
        </p>
      </div>

      {/* Grade principal */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Formulário de envio */}
        <section
          aria-labelledby="new-suggestion-heading"
          className="lg:col-span-7 rounded-2xl border border-border/60 bg-card p-5 md:p-6 shadow-2xs"
        >
          <div className="flex items-center gap-2 mb-5">
            <MessageSquarePlus className="h-4 w-4 text-primary shrink-0" />
            <h3
              id="new-suggestion-heading"
              className="text-base font-semibold text-foreground"
            >
              Enviar nova sugestão
            </h3>
          </div>

          <form
            onSubmit={handleSubmit}
            noValidate
            aria-labelledby="new-suggestion-heading"
            className="flex flex-col gap-5"
          >
            {/* Categoria */}
            <fieldset className="space-y-2.5">
              <legend className="text-sm font-medium text-foreground">
                Tipo de sugestão
              </legend>
              <div
                role="radiogroup"
                aria-label="Tipo de sugestão"
                className="grid grid-cols-2 sm:grid-cols-4 gap-2"
              >
                {SUGGESTION_CATEGORIES.map((catKey) => {
                  const meta = SUGGESTION_CATEGORY_META[catKey];
                  const selected = category === catKey;

                  return (
                    <button
                      key={catKey}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setCategory(catKey)}
                      className={cn(
                        "flex flex-col items-start justify-between rounded-xl border p-3 text-left transition-all cursor-pointer min-h-14",
                        selected
                          ? "border-primary bg-primary/8 ring-1 ring-primary/30 text-foreground"
                          : "border-border/60 bg-background/50 hover:border-border hover:bg-muted/40 text-muted-foreground",
                      )}
                    >
                      <span
                        className={cn(
                          "text-xs font-semibold leading-tight",
                          selected ? "text-primary" : "text-foreground",
                        )}
                      >
                        {meta.label}
                      </span>
                      <span className="text-[11px] text-muted-foreground leading-snug mt-1">
                        {meta.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* Assunto */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="suggestion-title" className="text-sm font-medium">
                  Assunto <span aria-hidden="true" className="text-destructive">*</span>
                </Label>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {title.length}/120
                </span>
              </div>
              <Input
                ref={titleInputRef}
                id="suggestion-title"
                name="title"
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, title: true }))}
                aria-invalid={showTitleError ? "true" : "false"}
                aria-describedby={
                  showTitleError ? "suggestion-title-error" : "suggestion-title-help"
                }
                placeholder="Ex.: Filtro por profissional nos relatórios, lembrete no WhatsApp..."
                className={cn(
                  "h-10 rounded-xl bg-background",
                  showTitleError &&
                    "border-destructive focus-visible:ring-destructive/30",
                )}
              />
              {showTitleError ? (
                <p
                  id="suggestion-title-error"
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {titleError}
                </p>
              ) : (
                <p
                  id="suggestion-title-help"
                  className="text-xs text-muted-foreground"
                >
                  Resuma em poucas palavras o que você gostaria de ver no sistema.
                </p>
              )}
            </div>

            {/* Mensagem */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="suggestion-message" className="text-sm font-medium">
                  Detalhes da sugestão{" "}
                  <span aria-hidden="true" className="text-destructive">*</span>
                </Label>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {message.length}/3000
                </span>
              </div>
              <Textarea
                ref={messageInputRef}
                id="suggestion-message"
                name="message"
                required
                minLength={10}
                maxLength={3000}
                rows={6}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, message: true }))}
                aria-invalid={showMessageError ? "true" : "false"}
                aria-describedby={
                  showMessageError
                    ? "suggestion-message-error"
                    : "suggestion-message-help"
                }
                placeholder="Conte como você gostaria que funcionasse e como isso ajudaria na rotina da clínica..."
                className={cn(
                  "rounded-xl bg-background min-h-36 resize-y",
                  showMessageError &&
                    "border-destructive focus-visible:ring-destructive/30",
                )}
              />
              {showMessageError ? (
                <p
                  id="suggestion-message-error"
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {messageError}
                </p>
              ) : (
                <p
                  id="suggestion-message-help"
                  className="text-xs text-muted-foreground"
                >
                  Quanto mais contexto você enviar, mais fácil fica priorizar e desenvolver.
                </p>
              )}
            </div>

            <div className="flex items-center justify-end pt-1">
              <Button
                type="submit"
                disabled={isSubmitting}
                className="rounded-xl gap-2 px-5 h-10 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Enviando...</span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>Enviar sugestão</span>
                  </>
                )}
              </Button>
            </div>
          </form>
        </section>

        {/* Lista de sugestões enviadas */}
        <section
          aria-labelledby="my-suggestions-heading"
          className="lg:col-span-5 rounded-2xl border border-border/60 bg-card p-5 md:p-6 shadow-2xs flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3
              id="my-suggestions-heading"
              className="text-base font-semibold text-foreground"
            >
              Sugestões enviadas
            </h3>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-muted text-muted-foreground font-medium tabular-nums">
              {suggestions.length}
            </span>
          </div>

          {suggestions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/70 bg-muted/20 p-6 text-center flex flex-col items-center gap-2">
              <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Lightbulb className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium text-foreground">
                Nenhuma sugestão enviada ainda
              </p>
              <p className="text-xs text-muted-foreground max-w-xs">
                Quando você enviar ideias ou pedidos de melhoria por aqui, poderá
                acompanhar o andamento de cada um nesta lista.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3 max-h-[560px] overflow-y-auto pr-1 custom-scrollbar">
              {suggestions.map((item) => {
                const catMeta = SUGGESTION_CATEGORY_META[item.category];
                const statusMeta = SUGGESTION_STATUS_META[item.status];

                return (
                  <article
                    key={item.id}
                    className="rounded-xl border border-border/60 bg-background/60 p-4 flex flex-col gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-semibold text-foreground leading-snug">
                        {item.title}
                      </h4>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-foreground shrink-0 rounded-full border border-border/60 bg-card px-2 py-0.5">
                        <span
                          className={cn(
                            "size-1.5 rounded-full shrink-0",
                            statusMeta.dotClass,
                          )}
                          aria-hidden="true"
                        />
                        {statusMeta.clientLabel}
                      </span>
                    </div>

                    <p className="text-xs text-muted-foreground whitespace-pre-wrap leading-relaxed line-clamp-4">
                      {item.message}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-md border px-2 py-0.5 font-medium",
                          catMeta.badgeClass,
                        )}
                      >
                        {catMeta.label}
                      </span>
                      <span>
                        {item.author_name} • {formatSuggestionDate(item.created_at)}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
