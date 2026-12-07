"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Briefcase, HelpCircle, InfoCircle, PlugConnect, Save, User, Whatsapp } from "@boxicons/react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  getWhatsAppAutomationConfigAction,
  sendTestWhatsAppMessageAction,
  toggleWhatsAppConnectionAction,
  updateWhatsAppAutomationConfigAction,
  type WhatsAppAutomationStats,
} from "@/app/actions/messages";
import { WHATSAPP_TEMPLATE_VARIABLES } from "@/lib/whatsapp-utils";
import {
  DEFAULT_WHATSAPP_AUTOMATION_CONFIG,
  type WhatsAppAutomationConfig,
} from "@/lib/server/integrations/whatsapp/types";
import { FloatingSaveButton } from "@/app/(private)/admin/settings/_components/floating-save-button";

type AutomationTab = "connection" | "clients" | "professionals" | "variables";

const QUICK_VARIABLES = [
  "{nome_cliente}",
  "{nome_servicos}",
  "{data_agendamento}",
  "{hora_agendamento}",
  "{nome_profissional}",
  "{nome_empresa}",
];

export function WhatsAppAutomationView({
  useMobileBottomNav = false,
}: {
  useMobileBottomNav?: boolean;
}) {
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<AutomationTab>("connection");
  const [showTip, setShowTip] = useState(false);
  const [automationConfig, setAutomationConfig] = useState<WhatsAppAutomationConfig>(() =>
    structuredClone(DEFAULT_WHATSAPP_AUTOMATION_CONFIG)
  );
  const [loadingAutomation, setLoadingAutomation] = useState(true);
  const [savingAutomation, setSavingAutomation] = useState(false);
  const [platformConfigured, setPlatformConfigured] = useState(false);
  const [stats, setStats] = useState<WhatsAppAutomationStats>({
    sentThisMonth: 0,
    confirmedThisMonth: 0,
    failedThisMonth: 0,
  });
  const [togglingConnection, setTogglingConnection] = useState(false);
  const [testPhone, setTestPhone] = useState("");
  const [testMode, setTestMode] = useState<"hello_world" | "reminder_template">("hello_world");
  const [sendingTest, setSendingTest] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    let mounted = true;
    getWhatsAppAutomationConfigAction()
      .then((res) => {
        if (mounted && res.success && res.config) {
          setAutomationConfig(res.config);
          setPlatformConfigured(Boolean(res.platformConfigured));
          if (res.stats) setStats(res.stats);
        }
      })
      .catch((err) => console.error("[WhatsAppAutomationView] Erro ao carregar:", err))
      .finally(() => {
        if (mounted) setLoadingAutomation(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleToggleConnection = async (enable: boolean) => {
    setTogglingConnection(true);
    try {
      const result = await toggleWhatsAppConnectionAction(enable);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      if (result.success && result.config) {
        setAutomationConfig(result.config);
        toast.success(result.message || "Status atualizado!");
      }
    } catch (error) {
      console.error("Erro ao alterar conexão:", error);
      toast.error("Erro de conexão ao atualizar status do WhatsApp.");
    } finally {
      setTogglingConnection(false);
    }
  };

  const handleSendTest = async () => {
    if (!testPhone.trim()) {
      toast.error("Informe um número de WhatsApp com DDD para teste.");
      return;
    }
    setSendingTest(true);
    try {
      const result = await sendTestWhatsAppMessageAction({
        phone: testPhone,
        mode: testMode,
      });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      if (result.success) {
        toast.success(result.message || "Teste enviado com sucesso!");
        setStats((prev) => ({ ...prev, sentThisMonth: prev.sentThisMonth + 1 }));
      }
    } catch (error) {
      console.error("Erro ao enviar teste:", error);
      toast.error("Erro ao enviar mensagem de teste.");
    } finally {
      setSendingTest(false);
    }
  };

  const handleSaveAutomation = async () => {
    setSavingAutomation(true);
    try {
      const result = await updateWhatsAppAutomationConfigAction(automationConfig);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      if (result.success) {
        if (result.config) setAutomationConfig(result.config);
        toast.success(result.message || "Configurações de automação salvas!");
      }
    } catch (error) {
      console.error("Erro ao salvar automação:", error);
      toast.error("Erro de conexão ao salvar configurações de automação.");
    } finally {
      setSavingAutomation(false);
    }
  };

  const copyVariableToken = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      toast.success(`Variável ${token} copiada!`);
    } catch {
      toast.info(`Use a variável: ${token}`);
    }
  };

  const clientTriggers = Object.values(automationConfig.client);
  const activeClientCount = clientTriggers.filter((item) => item.enabled).length;
  const proTriggers = Object.values(automationConfig.professional);
  const activeProCount = proTriggers.filter((item) => item.enabled).length;

  const navTabs = [
    {
      id: "connection" as const,
      label: "Conexão",
      shortLabel: "Conexão",
      icon: PlugConnect,
    },
    {
      id: "clients" as const,
      label: `Clientes (${activeClientCount}/${clientTriggers.length})`,
      shortLabel: "Clientes",
      icon: User,
    },
    {
      id: "professionals" as const,
      label: `Profissionais (${activeProCount}/${proTriggers.length})`,
      shortLabel: "Equipe",
      icon: Briefcase,
    },
    {
      id: "variables" as const,
      label: "Variáveis",
      shortLabel: "Variáveis",
      icon: InfoCircle,
    },
  ];

  const renderVariableHelperChips = () => (
    <div className="bg-muted/40 p-3 rounded-xl text-xs space-y-2 text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-foreground">
          Clique para copiar uma variável rápida:
        </span>
        <button
          type="button"
          onClick={() => setActiveTab("variables")}
          className="text-primary font-semibold hover:underline cursor-pointer"
        >
          Ver todas e instruções →
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {QUICK_VARIABLES.map((token) => (
          <button
            key={token}
            type="button"
            onClick={() => copyVariableToken(token)}
            className="rounded-lg border border-border bg-background px-2 py-1 text-xs font-mono text-primary hover:bg-primary/10 transition-colors cursor-pointer"
          >
            {token}
          </button>
        ))}
      </div>
    </div>
  );

  const renderClientTriggerItem = (params: {
    value: string;
    title: string;
    description: string;
    enabled: boolean;
    template: string;
    categoryBadge?: "UTILITY" | "MARKETING";
    onToggle: (checked: boolean) => void;
    onTemplateChange: (next: string) => void;
    extraControl?: React.ReactNode;
  }) => (
    <AccordionItem key={params.value} value={params.value} className="px-3.5 md:px-5 border-border/60">
      <AccordionTrigger className="hover:no-underline hover:text-primary transition-colors py-3.5 md:py-4">
        <div className="flex flex-wrap items-center gap-2 text-left pr-2">
          <span className="text-sm font-semibold text-foreground">{params.title}</span>
          <Badge
            variant="secondary"
            className={
              params.enabled
                ? "text-[10px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20"
                : "text-[10px] font-medium bg-muted text-muted-foreground"
            }
          >
            {params.enabled ? "Ativo" : "Desativado"}
          </Badge>
          {params.categoryBadge && (
            <Badge
              variant="outline"
              className={
                params.categoryBadge === "UTILITY"
                  ? "text-[10px] font-semibold border-sky-500/30 text-sky-700 dark:text-sky-300 bg-sky-500/5"
                  : "text-[10px] font-semibold border-amber-500/30 text-amber-700 dark:text-amber-300 bg-amber-500/5"
              }
            >
              {params.categoryBadge === "UTILITY" ? "Utilitário" : "Marketing"}
            </Badge>
          )}
        </div>
      </AccordionTrigger>
      <AccordionContent className="pb-5 pt-1 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="flex items-start gap-3 cursor-pointer">
            <Checkbox
              checked={params.enabled}
              onCheckedChange={(checked) => params.onToggle(Boolean(checked))}
              className="mt-0.5"
            />
            <div>
              <p className="text-xs font-semibold text-foreground">
                Habilitar envio automático
              </p>
              <p className="text-xs text-muted-foreground">{params.description}</p>
            </div>
          </label>
          {params.extraControl}
        </div>
        <Textarea
          rows={3}
          value={params.template}
          onChange={(e) => params.onTemplateChange(e.target.value)}
          className="resize-none bg-muted/30 focus-visible:ring-primary rounded-xl text-sm"
        />
        {renderVariableHelperChips()}
      </AccordionContent>
    </AccordionItem>
  );

  if (loadingAutomation) {
    return (
      <Card className="border-none shadow-none bg-transparent rounded-none md:rounded-3xl md:border md:border-border/60 md:bg-card md:shadow-xs overflow-hidden">
        <CardHeader className="px-0 pt-0 pb-4 md:p-6 md:pb-3">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-6 w-56 rounded-lg" />
              <Skeleton className="h-4 w-80 max-w-full rounded-lg" />
            </div>
            <Skeleton className="hidden md:block h-11 w-40 rounded-full" />
          </div>
        </CardHeader>
        <CardContent className="px-0 pb-0 md:p-6 md:pt-2 space-y-4">
          <Skeleton className="h-11 w-full max-w-xl rounded-2xl" />
          <Skeleton className="h-40 w-full rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card className="border-none shadow-none bg-transparent rounded-none md:rounded-3xl md:border md:border-border/60 md:bg-card md:shadow-xs overflow-hidden">
        <CardHeader className="px-0 pt-0 pb-4 md:p-6 md:pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <CardTitle className="text-xl font-bold tracking-tight text-foreground flex flex-wrap items-center gap-2">
                <Whatsapp className="h-6 w-6 text-[#25D366]" />
                WhatsApp Automático
                {!platformConfigured ? (
                  <Badge variant="outline" className="text-[10px] font-bold border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                    Aguardando configuração Meta
                  </Badge>
                ) : automationConfig.connection.status === "CONNECTED" ? (
                  <Badge variant="outline" className="text-[10px] font-bold border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                    Conectado
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="text-[10px] font-bold">
                    Pausado
                  </Badge>
                )}
              </CardTitle>
              <CardDescription className="text-sm text-muted-foreground mt-1">
                Envio automático de lembretes e confirmações com botões interativos pelo canal oficial da Meta.
              </CardDescription>
            </div>

            <Button
              type="button"
              onClick={handleSaveAutomation}
              disabled={savingAutomation}
              className="hidden md:flex h-11 px-6 font-semibold rounded-full shadow-sm shrink-0"
            >
              <Save className="h-4 w-4 mr-2" />
              {savingAutomation ? "Salvando..." : "Salvar Alterações"}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="px-0 pb-0 md:p-6 md:pt-2">
          <Tabs
            value={activeTab}
            onValueChange={(value) => setActiveTab(value as AutomationTab)}
            className="space-y-4 md:space-y-5"
          >
            {/* Desktop: TabsList arredondada padrão do sistema */}
            <TabsList className="hidden md:grid w-full max-w-2xl grid-cols-4 h-auto gap-1 bg-muted/60 p-1.5 rounded-full border border-border/40 shadow-xs">
              {navTabs.map((tab) => (
                <TabsTrigger
                  key={tab.id}
                  value={tab.id}
                  className="rounded-full py-2 px-3 text-sm font-medium transition-all data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm"
                >
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>

            {/* Mobile: pílulas horizontais deslizáveis quando embutido nas Configurações */}
            {!useMobileBottomNav && (
              <div className="flex md:hidden items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1 [&::-webkit-scrollbar]:hidden">
                {navTabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={cn(
                        "px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all shrink-0 border",
                        isActive
                          ? "bg-primary text-primary-foreground border-primary shadow-xs"
                          : "bg-muted/50 text-muted-foreground border-border/60 hover:text-foreground"
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Mobile (rota dedicada): título contextual da seção ativa */}
            {useMobileBottomNav && (
              <div className="flex md:hidden items-center justify-between gap-2 pb-1 border-b border-border/40">
                <span className="text-xs font-bold uppercase tracking-wider text-primary">
                  {navTabs.find((t) => t.id === activeTab)?.label}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Use o menu inferior para navegar
                </span>
              </div>
            )}

            {/* TAB 1: CONEXÃO */}
            <TabsContent value="connection" className="mt-0 space-y-4">
              {(() => {
                const isOrgConnected = automationConfig.connection.status === "CONNECTED";
                return (
                  <div className="rounded-2xl border border-border/60 bg-muted/20 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-foreground">
                          Canal oficial Totten (Meta Cloud API)
                        </h3>
                        {!platformConfigured ? (
                          <Badge variant="outline" className="text-[10px] font-bold border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                            Variáveis de ambiente pendentes
                          </Badge>
                        ) : isOrgConnected ? (
                          <Badge variant="outline" className="text-[10px] font-bold border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                            Ativo para disparos
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-[10px] font-bold">
                            Pausado
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-2xl">
                        {platformConfigured
                          ? "Os lembretes são enviados pelo número oficial do Totten com botões de confirmação em um toque. Se o cliente quiser conversar ou remarcar, o sistema direciona automaticamente para o WhatsApp da sua recepção."
                          : "Defina WHATSAPP_ACCESS_TOKEN e WHATSAPP_PHONE_NUMBER_ID nas variáveis do projeto para liberar os disparos reais. Enquanto isso, seus gatilhos e mensagens nas abas Clientes e Profissionais podem ser editados normalmente."}
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant={isOrgConnected ? "outline" : "default"}
                      disabled={!platformConfigured || togglingConnection}
                      onClick={() => handleToggleConnection(!isOrgConnected)}
                      className="w-full sm:w-auto rounded-full h-11 px-6 shrink-0 font-semibold"
                    >
                      {togglingConnection
                        ? "Atualizando..."
                        : isOrgConnected
                          ? "Pausar disparos"
                          : "Ativar disparos"}
                    </Button>
                  </div>
                );
              })()}

              {/* Métricas do mês */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Mensagens enviadas no mês</p>
                  <p className="text-2xl font-bold text-foreground tabular-nums">{stats.sentThisMonth}</p>
                  <p className="text-[11px] text-muted-foreground">Notificações e respostas automáticas</p>
                </div>

                <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Confirmadas via WhatsApp</p>
                  <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {stats.confirmedThisMonth}
                  </p>
                  <p className="text-[11px] text-muted-foreground">Clientes que tocaram em confirmar</p>
                </div>

                <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Falhas de entrega no mês</p>
                  <p className="text-2xl font-bold text-foreground tabular-nums">{stats.failedThisMonth}</p>
                  <p className="text-[11px] text-muted-foreground">Números inválidos ou recusados</p>
                </div>
              </div>

              {/* Teste rápido de envio */}
              <div className="rounded-2xl border border-border/60 bg-card p-4 sm:p-5 space-y-3">
                <div className="space-y-1">
                  <h4 className="text-sm font-semibold text-foreground">Testar envio pela Meta Cloud API</h4>
                  <p className="text-xs text-muted-foreground">
                    Envie um disparo imediato para validar suas credenciais antes mesmo da aprovação dos modelos personalizados.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <Input
                    type="tel"
                    placeholder="WhatsApp com DDD (ex: 11999998888)"
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    className="sm:col-span-5 h-10 rounded-xl"
                  />
                  <Select
                    value={testMode}
                    onValueChange={(v) => setTestMode(v as "hello_world" | "reminder_template")}
                  >
                    <SelectTrigger className="sm:col-span-4 h-10 rounded-xl bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="hello_world">Modelo padrão Meta (hello_world)</SelectItem>
                      <SelectItem value="reminder_template">Modelo lembrete (totten_lembrete_agendamento)</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    onClick={handleSendTest}
                    disabled={!platformConfigured || sendingTest}
                    className="sm:col-span-3 h-10 rounded-xl font-semibold"
                  >
                    {sendingTest ? "Enviando..." : "Enviar teste"}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab("clients")}
                  className="text-left rounded-2xl border border-border/60 bg-card p-4 hover:border-primary/40 transition-colors cursor-pointer space-y-1"
                >
                  <p className="text-xs font-medium text-muted-foreground">Mensagens para Clientes</p>
                  <p className="text-lg font-bold text-foreground">
                    {activeClientCount} de {clientTriggers.length} ativas
                  </p>
                  <p className="text-xs text-primary font-semibold">Configurar mensagens →</p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("professionals")}
                  className="text-left rounded-2xl border border-border/60 bg-card p-4 hover:border-primary/40 transition-colors cursor-pointer space-y-1"
                >
                  <p className="text-xs font-medium text-muted-foreground">Avisos para Profissionais</p>
                  <p className="text-lg font-bold text-foreground">
                    {activeProCount} de {proTriggers.length} ativos
                  </p>
                  <p className="text-xs text-primary font-semibold">Configurar avisos →</p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("variables")}
                  className="text-left rounded-2xl border border-border/60 bg-card p-4 hover:border-primary/40 transition-colors cursor-pointer space-y-1"
                >
                  <p className="text-xs font-medium text-muted-foreground">Personalização</p>
                  <p className="text-lg font-bold text-foreground">
                    Uso de {"{chaves}"}
                  </p>
                  <p className="text-xs text-primary font-semibold">Ver guia de variáveis →</p>
                </button>
              </div>
            </TabsContent>

            {/* TAB 2: CLIENTES */}
            <TabsContent value="clients" className="mt-0 space-y-4">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs sm:text-sm text-muted-foreground">
                    Clique em uma mensagem abaixo para ativar ou editar o texto enviado ao cliente.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowTip((prev) => !prev)}
                    className="text-muted-foreground hover:text-primary transition-colors p-1.5 rounded-full bg-muted/50 hover:bg-muted shrink-0 cursor-pointer"
                    title="Como usar variáveis"
                    aria-label="Como usar variáveis"
                  >
                    <HelpCircle className="h-4 w-4" />
                  </button>
                </div>

                {showTip && (
                  <div className="bg-primary/10 text-primary p-4 rounded-2xl border border-primary/20 text-xs space-y-1.5 animate-in fade-in duration-200">
                    <p className="font-bold flex items-center gap-1.5">
                      <InfoCircle className="h-4 w-4" />
                      Como usar variáveis com {"{chaves}"}:
                    </p>
                    <p className="text-foreground/85 leading-relaxed">
                      Palavras entre chaves como <code className="font-mono font-semibold">{"{nome_cliente}"}</code> ou{" "}
                      <code className="font-mono font-semibold">{"{hora_agendamento}"}</code> são trocadas automaticamente pelos dados reais do cliente na hora do envio.
                    </p>
                  </div>
                )}
              </div>

              <Accordion type="single" collapsible className="w-full bg-card border border-border/60 rounded-2xl shadow-xs">
                {renderClientTriggerItem({
                  value: "client-confirmation",
                  title: "1. Confirmação de Agendamento",
                  description: "Enviada automaticamente quando o horário é confirmado.",
                  categoryBadge: "UTILITY",
                  enabled: automationConfig.client.confirmation.enabled,
                  template: automationConfig.client.confirmation.template,
                  onToggle: (checked) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        confirmation: { ...prev.client.confirmation, enabled: checked },
                      },
                    })),
                  onTemplateChange: (next) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        confirmation: { ...prev.client.confirmation, template: next },
                      },
                    })),
                })}

                {renderClientTriggerItem({
                  value: "client-reminder",
                  title: "2. Lembrete Antes do Atendimento",
                  description: "Enviado automaticamente algumas horas antes do horário marcado.",
                  categoryBadge: "UTILITY",
                  enabled: automationConfig.client.reminder.enabled,
                  template: automationConfig.client.reminder.template,
                  onToggle: (checked) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        reminder: { ...prev.client.reminder, enabled: checked },
                      },
                    })),
                  onTemplateChange: (next) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        reminder: { ...prev.client.reminder, template: next },
                      },
                    })),
                  extraControl: (
                    <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                      <span className="text-xs font-medium text-muted-foreground shrink-0">Enviar com:</span>
                      <Select
                        value={String(automationConfig.client.reminder.hoursBefore)}
                        onValueChange={(value) =>
                          setAutomationConfig((prev) => ({
                            ...prev,
                            client: {
                              ...prev.client,
                              reminder: { ...prev.client.reminder, hoursBefore: Number(value) },
                            },
                          }))
                        }
                      >
                        <SelectTrigger className="flex-1 sm:w-32 h-9 rounded-xl bg-background">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {[1, 2, 4, 12, 24].map((h) => (
                            <SelectItem key={h} value={String(h)}>
                              {h} hora{h > 1 ? "s" : ""} antes
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ),
                })}

                {renderClientTriggerItem({
                  value: "client-rescheduled",
                  title: "3. Agendamento Remarcado",
                  description: "Enviada quando a data ou o horário do atendimento mudar.",
                  categoryBadge: "UTILITY",
                  enabled: automationConfig.client.rescheduled.enabled,
                  template: automationConfig.client.rescheduled.template,
                  onToggle: (checked) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        rescheduled: { ...prev.client.rescheduled, enabled: checked },
                      },
                    })),
                  onTemplateChange: (next) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        rescheduled: { ...prev.client.rescheduled, template: next },
                      },
                    })),
                })}

                {renderClientTriggerItem({
                  value: "client-cancelled",
                  title: "4. Agendamento Cancelado",
                  description: "Enviada quando o agendamento for cancelado.",
                  categoryBadge: "UTILITY",
                  enabled: automationConfig.client.cancelled.enabled,
                  template: automationConfig.client.cancelled.template,
                  onToggle: (checked) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        cancelled: { ...prev.client.cancelled, enabled: checked },
                      },
                    })),
                  onTemplateChange: (next) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        cancelled: { ...prev.client.cancelled, template: next },
                      },
                    })),
                })}

                {renderClientTriggerItem({
                  value: "client-completed",
                  title: "5. Pós-atendimento Concluído",
                  description: "Agradecimento enviado após a conclusão do atendimento.",
                  categoryBadge: "UTILITY",
                  enabled: automationConfig.client.completed.enabled,
                  template: automationConfig.client.completed.template,
                  onToggle: (checked) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        completed: { ...prev.client.completed, enabled: checked },
                      },
                    })),
                  onTemplateChange: (next) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        completed: { ...prev.client.completed, template: next },
                      },
                    })),
                })}

                {renderClientTriggerItem({
                  value: "client-no-show",
                  title: "6. Ausência no Atendimento",
                  description: "Enviada caso o cliente falte ao horário agendado.",
                  categoryBadge: "UTILITY",
                  enabled: automationConfig.client.noShow.enabled,
                  template: automationConfig.client.noShow.template,
                  onToggle: (checked) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        noShow: { ...prev.client.noShow, enabled: checked },
                      },
                    })),
                  onTemplateChange: (next) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        noShow: { ...prev.client.noShow, template: next },
                      },
                    })),
                })}

                {renderClientTriggerItem({
                  value: "client-reactivation",
                  title: "7. Convite de Retorno",
                  description: "Convida o cliente para voltar após um tempo sem agendar.",
                  categoryBadge: "MARKETING",
                  enabled: automationConfig.client.reactivationInvite.enabled,
                  template: automationConfig.client.reactivationInvite.template,
                  onToggle: (checked) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        reactivationInvite: { ...prev.client.reactivationInvite, enabled: checked },
                      },
                    })),
                  onTemplateChange: (next) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        reactivationInvite: { ...prev.client.reactivationInvite, template: next },
                      },
                    })),
                  extraControl: (
                    <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                      <span className="text-xs font-medium text-muted-foreground shrink-0">Após:</span>
                      <Select
                        value={String(automationConfig.client.reactivationInvite.daysAfterLastAppointment)}
                        onValueChange={(value) =>
                          setAutomationConfig((prev) => ({
                            ...prev,
                            client: {
                              ...prev.client,
                              reactivationInvite: {
                                ...prev.client.reactivationInvite,
                                daysAfterLastAppointment: Number(value),
                              },
                            },
                          }))
                        }
                      >
                        <SelectTrigger className="flex-1 sm:w-32 h-9 rounded-xl bg-background">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {[7, 15, 30, 45, 60].map((d) => (
                            <SelectItem key={d} value={String(d)}>
                              {d} dias
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ),
                })}

                {renderClientTriggerItem({
                  value: "client-birthday",
                  title: "8. Mensagem de Aniversário",
                  description: "Envia felicitações na data de nascimento cadastrada do cliente.",
                  categoryBadge: "MARKETING",
                  enabled: automationConfig.client.birthday.enabled,
                  template: automationConfig.client.birthday.template,
                  onToggle: (checked) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        birthday: { ...prev.client.birthday, enabled: checked },
                      },
                    })),
                  onTemplateChange: (next) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        birthday: { ...prev.client.birthday, template: next },
                      },
                    })),
                })}
              </Accordion>
            </TabsContent>

            {/* TAB 3: PROFISSIONAIS */}
            <TabsContent value="professionals" className="mt-0 space-y-4">
              <p className="text-xs sm:text-sm text-muted-foreground">
                Configure os avisos automáticos enviados para o WhatsApp do profissional responsável pelo atendimento.
              </p>

              <Accordion type="single" collapsible className="w-full bg-card border border-border/60 rounded-2xl shadow-xs">
                {[
                  {
                    key: "newBooking" as const,
                    value: "pro-new",
                    title: "1. Novo Agendamento Recebido",
                    description: "Avisa o profissional quando um novo horário for marcado na agenda dele.",
                  },
                  {
                    key: "rescheduled" as const,
                    value: "pro-rescheduled",
                    title: "2. Agendamento Remarcado",
                    description: "Avisa o profissional quando o horário de um atendimento for alterado.",
                  },
                  {
                    key: "cancelled" as const,
                    value: "pro-cancelled",
                    title: "3. Agendamento Cancelado",
                    description: "Avisa o profissional quando um horário for cancelado.",
                  },
                ].map((item) => {
                  const rule = automationConfig.professional[item.key];
                  return renderClientTriggerItem({
                    value: item.value,
                    title: item.title,
                    description: item.description,
                    enabled: rule.enabled,
                    template: rule.template,
                    onToggle: (checked) =>
                      setAutomationConfig((prev) => ({
                        ...prev,
                        professional: {
                          ...prev.professional,
                          [item.key]: { ...prev.professional[item.key], enabled: checked },
                        },
                      })),
                    onTemplateChange: (next) =>
                      setAutomationConfig((prev) => ({
                        ...prev,
                        professional: {
                          ...prev.professional,
                          [item.key]: { ...prev.professional[item.key], template: next },
                        },
                      })),
                  });
                })}
              </Accordion>
            </TabsContent>

            {/* TAB 4: VARIÁVEIS */}
            <TabsContent value="variables" className="mt-0 space-y-5">
              {/* Guia didático de como usar */}
              <div className="rounded-2xl border border-primary/20 bg-primary/5 p-5 space-y-3">
                <div className="flex items-start gap-2.5">
                  <InfoCircle className="h-5 w-5 text-primary shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-foreground">
                      Como funcionam as variáveis com {"{chaves}"}?
                    </h3>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                      As palavras colocadas entre chaves (ex.: <code className="font-mono font-semibold text-primary">{"{nome_cliente}"}</code>) são preenchidas automaticamente pelo sistema com os dados reais de cada agendamento.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 text-xs">
                  <div className="rounded-xl border border-border/60 bg-background p-3.5 space-y-1">
                    <p className="font-semibold text-muted-foreground uppercase tracking-wider text-[10px]">
                      O que você escreve no modelo
                    </p>
                    <p className="text-foreground font-mono leading-relaxed">
                      Olá {"{nome_cliente}"}! Seu horário de {"{nome_servicos}"} está confirmado para {"{data_agendamento}"} às {"{hora_agendamento}"}.
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3.5 space-y-1">
                    <p className="font-semibold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider text-[10px]">
                      O que o cliente recebe no WhatsApp
                    </p>
                    <p className="text-foreground leading-relaxed">
                      Olá <strong>Maria</strong>! Seu horário de <strong>Limpeza de Pele</strong> está confirmado para <strong>15/12</strong> às <strong>14:30</strong>.
                    </p>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground">
                  <strong>Dica:</strong> Clique em qualquer etiqueta abaixo para copiar e cole dentro da mensagem desejada nas abas <strong>Clientes</strong> ou <strong>Profissionais</strong>.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {WHATSAPP_TEMPLATE_VARIABLES.map((group) => (
                  <div key={group.group} className="space-y-3 p-4 rounded-2xl bg-card border border-border/60">
                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      {group.group}
                    </p>
                    <div className="space-y-2">
                      {group.items.map((item) => (
                        <button
                          key={item.token}
                          type="button"
                          onClick={() => copyVariableToken(item.token)}
                          className="w-full flex flex-col items-start sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3 rounded-xl border border-border/60 bg-muted/20 hover:bg-primary/5 hover:border-primary/40 px-3 py-2 text-left transition-colors cursor-pointer"
                        >
                          <span className="text-xs text-foreground font-medium">{item.label}</span>
                          <code className="text-xs font-mono font-semibold text-primary break-all sm:shrink-0">
                            {item.token}
                          </code>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <FloatingSaveButton
        onClick={handleSaveAutomation}
        disabled={savingAutomation || loadingAutomation}
        loading={savingAutomation}
        ariaLabel="Salvar automação do WhatsApp"
      />

      {mounted &&
        useMobileBottomNav &&
        createPortal(
          <MobileBottomNav
            items={navTabs.map((t) => ({
              id: t.id,
              label: t.shortLabel,
              icon: t.icon,
            }))}
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as AutomationTab)}
          />,
          document.body
        )}
    </>
  );
}
