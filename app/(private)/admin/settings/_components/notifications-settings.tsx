"use client";

import { useState, useEffect } from "react";
import useSWR from "swr";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { getScopedStorageKey } from "@/lib/client/swr-cache";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getAutoBookingStatusAction } from "@/app/actions/notifications";
import {
  getPushStatusAction,
  removePushSubscriptionAction,
  savePushSubscriptionAction,
  sendTestPushAction,
} from "@/app/actions/push";
import {
  isBrowserPushSupported,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush,
} from "@/lib/client/push-client";
import {
  Calendar,
  CalendarX,
  Package,
  Last,
  Coffee,
  CheckCircle,
  BellRing,
  Clock,
  LoaderLines,
} from "@boxicons/react";

export interface NotificationPreferences {
  // Feed do Sino
  notifyCheckin: boolean;
  notifyBookingRequests: boolean;
  notifyCancellations: boolean;
  notifyLastSession: boolean;
  notifyPackageExpiry: boolean;
  notifyLowStock: boolean;

  // Resumo Matinal
  dailyKickoff: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  notifyCheckin: true,
  notifyBookingRequests: true,
  notifyCancellations: true,
  notifyLastSession: true,
  notifyPackageExpiry: true,
  notifyLowStock: true,
  dailyKickoff: true,
};

const STORAGE_KEY = "totten_notification_preferences";

export function NotificationsSettings() {
  const { data: session } = useSession();
  const userScope = session?.user?.id
    ? `${session.user.organizationId ?? "no-org"}:${session.user.id}`
    : null;
  const prefsKey = getScopedStorageKey(STORAGE_KEY, userScope);

  const [preferences, setPreferences] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES,
  );
  const [isLoaded, setIsLoaded] = useState(false);
  const [pushSupported, setPushSupported] = useState(true);
  const [pushPermission, setPushPermission] = useState<NotificationPermission>("default");
  const [pushBusy, setPushBusy] = useState(false);
  const [pushTesting, setPushTesting] = useState(false);
  const [deviceSubscribed, setDeviceSubscribed] = useState(false);

  const { data: pushStatus, mutate: mutatePushStatus } = useSWR(
    "admin/push-status",
    getPushStatusAction,
    {
      revalidateOnFocus: false,
      revalidateOnMount: true,
      dedupingInterval: 5000,
    },
  );

  useEffect(() => {
    if (!isBrowserPushSupported()) {
      setPushSupported(false);
      return;
    }
    setPushPermission(Notification.permission);
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.pushManager?.getSubscription())
      .then((sub) => setDeviceSubscribed(Boolean(sub)))
      .catch(() => setDeviceSubscribed(false));
  }, []);

  const handleEnableDevicePush = async () => {
    setPushBusy(true);
    try {
      const result = await subscribeBrowserToPush();
      if (result.permission) {
        setPushPermission(result.permission);
      }

      if (!result.ok) {
        if (result.error === "PERMISSION_DENIED") {
          toast.error(
            "Permissão bloqueada no navegador. Desbloqueie nas configurações do site.",
          );
        } else if (result.error === "UNSUPPORTED") {
          toast.error("Este navegador não suporta notificações Push.");
        } else {
          toast.error("Não foi possível ativar as notificações neste aparelho.");
        }
        return;
      }

      if (result.subscription?.endpoint) {
        const saved = await savePushSubscriptionAction({
          endpoint: result.subscription.endpoint,
          keys: {
            p256dh: result.subscription.keys?.p256dh,
            auth: result.subscription.keys?.auth,
          },
          userAgent: navigator.userAgent,
        });
        if (saved.success) {
          setDeviceSubscribed(true);
          mutatePushStatus();
          toast.success("Notificações Push ativadas neste aparelho!");
        } else {
          toast.error(saved.error || "Erro ao registrar dispositivo.");
        }
      } else if (result.error === "VAPID_NOT_CONFIGURED") {
        toast.info(
          "Permissão concedida! Falta configurar as chaves VAPID no servidor para receber push em segundo plano.",
        );
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisableDevicePush = async () => {
    setPushBusy(true);
    try {
      const res = await unsubscribeBrowserFromPush();
      if (res.endpoint) {
        await removePushSubscriptionAction(res.endpoint);
      }
      setDeviceSubscribed(false);
      mutatePushStatus();
      toast.success("Notificações Push desativadas neste aparelho.");
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    setPushTesting(true);
    try {
      const res = await sendTestPushAction();
      if (res.success) {
        toast.success(
          `Notificação de teste enviada para ${res.sent || 1} aparelho(s)!`,
        );
      } else {
        toast.error(res.error || "Não foi possível enviar a notificação de teste.");
      }
    } finally {
      setPushTesting(false);
    }
  };

  // SWR: Revalida ao montar com deduplicação curta de 5s
  const { data: autoBookingRes } = useSWR(
    "admin/auto-booking-status",
    getAutoBookingStatusAction,
    {
      revalidateOnFocus: false,
      revalidateOnMount: true,
      dedupingInterval: 5000,
    },
  );

  const isAutoBookingActive = autoBookingRes?.success ? autoBookingRes.isActive : null;

  // Carrega as preferências do navegador escopadas por conta
  useEffect(() => {
    setPreferences(DEFAULT_NOTIFICATION_PREFERENCES);
    if (!prefsKey) {
      setIsLoaded(false);
      return;
    }

    try {
      const saved = localStorage.getItem(prefsKey);
      if (saved) {
        setPreferences({
          ...DEFAULT_NOTIFICATION_PREFERENCES,
          ...JSON.parse(saved),
        });
      }
    } catch {
      // Fallback para valores padrão
    } finally {
      setIsLoaded(true);
    }
  }, [prefsKey]);

  // Atualiza e persiste a preferência selecionada
  const handleToggle = (key: keyof NotificationPreferences, value: boolean) => {
    const updated = { ...preferences, [key]: value };
    setPreferences(updated);

    if (!prefsKey) return;
    try {
      localStorage.setItem(prefsKey, JSON.stringify(updated));
      toast.success("Preferência de alerta atualizada!");
    } catch {
      toast.error("Erro ao salvar preferência no navegador");
    }

  };

  return (
    <Card className="border-none shadow-none bg-transparent rounded-none md:rounded-3xl md:border md:border-border/60 md:bg-card md:shadow-xs overflow-hidden">
      {/* Header limpo e chapado no mobile */}
      <CardHeader className="px-0 pt-0 pb-4 md:p-6 md:pb-2">
        <CardTitle className="text-xl font-bold tracking-tight text-foreground">
          Alertas do Sistema
        </CardTitle>
        <CardDescription className="text-sm text-muted-foreground mt-1">
          Defina quais avisos e oportunidades você deseja visualizar no seu dia a dia.
        </CardDescription>
      </CardHeader>

      <CardContent className="px-0 pb-0 md:p-6 md:pt-4 grid gap-8">
        {/* GRUPO 1: FEED DO SINO (NO CABEÇALHO) */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-sm text-foreground uppercase tracking-wider">
              Avisos no Sino do Painel (Feed Silencioso)
            </h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Essas atividades geram alertas no ícone do sino para você consultar no seu ritmo entre atendimentos.
          </p>

          <div className="grid gap-3 pt-1">
            {/* Check-ins */}
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-border/50 p-4 bg-background/50 hover:bg-muted/20 transition-colors">
              <div className="flex items-center gap-3.5">
                <div className="h-9 w-9 bg-primary/10 rounded-full flex items-center justify-center shrink-0 text-primary">
                  <CheckCircle className="h-4 w-4" />
                </div>
                <div>
                  <Label className="text-sm font-semibold text-foreground cursor-pointer">
                    Check-in de Clientes
                  </Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Avisar quando um cliente confirmar presença pelo Totem de autoatendimento.
                  </p>
                </div>
              </div>
              <Switch
                checked={preferences.notifyCheckin}
                onCheckedChange={(val) => handleToggle("notifyCheckin", val)}
                disabled={!isLoaded}
              />
            </div>

            {/* Agendamentos Online */}
            <div
              className={cn(
                "flex items-center justify-between gap-4 rounded-2xl border border-border/50 p-4 transition-colors",
                isAutoBookingActive === false
                  ? "bg-muted/20 opacity-75"
                  : "bg-background/50 hover:bg-muted/20",
              )}
            >
              <div className="flex items-center gap-3.5">
                <div className="h-9 w-9 bg-blue-500/10 rounded-full flex items-center justify-center shrink-0 text-blue-500">
                  <Calendar className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Label
                      className={cn(
                        "text-sm font-semibold text-foreground",
                        isAutoBookingActive === false
                          ? "cursor-default"
                          : "cursor-pointer",
                      )}
                    >
                      Solicitações de Agendamento Online
                    </Label>
                    {isAutoBookingActive === false && (
                      <Badge
                        variant="secondary"
                        className="text-[10px] font-semibold bg-muted/80 text-muted-foreground border border-border/60"
                      >
                        Desativado no Autoatendimento
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {isAutoBookingActive === false ? (
                      <>
                        O autoagendamento está desativado. Para receber solicitações,{" "}
                        <Link
                          href="/admin/custom-page"
                          className="text-primary underline font-medium hover:text-primary/80"
                        >
                          ative a sua Página Personalizada
                        </Link>
                        .
                      </>
                    ) : (
                      "Avisar quando novos clientes solicitarem horários pelo seu link público."
                    )}
                  </p>
                </div>
              </div>
              <Switch
                checked={
                  isAutoBookingActive === false
                    ? false
                    : preferences.notifyBookingRequests
                }
                onCheckedChange={(val) =>
                  handleToggle("notifyBookingRequests", val)
                }
                disabled={!isLoaded || isAutoBookingActive === false}
              />
            </div>

            {/* Cancelamentos pelo Cliente */}
            <div
              className={cn(
                "flex items-center justify-between gap-4 rounded-2xl border border-border/50 p-4 transition-colors",
                isAutoBookingActive === false
                  ? "bg-muted/20 opacity-75"
                  : "bg-background/50 hover:bg-muted/20",
              )}
            >
              <div className="flex items-center gap-3.5">
                <div className="h-9 w-9 bg-rose-500/10 rounded-full flex items-center justify-center shrink-0 text-rose-500">
                  <CalendarX className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Label
                      className={cn(
                        "text-sm font-semibold text-foreground",
                        isAutoBookingActive === false
                          ? "cursor-default"
                          : "cursor-pointer",
                      )}
                    >
                      Cancelamento de Horário pelo Cliente
                    </Label>
                    {isAutoBookingActive === false && (
                      <Badge
                        variant="secondary"
                        className="text-[10px] font-semibold bg-muted/80 text-muted-foreground border border-border/60"
                      >
                        Desativado no Autoatendimento
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {isAutoBookingActive === false ? (
                      <>
                        Com o autoatendimento desativado, clientes não conseguem desmarcar horários online.{" "}
                        <Link
                          href="/admin/custom-page"
                          className="text-primary underline font-medium hover:text-primary/80"
                        >
                          Ver autoatendimento
                        </Link>
                        .
                      </>
                    ) : (
                      "Sinalizar quando um cliente desmarcar pela Área do Cliente, liberando o horário para novos encaixes."
                    )}
                  </p>
                </div>
              </div>
              <Switch
                checked={
                  isAutoBookingActive === false
                    ? false
                    : preferences.notifyCancellations
                }
                onCheckedChange={(val) =>
                  handleToggle("notifyCancellations", val)
                }
                disabled={!isLoaded || isAutoBookingActive === false}
              />
            </div>

            {/* Vencimento de Planos e Pacotes */}
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-border/50 p-4 bg-background/50 hover:bg-muted/20 transition-colors">
              <div className="flex items-center gap-3.5">
                <div className="h-9 w-9 bg-rose-500/10 rounded-full flex items-center justify-center shrink-0 text-rose-500">
                  <Clock className="h-4 w-4" />
                </div>
                <div>
                  <Label className="text-sm font-semibold text-foreground cursor-pointer">
                    Vencimento de Planos e Pacotes
                  </Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Avisar no sino quando um plano/pacote estiver perto do vencimento, vencer hoje ou for bloqueado automaticamente.
                  </p>
                </div>
              </div>
              <Switch
                checked={preferences.notifyPackageExpiry}
                onCheckedChange={(val) => handleToggle("notifyPackageExpiry", val)}
                disabled={!isLoaded}
              />
            </div>

            {/* Última Sessão de Pacote */}
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-border/50 p-4 bg-background/50 hover:bg-muted/20 transition-colors">
              <div className="flex items-center gap-3.5">
                <div className="h-9 w-9 bg-amber-500/10 rounded-full flex items-center justify-center shrink-0 text-amber-500">
                  <Last className="h-4 w-4" />
                </div>
                <div>
                  <Label className="text-sm font-semibold text-foreground cursor-pointer">
                    Última Sessão de Pacote
                  </Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Avisar no sino quando um cliente estiver realizando o encerramento do pacote no dia.
                  </p>
                </div>
              </div>
              <Switch
                checked={preferences.notifyLastSession}
                onCheckedChange={(val) => handleToggle("notifyLastSession", val)}
                disabled={!isLoaded}
              />
            </div>

            {/* Estoque */}
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-border/50 p-4 bg-background/50 hover:bg-muted/20 transition-colors">
              <div className="flex items-center gap-3.5">
                <div className="h-9 w-9 bg-amber-500/10 rounded-full flex items-center justify-center shrink-0 text-amber-500">
                  <Package className="h-4 w-4" />
                </div>
                <div>
                  <Label className="text-sm font-semibold text-foreground cursor-pointer">
                    Estoque Mínimo Atingido
                  </Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Avisar no sino quando insumos ou produtos de revenda estiverem acabando.
                  </p>
                </div>
              </div>
              <Switch
                checked={preferences.notifyLowStock}
                onCheckedChange={(val) => handleToggle("notifyLowStock", val)}
                disabled={!isLoaded}
              />
            </div>
          </div>
        </div>

        {/* GRUPO 2: RESUMO MATINAL NO DASHBOARD */}
        <div className="space-y-3 pt-2 border-t border-border/40">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-sm text-foreground uppercase tracking-wider">
              Resumo Matinal (Dashboard)
            </h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Apresentação rápida do panorama do seu dia assim que você acessa o sistema.
          </p>

          <div className="grid gap-3 pt-1">
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-border/50 p-4 bg-background/50 hover:bg-muted/20 transition-colors">
              <div className="flex items-center gap-3.5">
                <div className="h-9 w-9 bg-emerald-500/10 rounded-full flex items-center justify-center shrink-0 text-emerald-500">
                  <Coffee className="h-4 w-4" />
                </div>
                <div>
                  <Label className="text-sm font-semibold text-foreground cursor-pointer">
                    Cartão &quot;Daily Kickoff&quot; no Dashboard
                  </Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Exibir cartão com o resumo de atendimentos e aniversariantes do dia (dispensável com 1 clique).
                  </p>
                </div>
              </div>
              <Switch
                checked={preferences.dailyKickoff}
                onCheckedChange={(val) => handleToggle("dailyKickoff", val)}
                disabled={!isLoaded}
              />
            </div>
          </div>
        </div>

        {/* GRUPO 3: NOTIFICAÇÕES NO CELULAR (PUSH NATIVO PWA) */}
        <div className="space-y-3 pt-2 border-t border-border/40">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-sm text-foreground uppercase tracking-wider">
              Notificações no Celular (App / Push Nativo)
            </h3>
            {pushStatus?.configured === false && (
              <Badge
                variant="secondary"
                className="text-[10px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30"
              >
                Chaves VAPID pendentes
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Receba alertas fora do painel (mesmo com o app fechado) quando planos vencerem hoje ou forem bloqueados automaticamente.
          </p>

          <div className="rounded-2xl border border-border/50 p-4 bg-background/50 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3.5">
                <div className="h-9 w-9 bg-primary/10 rounded-full flex items-center justify-center shrink-0 text-primary">
                  <BellRing className="h-4 w-4" />
                </div>
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      Status neste aparelho
                    </span>
                    {!pushSupported ? (
                      <Badge variant="secondary" className="text-[10px]">
                        Não suportado
                      </Badge>
                    ) : pushPermission === "denied" ? (
                      <Badge
                        variant="secondary"
                        className="text-[10px] bg-rose-500/10 text-rose-600 dark:text-rose-400"
                      >
                        Bloqueado no navegador
                      </Badge>
                    ) : deviceSubscribed ||
                      (pushPermission === "granted" &&
                        (pushStatus?.deviceCount ?? 0) > 0) ? (
                      <Badge
                        variant="secondary"
                        className="text-[10px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      >
                        Ativo ({pushStatus?.deviceCount ?? 1} aparelho
                        {(pushStatus?.deviceCount ?? 1) === 1 ? "" : "s"})
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px]">
                        Desativado
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {!pushSupported
                      ? "Instale o Totten na tela inicial do celular ou use um navegador compatível para receber notificações."
                      : pushPermission === "denied"
                        ? "Toque no cadeado ao lado do endereço do site e altere Notificações para Permitir."
                        : pushStatus?.configured === false
                          ? "Configure NEXT_PUBLIC_VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY no servidor para habilitar o envio em segundo plano."
                          : "Alertas de vencimento de planos/pacotes também são enviados por e-mail automaticamente."}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {pushSupported && pushPermission !== "denied" && (
                  <>
                    {deviceSubscribed ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-xl"
                        onClick={handleDisableDevicePush}
                        disabled={pushBusy}
                      >
                        {pushBusy ? (
                          <LoaderLines className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                        ) : null}
                        Desativar neste aparelho
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        className="rounded-xl"
                        onClick={handleEnableDevicePush}
                        disabled={pushBusy}
                      >
                        {pushBusy ? (
                          <LoaderLines className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                        ) : null}
                        Ativar neste aparelho
                      </Button>
                    )}
                  </>
                )}

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="rounded-xl"
                  onClick={handleSendTestPush}
                  disabled={
                    pushTesting ||
                    pushStatus?.configured === false ||
                    (pushStatus?.deviceCount ?? 0) === 0
                  }
                >
                  {pushTesting ? (
                    <LoaderLines className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  ) : null}
                  Enviar notificação de teste
                </Button>
              </div>
            </div>
          </div>
        </div>

      </CardContent>
    </Card>
  );
}
