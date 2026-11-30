"use client";

import { useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { updateAppointment } from "@/app/actions/appointments";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  CalendarCheck,
  Clock,
  ArrowUpRight,
  CheckCircle,
  XCircle,
  ChevronRight,
  CreditCard,
  User,
  Cog,
  Shield,
  Whatsapp,
  Copy,
  Check,
  Link as LinkIcon,
  Globe,
  CalendarAlt,
} from "@boxicons/react";
import type { BoxIconProps } from "@boxicons/react";
import { cn } from "@/lib/utils";

interface AutoDashboardClientProps {
  initialData: {
    metrics: {
      totalSelfService: number;
      pendingRequests: number;
      approvedSelfService: number;
      conversionRate: number;
      totalPixDepositsMonth: number;
    };
    settings: {
      isMercadoPagoActive: boolean;
      requirePrepayment: boolean;
      pixKey: string;
      pixExpirationMinutes: number;
    };
    channels: {
      slug: string;
      globalReady: boolean;
      bookingReady: boolean;
      bioReady: boolean;
      siteReady: boolean;
      hasOpenSchedule: boolean;
      onlineServicesCount: number;
      onlinePackagesCount: number;
    };
    whatsappAuto: {
      connectionStatus: string;
      clientActiveCount: number;
      clientTotalCount: number;
      professionalActiveCount: number;
      professionalTotalCount: number;
      reminderEnabled: boolean;
      reminderHoursBefore: number;
      confirmationEnabled: boolean;
      birthdayEnabled: boolean;
    };
    recentPending: any[];
  };
}

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function AutoKpiCard({
  title,
  value,
  description,
  icon: Icon,
}: {
  title: string;
  value: string | number;
  description: string;
  icon: React.ForwardRefExoticComponent<
    BoxIconProps & React.RefAttributes<SVGSVGElement>
  >;
}) {
  return (
    <Card className="relative overflow-hidden border border-border/50 shadow-md bg-card flex flex-col justify-between min-w-[82vw] md:min-w-0 snap-center shrink-0 rounded-2xl dark:border-white/10 dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] transition-all">
      <Icon
        aria-hidden="true"
        pack="filled"
        width={70}
        height={70}
        rotate={-10}
        className="pointer-events-none absolute -right-1 top-1/2 -translate-y-1/2 text-foreground/10"
      />
      <Icon
        aria-hidden="true"
        pack="filled"
        width={34}
        height={34}
        rotate={20}
        className="pointer-events-none absolute right-9 -bottom-3 text-foreground/10"
      />

      <CardHeader className="relative z-10 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="relative z-10">
        <div className="text-3xl font-bold text-foreground tracking-tight">
          {value}
        </div>
        <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          {description}
        </p>
      </CardContent>
    </Card>
  );
}

export function AutoDashboardClient({ initialData }: AutoDashboardClientProps) {
  const router = useRouter();
  const { metrics, settings, channels, whatsappAuto, recentPending } = initialData;
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [copiedChannel, setCopiedChannel] = useState<string | null>(null);

  const handleStatusChange = async (id: string, newStatus: string) => {
    setLoadingId(id);
    try {
      const res = await updateAppointment(id, {
        status: newStatus,
        paymentMethod: null,
        observations: "",
        hasCharge: false,
      });

      if (res.success) {
        toast.success(
          `Solicitação ${newStatus === "aprovado" ? "aprovada" : "recusada"} com sucesso.`
        );
        router.refresh();
      } else {
        toast.error(res.error || "Erro ao processar solicitação.");
      }
    } catch {
      toast.error("Ocorreu um erro ao processar a solicitação.");
    } finally {
      setLoadingId(null);
    }
  };

  const handleCopyChannelUrl = async (channelId: string, pathSuffix: string) => {
    const origin =
      typeof window !== "undefined" && window.location.origin.includes("localhost")
        ? window.location.origin
        : "https://www.totten.com.br";
    const fullUrl = `${origin}/${channels.slug}${pathSuffix}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedChannel(channelId);
      toast.success("Link copiado!");
      setTimeout(() => setCopiedChannel((prev) => (prev === channelId ? null : prev)), 2000);
    } catch {
      toast.info(fullUrl);
    }
  };

  const pixModeDescription = !settings.requirePrepayment
    ? "Sinal antecipado desativado"
    : settings.isMercadoPagoActive
      ? "Mercado Pago Automático"
      : "Chave PIX Manual";

  const publicChannels = [
    {
      id: "booking",
      title: "Agenda Online",
      pathSuffix: "/agendar",
      ready: channels.bookingReady,
      subtitle: channels.bookingReady
        ? `${channels.onlineServicesCount} serviço(s) ativo(s)`
        : "Falta configurar serviços ou página",
      icon: CalendarAlt,
    },
    {
      id: "bio",
      title: "Link na Bio",
      pathSuffix: "",
      ready: channels.bioReady,
      subtitle: channels.bioReady ? "Pronto para Instagram" : "Adicione botões e salve",
      icon: LinkIcon,
    },
    {
      id: "site",
      title: "Site Profissional",
      pathSuffix: "/site",
      ready: channels.siteReady,
      subtitle: channels.siteReady ? "Site publicado" : "Configure a apresentação",
      icon: Globe,
    },
  ];

  const isWhatsAppConnected = whatsappAuto.connectionStatus === "CONNECTED";

  return (
    <div className="space-y-6">
      {/* Alerta de Solicitações Pendentes (padrão do Dashboard principal) */}
      {metrics.pendingRequests > 0 && (
        <div className="p-4 rounded-2xl border bg-amber-500/10 border-amber-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-amber-500 text-white flex items-center justify-center font-bold shrink-0">
              {metrics.pendingRequests}
            </div>
            <div>
              <p className="font-bold text-sm text-foreground">
                {metrics.pendingRequests === 1
                  ? "1 solicitação aguardando sua confirmação"
                  : `${metrics.pendingRequests} solicitações aguardando sua confirmação`}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Aprove ou recuse rapidamente abaixo ou acesse a fila completa de pedidos.
              </p>
            </div>
          </div>
          <Button size="sm" asChild className="rounded-xl font-semibold shrink-0">
            <Link href="/admin/auto/requests">
              Ver Solicitações
              <ArrowUpRight className="w-4 h-4 ml-1" />
            </Link>
          </Button>
        </div>
      )}

      {/* 4 Cards de KPI no padrão visual nativo do Totten */}
      <div className="flex overflow-x-auto pb-2 -mx-4 px-4 snap-x snap-mandatory scroll-smooth md:grid md:grid-cols-2 xl:grid-cols-4 md:overflow-visible md:pb-0 md:px-0 md:mx-0 gap-4 [&::-webkit-scrollbar]:hidden">
        <AutoKpiCard
          title="Agendamentos Online"
          value={metrics.totalSelfService}
          description="Gerados pelo link público"
          icon={CalendarCheck}
        />
        <AutoKpiCard
          title="Pendentes de Aprovação"
          value={metrics.pendingRequests}
          description={
            metrics.pendingRequests === 0 ? "Fila zerada" : "Aguardando confirmação"
          }
          icon={Clock}
        />
        <AutoKpiCard
          title="Taxa de Conversão"
          value={`${metrics.conversionRate}%`}
          description={`${metrics.approvedSelfService} confirmados`}
          icon={CheckCircle}
        />
        <AutoKpiCard
          title="Sinais PIX (Mês)"
          value={formatBRL(metrics.totalPixDepositsMonth)}
          description={pixModeDescription}
          icon={CreditCard}
        />
      </div>

      {/* Grid Principal */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Coluna Esquerda (2/3): Canais Públicos + Solicitações Recentes */}
        <div className="xl:col-span-2 flex flex-col gap-6">
          {/* Card A: Canais Públicos & Atalhos */}
          <Card className="border border-border/50 shadow-md bg-card rounded-2xl dark:border-white/10">
            <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base font-bold text-foreground">
                  Canais Públicos e Links
                </CardTitle>
                <CardDescription className="text-xs">
                  Acompanhe o que já está no ar e acesse rapidamente as configurações do autoatendimento.
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" asChild className="rounded-xl h-9 gap-1.5 shrink-0">
                <Link href="/admin/custom-page">
                  <Cog className="w-4 h-4" />
                  Página Personalizada
                </Link>
              </Button>
            </CardHeader>

            <CardContent className="space-y-4">
              {!channels.hasOpenSchedule && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                    Horários de funcionamento ainda não estão abertos em Regras e Horários.
                  </span>
                  <Link
                    href="/admin/self-service"
                    className="text-xs font-semibold text-primary hover:underline shrink-0"
                  >
                    Configurar horários →
                  </Link>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {publicChannels.map((ch) => {
                  const ChannelIcon = ch.icon;
                  const isCopied = copiedChannel === ch.id;

                  return (
                    <div
                      key={ch.id}
                      className="rounded-xl border border-border/60 bg-muted/20 p-3.5 flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="h-8 w-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                            <ChannelIcon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-foreground truncate">
                              {ch.title}
                            </p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {ch.subtitle}
                            </p>
                          </div>
                        </div>
                        <Badge
                          variant="secondary"
                          className={cn(
                            "text-[10px] font-bold shrink-0",
                            ch.ready
                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                          )}
                        >
                          {ch.ready ? "Ativo" : "Pendente"}
                        </Badge>
                      </div>

                      {ch.ready && channels.slug ? (
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleCopyChannelUrl(ch.id, ch.pathSuffix)}
                            className="flex-1 h-8 rounded-lg text-xs gap-1"
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                                Copiado
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                Copiar
                              </>
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            asChild
                            className="h-8 px-2.5 rounded-lg text-xs"
                          >
                            <Link
                              href={`/${channels.slug}${ch.pathSuffix}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Abrir ${ch.title}`}
                            >
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </Link>
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          asChild
                          className="w-full h-8 rounded-lg text-xs font-semibold"
                        >
                          <Link href="/admin/custom-page">Configurar</Link>
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Atalhos de navegação rápida do módulo */}
              <div className="flex flex-wrap gap-2 pt-2 border-t border-border/50">
                <Button variant="ghost" size="sm" asChild className="h-8 rounded-lg text-xs font-medium">
                  <Link href="/admin/self-service">Regras e Horários</Link>
                </Button>
                <Button variant="ghost" size="sm" asChild className="h-8 rounded-lg text-xs font-medium">
                  <Link href="/admin/whatsapp-auto">WhatsApp Automático</Link>
                </Button>
                <Button variant="ghost" size="sm" asChild className="h-8 rounded-lg text-xs font-medium">
                  <Link href="/admin/auto/requests">Fila de Solicitações</Link>
                </Button>
                <Button variant="ghost" size="sm" asChild className="h-8 rounded-lg text-xs font-medium">
                  <Link href="/admin/services/new">Novo Serviço</Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Card B: Solicitações Recentes */}
          <Card className="border border-border/50 shadow-md bg-card rounded-2xl dark:border-white/10">
            <CardHeader className="pb-3 flex flex-row items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base font-bold text-foreground">
                  Solicitações Recentes
                </CardTitle>
                <CardDescription className="text-xs">
                  Últimos agendamentos aguardando confirmação ou pagamento PIX.
                </CardDescription>
              </div>
              {recentPending.length > 0 && (
                <Button variant="ghost" size="sm" asChild className="text-xs gap-1 font-semibold text-primary shrink-0">
                  <Link href="/admin/auto/requests">
                    Ver todas ({metrics.pendingRequests})
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                </Button>
              )}
            </CardHeader>

            <CardContent>
              {recentPending.length === 0 ? (
                <div className="py-8 px-4 rounded-xl border border-dashed border-border/70 bg-muted/20 text-center space-y-2">
                  <div className="w-11 h-11 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                    <CheckCircle className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-foreground">
                    Sem solicitações pendentes
                  </p>
                  <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                    Todos os pedidos recentes já foram aprovados ou confirmados automaticamente.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {recentPending.map((req) => {
                    const extraCount = Array.isArray(req.additional_services)
                      ? req.additional_services.length
                      : 0;
                    return (
                      <div
                        key={req.id}
                        className="p-3.5 rounded-xl border border-border/60 bg-muted/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center shrink-0">
                            <User className="w-4 h-4 text-muted-foreground" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-foreground truncate">
                                {req.client?.name}
                              </p>
                              {req.mp_payment_id ? (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-[#009EE3]/40 text-[#009EE3] font-bold">
                                  PIX Automático
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-amber-500/40 text-amber-600 dark:text-amber-400">
                                  Aprovação Manual
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {req.snapshot_service_name || req.service?.name}
                              {extraCount > 0 ? ` (+${extraCount} serviço${extraCount > 1 ? "s" : ""})` : ""} &bull;{" "}
                              {format(new Date(req.date_time), "dd/MM 'às' HH:mm", { locale: ptBR })}
                              {req.professional?.display_name ? ` com ${req.professional.display_name}` : ""}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 px-2.5 text-xs font-semibold text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
                            disabled={loadingId === req.id}
                            onClick={() => handleStatusChange(req.id, "cancelado")}
                          >
                            <XCircle className="w-3.5 h-3.5 mr-1" />
                            Recusar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            className="h-8 px-2.5 text-xs font-semibold"
                            disabled={loadingId === req.id}
                            onClick={() => handleStatusChange(req.id, "aprovado")}
                          >
                            <CheckCircle className="w-3.5 h-3.5 mr-1" />
                            Aprovar
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Coluna Direita (1/3): WhatsApp Automático + Recebimento PIX */}
        <div className="flex flex-col gap-6">
          {/* Card C: Integração com WhatsApp Automático */}
          <Card className="relative overflow-hidden border border-border/50 shadow-md bg-card rounded-2xl dark:border-white/10">
            <Whatsapp
              aria-hidden="true"
              pack="filled"
              width={96}
              height={96}
              rotate={-12}
              className="pointer-events-none absolute -right-4 -bottom-4 text-foreground/5"
            />

            <CardHeader className="relative z-10 pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
                  <Whatsapp className="w-5 h-5 text-[#25D366]" />
                  WhatsApp Automático
                </CardTitle>
                <Badge
                  variant="secondary"
                  className={cn(
                    "text-[10px] font-bold",
                    isWhatsAppConnected
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  {isWhatsAppConnected ? "Conectado" : "Em breve"}
                </Badge>
              </div>
              <CardDescription className="text-xs">
                {isWhatsAppConnected
                  ? "Os disparos configurados estão ativos para seus clientes e profissionais."
                  : "Deixe seus gatilhos e mensagens prontos. Quando a conexão oficial for ativada, tudo começará a disparar automaticamente."}
              </CardDescription>
            </CardHeader>

            <CardContent className="relative z-10 space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
                  <p className="text-[11px] font-medium text-muted-foreground">Clientes</p>
                  <p className="text-base font-bold text-foreground mt-0.5">
                    {whatsappAuto.clientActiveCount}/{whatsappAuto.clientTotalCount}{" "}
                    <span className="text-xs font-normal text-muted-foreground">ativos</span>
                  </p>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/20 p-3">
                  <p className="text-[11px] font-medium text-muted-foreground">Profissionais</p>
                  <p className="text-base font-bold text-foreground mt-0.5">
                    {whatsappAuto.professionalActiveCount}/{whatsappAuto.professionalTotalCount}{" "}
                    <span className="text-xs font-normal text-muted-foreground">ativos</span>
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-xs pt-1 border-t border-border/50">
                {[
                  {
                    label: "Confirmação automática",
                    active: whatsappAuto.confirmationEnabled,
                  },
                  {
                    label: `Lembrete (${whatsappAuto.reminderHoursBefore}h antes)`,
                    active: whatsappAuto.reminderEnabled,
                  },
                  {
                    label: "Mensagem de aniversário",
                    active: whatsappAuto.birthdayEnabled,
                  },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">{item.label}</span>
                    <span
                      className={cn(
                        "font-semibold",
                        item.active ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                      )}
                    >
                      {item.active ? "Configurado" : "Desativado"}
                    </span>
                  </div>
                ))}
              </div>

              <Button asChild className="w-full rounded-xl h-9 text-xs font-semibold gap-1.5">
                <Link href="/admin/whatsapp-auto">
                  Gerenciar WhatsApp Automático
                  <ChevronRight className="w-4 h-4" />
                </Link>
              </Button>
            </CardContent>
          </Card>

          {/* Card D: Configuração PIX e Regras de Sinal */}
          <Card className="border border-border/50 shadow-md bg-card rounded-2xl dark:border-white/10">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
                  <Shield className="w-4 h-4 text-primary" />
                  Recebimento &amp; Sinal
                </CardTitle>
                <Link
                  href="/admin/custom-page"
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  Alterar
                </Link>
              </div>
              <CardDescription className="text-xs">
                {!settings.requirePrepayment
                  ? "Agendamentos online sem cobrança prévia de sinal."
                  : settings.isMercadoPagoActive
                    ? `PIX Mercado Pago automático ativo (expira em ${settings.pixExpirationMinutes} min se não pago).`
                    : settings.pixKey
                      ? "PIX manual ativo com envio de comprovante."
                      : "Defina sua chave PIX ou conecte o Mercado Pago."}
              </CardDescription>
            </CardHeader>

            <CardContent className="pt-0">
              <Accordion type="single" collapsible className="w-full">
                <AccordionItem value="arras-policy" className="border-none">
                  <AccordionTrigger className="py-2 text-xs font-semibold text-muted-foreground hover:text-foreground hover:no-underline">
                    Política de Sinal e Cancelamentos (Art. 418 CC)
                  </AccordionTrigger>
                  <AccordionContent className="text-xs text-muted-foreground space-y-2 pt-1 pb-1 leading-relaxed">
                    <p>
                      O sinal de 50% garante a reserva na agenda. Em caso de desistência ou ausência (no-show), o valor permanece retido como indenização pelo horário bloqueado.
                    </p>
                    <p>
                      O sistema não realiza estornos automáticos da sua conta; exceções do estabelecimento são tratadas diretamente entre clínica e cliente.
                    </p>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
