"use client";

import React, { useEffect, useState } from "react";
import { ResponsiveModal } from "../agenda/_components/responsive-modal";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Calendar as CalendarUI } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { CalendarDetail, LoaderDots, Pause } from "@boxicons/react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { pausePackageAction } from "@/app/actions/packages";
import {
  calculateRemainingBrasiliaDays,
  formatBrasiliaDate,
  getBrasiliaDateParts,
} from "@/lib/date-utils";

export interface PausePackageModalData {
  id: string;
  name: string;
  clientName?: string;
  expiresAt?: string | null;
}

interface PausePackageModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  packageData: PausePackageModalData | null;
  onPaused?: () => void;
}

export function PausePackageModal({
  open,
  onOpenChange,
  packageData,
  onPaused,
}: PausePackageModalProps) {
  const [reason, setReason] = useState("");
  const [returnDate, setReturnDate] = useState<Date | undefined>(undefined);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) {
      setReason("");
      setReturnDate(undefined);
    }
  }, [open]);

  if (!packageData) return null;

  const remainingDays = packageData.expiresAt
    ? calculateRemainingBrasiliaDays(packageData.expiresAt)
    : null;

  const nowBr = getBrasiliaDateParts(new Date());
  const minReturnDate = new Date(nowBr.year, nowBr.month - 1, nowBr.day + 1);

  const handleConfirmPause = async () => {
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      toast.error("Informe o motivo da pausa com pelo menos 3 caracteres.");
      return;
    }

    setLoading(true);
    try {
      const pauseUntil = returnDate ? format(returnDate, "yyyy-MM-dd") : null;
      const res = await pausePackageAction(
        packageData.id,
        cleanReason,
        pauseUntil,
      );

      if (!res.success) {
        toast.error(res.error || "Não foi possível pausar o pacote.");
        return;
      }

      toast.success("Pacote pausado com sucesso!");
      onPaused?.();
      onOpenChange(false);
    } catch (err) {
      console.error("[PausePackageModal] Erro:", err);
      toast.error("Erro de comunicação com o servidor.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title="Pausar pacote"
    >
      <div className="flex flex-col gap-4 py-4 px-1">
        <div className="bg-amber-500/10 border border-amber-500/25 p-4 rounded-2xl space-y-1.5">
          <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold text-xs uppercase tracking-wider">
            <Pause className="h-4 w-4" />
            Congelamento de validade
          </div>
          {packageData.clientName && (
            <p className="text-sm font-semibold text-foreground">
              {packageData.clientName}
            </p>
          )}
          <p className="text-xs text-muted-foreground">{packageData.name}</p>
          {packageData.expiresAt && remainingDays !== null && (
            <p className="text-xs text-amber-800 dark:text-amber-300 pt-1">
              Vencimento atual:{" "}
              <strong>{formatBrasiliaDate(packageData.expiresAt)}</strong> —{" "}
              <strong>
                {remainingDays} {remainingDays === 1 ? "dia ficará guardado" : "dias ficarão guardados"}
              </strong>{" "}
              até a retomada.
            </p>
          )}
          <p className="text-[11px] text-muted-foreground pt-1">
            Enquanto estiver pausado, o pacote fica bloqueado para check-ins e agendamentos.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Label
            htmlFor="pause-reason"
            className="text-xs font-bold uppercase tracking-wider text-foreground"
          >
            Motivo da pausa *
          </Label>
          <Textarea
            id="pause-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ex.: Viagem de 15 dias, atestado médico, pós-operatório..."
            className="resize-none bg-muted/30 rounded-2xl"
            disabled={loading}
          />
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Data de retorno automático
            </Label>
            <span className="text-[11px] text-muted-foreground">Opcional</span>
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                disabled={loading}
                className={cn(
                  "w-full justify-start text-left font-medium bg-card border-border/50 h-12 rounded-2xl shadow-sm hover:bg-muted/50 transition-colors",
                  !returnDate && "text-muted-foreground",
                )}
              >
                <CalendarDetail className="mr-2 h-4 w-4 text-primary" />
                {returnDate
                  ? format(returnDate, "dd/MM/yyyy")
                  : "Deixar sem data prevista"}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="w-auto p-0 rounded-3xl border-none shadow-2xl"
              align="start"
            >
              <CalendarUI
                mode="single"
                selected={returnDate}
                onSelect={setReturnDate}
                disabled={(date) => date < minReturnDate}
                initialFocus
                locale={ptBR}
              />
            </PopoverContent>
          </Popover>
          {returnDate && (
            <button
              type="button"
              onClick={() => setReturnDate(undefined)}
              className="text-xs text-muted-foreground hover:text-foreground underline self-start"
            >
              Remover data de retorno
            </button>
          )}
          <p className="text-[11px] text-muted-foreground leading-snug">
            Se preencher, o pacote retoma sozinho nessa data. Caso deixe em branco, ele permanece pausado até você clicar em Retomar.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2 pb-2 mt-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={loading}
            className="h-12 font-bold w-full sm:w-1/2"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleConfirmPause}
            disabled={loading || reason.trim().length < 3}
            className="h-12 font-black bg-amber-600 hover:bg-amber-700 text-white w-full sm:w-1/2 active:scale-[0.98] transition-all"
          >
            {loading ? (
              <>
                <LoaderDots className="h-5 w-5 mr-2 animate-spin" />
                Pausando...
              </>
            ) : (
              "Confirmar pausa"
            )}
          </Button>
        </div>
      </div>
    </ResponsiveModal>
  );
}
