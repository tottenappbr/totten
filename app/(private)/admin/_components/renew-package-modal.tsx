"use client";

import React, { useEffect, useState } from "react";
import { ResponsiveModal } from "../agenda/_components/responsive-modal";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LoaderDots } from "@boxicons/react";
import { toast } from "sonner";
import { getPaymentMethods } from "@/app/actions/payment-methods";
import { OrganizationPaymentMethod } from "@/types/finance";
import { renewPackageAction } from "@/app/actions/packages";
import { formatBrasiliaDate } from "@/lib/date-utils";

export interface RenewPackageModalData {
  id: string;
  name: string;
  clientName?: string;
  totalSessions: number;
  price: number;
  expiresAt?: string | null;
  validityDays?: number | null;
}

interface RenewPackageModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  packageData: RenewPackageModalData | null;
  onRenewed?: () => void;
}

export function RenewPackageModal({
  open,
  onOpenChange,
  packageData,
  onRenewed,
}: RenewPackageModalProps) {
  const [paymentMethods, setPaymentMethods] = useState<OrganizationPaymentMethod[]>([]);
  const [loadingMethods, setLoadingMethods] = useState(false);
  const [loading, setLoading] = useState(false);

  const [payUpfront, setPayUpfront] = useState(true);
  const [selectedMethod, setSelectedMethod] = useState("");
  const [generateInstallments, setGenerateInstallments] = useState(false);
  const [installmentsCount, setInstallmentsCount] = useState<number>(2);
  const [keepCycleDate, setKeepCycleDate] = useState(true);

  useEffect(() => {
    if (!open) {
      setPayUpfront(true);
      setSelectedMethod("");
      setGenerateInstallments(false);
      setInstallmentsCount(2);
      setKeepCycleDate(true);
      return;
    }

    const loadMethods = async () => {
      setLoadingMethods(true);
      try {
        const methodsData = await getPaymentMethods();
        setPaymentMethods((methodsData || []) as OrganizationPaymentMethod[]);
      } catch (err) {
        console.error("[RenewPackageModal] Erro ao carregar formas de pagamento:", err);
      } finally {
        setLoadingMethods(false);
      }
    };
    loadMethods();
  }, [open]);

  if (!packageData) return null;

  const canKeepCycle = Boolean(packageData.expiresAt && packageData.validityDays);
  const formattedPrice = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(packageData.price || 0));

  const handleConfirmRenewal = async () => {
    if (payUpfront && !selectedMethod) {
      toast.error("Selecione a forma de pagamento.");
      return;
    }
    if (
      !payUpfront &&
      generateInstallments &&
      (installmentsCount < 2 || installmentsCount > 48)
    ) {
      toast.error("O número de parcelas deve ser entre 2 e 48.");
      return;
    }

    setLoading(true);
    try {
      const selectedPm = paymentMethods.find((pm) => pm.id === selectedMethod);
      const res = await renewPackageAction({
        sourcePackageId: packageData.id,
        payUpfront,
        paymentMethod: payUpfront
          ? selectedPm
            ? selectedPm.type
            : selectedMethod
          : null,
        paymentMethodId: payUpfront ? (selectedPm ? selectedPm.id : null) : null,
        generateInstallments: !payUpfront ? generateInstallments : false,
        installmentsCount,
        keepCycleDate: canKeepCycle ? keepCycleDate : false,
      });

      if (!res.success) {
        toast.error(res.error || "Não foi possível renovar o plano/pacote.");
        return;
      }

      toast.success("Plano/pacote renovado com sucesso!");
      onRenewed?.();
      onOpenChange(false);
    } catch (err) {
      console.error("[RenewPackageModal] Erro:", err);
      toast.error("Erro de comunicação com o servidor.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title="Renovar Plano / Pacote"
    >
      <div className="flex flex-col gap-4 py-4 px-1">
        <div className="bg-muted/30 p-4 rounded-2xl border border-border space-y-2">
          <div className="text-primary font-bold text-xs uppercase tracking-wider">
            Novo Ciclo
          </div>
          {packageData.clientName && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Cliente:</span>
              <span className="font-bold text-foreground">
                {packageData.clientName}
              </span>
            </div>
          )}
          <div className="flex justify-between text-sm gap-3">
            <span className="text-muted-foreground">Plano/Pacote:</span>
            <span className="font-bold text-foreground text-right truncate">
              {packageData.name}
            </span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Sessões:</span>
            <span className="font-bold text-foreground">
              {packageData.totalSessions}
            </span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Valor:</span>
            <span className="font-bold text-primary">{formattedPrice}</span>
          </div>
          {packageData.expiresAt && (
            <div className="flex justify-between text-xs pt-1 border-t border-border/50">
              <span className="text-muted-foreground">Vencimento anterior:</span>
              <span className="font-semibold text-foreground">
                {formatBrasiliaDate(packageData.expiresAt)}
              </span>
            </div>
          )}
        </div>

        {canKeepCycle && (
          <div className="flex flex-row items-center justify-between rounded-2xl border border-border/50 p-3 bg-muted/20">
            <div className="space-y-0.5 pr-4">
              <Label className="text-sm font-bold">
                Manter dia de vencimento do ciclo anterior
              </Label>
              <p className="text-[11px] text-muted-foreground leading-tight">
                Ex.: se encerrou dia 22, o novo ciclo vai até dia 22 do próximo mês.
              </p>
            </div>
            <Switch
              checked={keepCycleDate}
              onCheckedChange={setKeepCycleDate}
              disabled={loading}
            />
          </div>
        )}

        <div className="my-1 border-t border-border/50" />

        <div className="flex flex-col gap-4">
          <div className="flex flex-row items-center justify-between rounded-2xl border border-border/50 p-3 bg-muted/20">
            <div className="space-y-0.5 pr-4">
              <Label className="text-sm font-bold">Pagar à Vista?</Label>
              <p className="text-[11px] text-muted-foreground leading-tight">
                Registra o valor total no caixa agora.
              </p>
            </div>
            <Switch
              checked={payUpfront}
              onCheckedChange={(val) => {
                setPayUpfront(val);
                if (val) setGenerateInstallments(false);
              }}
              disabled={loading}
              className="data-[state=checked]:bg-primary"
            />
          </div>

          {payUpfront && (
            <div className="flex flex-col gap-2 animate-in fade-in zoom-in-95 duration-200">
              <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground ml-1">
                Forma de Pagamento
              </Label>
              <Select
                value={selectedMethod}
                onValueChange={setSelectedMethod}
                disabled={loading || loadingMethods}
              >
                <SelectTrigger className="bg-muted/40 border-none h-12 transition-all">
                  <SelectValue
                    placeholder={
                      loadingMethods
                        ? "Carregando..."
                        : "Como o cliente está pagando?"
                    }
                  />
                </SelectTrigger>
                <SelectContent className="border border-border/50 bg-background shadow-xl rounded-2xl">
                  {paymentMethods
                    .filter((pm) => pm.isActive)
                    .map((pm) => (
                      <SelectItem
                        key={pm.id}
                        value={pm.id}
                        className="rounded-2xl py-2 font-medium"
                      >
                        {pm.name}
                        {Number(pm.feePercentage) > 0 && (
                          <span className="text-muted-foreground ml-1.5 text-xs">
                            ({Number(pm.feePercentage)}%)
                          </span>
                        )}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {!payUpfront && (
            <div className="flex flex-col gap-4 animate-in fade-in zoom-in-95 duration-200">
              <div className="flex flex-row items-center justify-between rounded-2xl border border-border/50 p-3 bg-amber-500/10 dark:bg-amber-500/5">
                <div className="space-y-0.5 pr-4">
                  <Label className="text-sm font-bold text-amber-700 dark:text-amber-500">
                    Parcelar Pagamento?
                  </Label>
                  <p className="text-[11px] text-amber-600/80 dark:text-amber-500/80 leading-tight">
                    Dividir em parcelas mensais no Contas a Receber.
                  </p>
                </div>
                <Switch
                  checked={generateInstallments}
                  onCheckedChange={setGenerateInstallments}
                  disabled={loading}
                />
              </div>

              {!generateInstallments && (
                <p className="text-[11px] text-muted-foreground px-1 leading-relaxed">
                  O valor de {formattedPrice} será registrado como pendência única no{" "}
                  <strong>Contas a Receber</strong>.
                </p>
              )}

              {generateInstallments && (
                <div className="flex flex-col gap-2">
                  <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground ml-1">
                    Quantidade de Parcelas
                  </Label>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={2}
                    max={48}
                    step={1}
                    value={installmentsCount}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "") {
                        setInstallmentsCount(0);
                        return;
                      }
                      let num = parseInt(val, 10);
                      if (isNaN(num)) return;
                      if (num < 2) num = 2;
                      if (num > 48) num = 48;
                      setInstallmentsCount(num);
                    }}
                    disabled={loading}
                    className="h-12 w-32 bg-muted/40 border-none"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2 pb-2 mt-4">
          <Button
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={loading}
            className="h-12 font-bold w-full sm:w-1/2"
          >
            Cancelar
          </Button>
          <Button
            onClick={handleConfirmRenewal}
            disabled={loading}
            className="h-12 font-black bg-primary text-primary-foreground w-full sm:w-1/2 active:scale-[0.98] transition-all"
          >
            {loading ? (
              <>
                <LoaderDots className="h-5 w-5 mr-2 animate-spin" />
                Renovando...
              </>
            ) : (
              "Confirmar Renovação"
            )}
          </Button>
        </div>
      </div>
    </ResponsiveModal>
  );
}
