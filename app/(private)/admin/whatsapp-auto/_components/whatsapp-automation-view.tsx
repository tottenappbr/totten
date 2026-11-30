"use client";

import { useEffect, useState } from "react";
import { Save, Whatsapp } from "@boxicons/react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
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
  updateWhatsAppAutomationConfigAction,
} from "@/app/actions/messages";
import { WHATSAPP_TEMPLATE_VARIABLES } from "@/lib/whatsapp-utils";
import {
  DEFAULT_WHATSAPP_AUTOMATION_CONFIG,
  type WhatsAppAutomationConfig,
} from "@/lib/server/integrations/whatsapp/types";

export function WhatsAppAutomationView() {
  const [automationConfig, setAutomationConfig] = useState<WhatsAppAutomationConfig>(() =>
    structuredClone(DEFAULT_WHATSAPP_AUTOMATION_CONFIG)
  );
  const [loadingAutomation, setLoadingAutomation] = useState(true);
  const [savingAutomation, setSavingAutomation] = useState(false);

  useEffect(() => {
    let mounted = true;
    getWhatsAppAutomationConfigAction()
      .then((res) => {
        if (mounted && res.success && res.config) {
          setAutomationConfig(res.config);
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

  return (
    <div className="space-y-6 pb-20 md:pb-4">
      {/* Card 1: Conexão com WhatsApp */}
      <Card className="border border-border/60 rounded-2xl md:rounded-3xl shadow-xs">
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <CardTitle className="text-lg font-bold flex items-center gap-2">
                <Whatsapp className="h-5 w-5 text-[#25D366]" />
                Conexão com WhatsApp
                <Badge variant="secondary" className="text-[10px] font-bold">
                  Em breve
                </Badge>
              </CardTitle>
              <CardDescription className="text-sm">
                Integração automática oficial em preparação. Você já pode deixar seus gatilhos e mensagens configurados — nenhum disparo automático será feito enquanto a conexão não estiver ativa.
              </CardDescription>
            </div>
            <Button type="button" variant="outline" disabled className="rounded-full shrink-0">
              <Whatsapp className="h-4 w-4 mr-2" />
              Conectar WhatsApp
            </Button>
          </div>
        </CardHeader>
      </Card>

      {loadingAutomation ? (
        <div className="space-y-4">
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </div>
      ) : (
        <>
          {/* Card 2: Notificações para Clientes */}
          <Card className="border border-border/60 rounded-2xl md:rounded-3xl shadow-xs">
            <CardHeader className="pb-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-lg font-bold">
                    Notificações para Clientes via WhatsApp
                  </CardTitle>
                  <CardDescription>
                    Defina quais eventos enviarão mensagens automáticas ao cliente quando a integração estiver conectada.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  onClick={handleSaveAutomation}
                  disabled={savingAutomation}
                  className="rounded-full h-10 px-5 font-semibold shrink-0"
                >
                  <Save className="h-4 w-4 mr-2" />
                  {savingAutomation ? "Salvando..." : "Salvar Automação"}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              {[
                {
                  key: "confirmation" as const,
                  title: "Confirmação de agendamento",
                  description: "Enviada quando o agendamento do cliente é confirmado.",
                },
                {
                  key: "rescheduled" as const,
                  title: "Agendamento remarcado",
                  description: "Enviada quando data ou horário do atendimento é alterado.",
                },
                {
                  key: "cancelled" as const,
                  title: "Agendamento cancelado",
                  description: "Enviada quando o agendamento é cancelado.",
                },
              ].map((item) => {
                const rule = automationConfig.client[item.key];
                return (
                  <div key={item.key} className="p-4 rounded-2xl border border-border/60 bg-muted/20 space-y-3">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <Checkbox
                        checked={rule.enabled}
                        onCheckedChange={(checked) =>
                          setAutomationConfig((prev) => ({
                            ...prev,
                            client: {
                              ...prev.client,
                              [item.key]: { ...prev.client[item.key], enabled: Boolean(checked) },
                            },
                          }))
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <p className="text-sm font-semibold text-foreground">{item.title}</p>
                        <p className="text-xs text-muted-foreground">{item.description}</p>
                      </div>
                    </label>
                    <Textarea
                      rows={3}
                      value={rule.template}
                      onChange={(e) =>
                        setAutomationConfig((prev) => ({
                          ...prev,
                          client: {
                            ...prev.client,
                            [item.key]: { ...prev.client[item.key], template: e.target.value },
                          },
                        }))
                      }
                      className="resize-none bg-background rounded-xl text-sm"
                    />
                  </div>
                );
              })}

              {/* Lembrete antes do atendimento */}
              <div className="p-4 rounded-2xl border border-border/60 bg-muted/20 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <Checkbox
                      checked={automationConfig.client.reminder.enabled}
                      onCheckedChange={(checked) =>
                        setAutomationConfig((prev) => ({
                          ...prev,
                          client: {
                            ...prev.client,
                            reminder: { ...prev.client.reminder, enabled: Boolean(checked) },
                          },
                        }))
                      }
                      className="mt-0.5"
                    />
                    <div>
                      <p className="text-sm font-semibold text-foreground">Lembrete antes do atendimento</p>
                      <p className="text-xs text-muted-foreground">
                        Enviado automaticamente antes do horário agendado.
                      </p>
                    </div>
                  </label>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-medium text-muted-foreground">Enviar com:</span>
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
                      <SelectTrigger className="w-32 h-9 rounded-xl bg-background">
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
                </div>
                <Textarea
                  rows={3}
                  value={automationConfig.client.reminder.template}
                  onChange={(e) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        reminder: { ...prev.client.reminder, template: e.target.value },
                      },
                    }))
                  }
                  className="resize-none bg-background rounded-xl text-sm"
                />
              </div>

              {[
                {
                  key: "noShow" as const,
                  title: "Ausência / No-show",
                  description: "Enviada se o cliente faltar ao atendimento marcado.",
                },
                {
                  key: "completed" as const,
                  title: "Pós-atendimento concluído",
                  description: "Agradecimento enviado após a conclusão do atendimento.",
                },
              ].map((item) => {
                const rule = automationConfig.client[item.key];
                return (
                  <div key={item.key} className="p-4 rounded-2xl border border-border/60 bg-muted/20 space-y-3">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <Checkbox
                        checked={rule.enabled}
                        onCheckedChange={(checked) =>
                          setAutomationConfig((prev) => ({
                            ...prev,
                            client: {
                              ...prev.client,
                              [item.key]: { ...prev.client[item.key], enabled: Boolean(checked) },
                            },
                          }))
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <p className="text-sm font-semibold text-foreground">{item.title}</p>
                        <p className="text-xs text-muted-foreground">{item.description}</p>
                      </div>
                    </label>
                    <Textarea
                      rows={3}
                      value={rule.template}
                      onChange={(e) =>
                        setAutomationConfig((prev) => ({
                          ...prev,
                          client: {
                            ...prev.client,
                            [item.key]: { ...prev.client[item.key], template: e.target.value },
                          },
                        }))
                      }
                      className="resize-none bg-background rounded-xl text-sm"
                    />
                  </div>
                );
              })}

              {/* Convite de retorno / Reativação */}
              <div className="p-4 rounded-2xl border border-border/60 bg-muted/20 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <Checkbox
                      checked={automationConfig.client.reactivationInvite.enabled}
                      onCheckedChange={(checked) =>
                        setAutomationConfig((prev) => ({
                          ...prev,
                          client: {
                            ...prev.client,
                            reactivationInvite: {
                              ...prev.client.reactivationInvite,
                              enabled: Boolean(checked),
                            },
                          },
                        }))
                      }
                      className="mt-0.5"
                    />
                    <div>
                      <p className="text-sm font-semibold text-foreground">Convite de retorno / Reativação</p>
                      <p className="text-xs text-muted-foreground">
                        Convida o cliente a agendar novamente após um período sem visitas.
                      </p>
                    </div>
                  </label>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-medium text-muted-foreground">Após:</span>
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
                      <SelectTrigger className="w-32 h-9 rounded-xl bg-background">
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
                </div>
                <Textarea
                  rows={3}
                  value={automationConfig.client.reactivationInvite.template}
                  onChange={(e) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        reactivationInvite: {
                          ...prev.client.reactivationInvite,
                          template: e.target.value,
                        },
                      },
                    }))
                  }
                  className="resize-none bg-background rounded-xl text-sm"
                />
              </div>

              {/* Mensagem de Aniversário */}
              <div className="p-4 rounded-2xl border border-border/60 bg-muted/20 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <Checkbox
                    checked={automationConfig.client.birthday.enabled}
                    onCheckedChange={(checked) =>
                      setAutomationConfig((prev) => ({
                        ...prev,
                        client: {
                          ...prev.client,
                          birthday: { ...prev.client.birthday, enabled: Boolean(checked) },
                        },
                      }))
                    }
                    className="mt-0.5"
                  />
                  <div>
                    <p className="text-sm font-semibold text-foreground">Mensagem de aniversário</p>
                    <p className="text-xs text-muted-foreground">
                      Envia felicitações na data de nascimento cadastrada do cliente.
                    </p>
                  </div>
                </label>
                <Textarea
                  rows={3}
                  value={automationConfig.client.birthday.template}
                  onChange={(e) =>
                    setAutomationConfig((prev) => ({
                      ...prev,
                      client: {
                        ...prev.client,
                        birthday: { ...prev.client.birthday, template: e.target.value },
                      },
                    }))
                  }
                  className="resize-none bg-background rounded-xl text-sm"
                />
              </div>
            </CardContent>
          </Card>

          {/* Card 3: Notificações para Profissionais */}
          <Card className="border border-border/60 rounded-2xl md:rounded-3xl shadow-xs">
            <CardHeader className="pb-4">
              <CardTitle className="text-lg font-bold">
                Notificações para Profissionais via WhatsApp
              </CardTitle>
              <CardDescription>
                Avise o profissional responsável quando houver novidades na agenda dele.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {[
                {
                  key: "newBooking" as const,
                  title: "Novo agendamento",
                  description: "Notifica o profissional quando um novo horário for reservado.",
                },
                {
                  key: "rescheduled" as const,
                  title: "Agendamento remarcado",
                  description: "Notifica o profissional quando um atendimento mudar de horário.",
                },
                {
                  key: "cancelled" as const,
                  title: "Agendamento cancelado",
                  description: "Notifica o profissional quando um atendimento for cancelado.",
                },
              ].map((item) => {
                const rule = automationConfig.professional[item.key];
                return (
                  <div key={item.key} className="p-4 rounded-2xl border border-border/60 bg-muted/20 space-y-3">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <Checkbox
                        checked={rule.enabled}
                        onCheckedChange={(checked) =>
                          setAutomationConfig((prev) => ({
                            ...prev,
                            professional: {
                              ...prev.professional,
                              [item.key]: { ...prev.professional[item.key], enabled: Boolean(checked) },
                            },
                          }))
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <p className="text-sm font-semibold text-foreground">{item.title}</p>
                        <p className="text-xs text-muted-foreground">{item.description}</p>
                      </div>
                    </label>
                    <Textarea
                      rows={2}
                      value={rule.template}
                      onChange={(e) =>
                        setAutomationConfig((prev) => ({
                          ...prev,
                          professional: {
                            ...prev.professional,
                            [item.key]: { ...prev.professional[item.key], template: e.target.value },
                          },
                        }))
                      }
                      className="resize-none bg-background rounded-xl text-sm"
                    />
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* Card 4: Variáveis disponíveis */}
          <Card className="border border-border/60 rounded-2xl md:rounded-3xl shadow-xs">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold">
                Variáveis Disponíveis (clique para copiar)
              </CardTitle>
              <CardDescription>
                Insira qualquer variável abaixo nos textos acima para preencher os dados dinamicamente.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {WHATSAPP_TEMPLATE_VARIABLES.map((group) => (
                <div key={group.group} className="space-y-2 p-3 rounded-2xl bg-muted/30 border border-border/50">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    {group.group}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {group.items.map((item) => (
                      <button
                        key={item.token}
                        type="button"
                        onClick={() => copyVariableToken(item.token)}
                        title={item.label}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-xs font-mono text-primary hover:bg-primary/10 transition-colors cursor-pointer"
                      >
                        {item.token}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleSaveAutomation}
              disabled={savingAutomation}
              className="rounded-full h-11 px-6 font-semibold shadow-sm"
            >
              <Save className="h-4 w-4 mr-2" />
              {savingAutomation ? "Salvando..." : "Salvar Configurações de Automação"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
