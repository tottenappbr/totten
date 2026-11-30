"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useFieldArray, useForm } from "react-hook-form";
import * as z from "zod";
import { format, parse } from "date-fns";
import { ptBR } from "date-fns/locale";
import { DEFAULT_TERMS_OF_USE, DEFAULT_CLINIC_TERMS } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { LoaderLines, Plus, Trash, CalendarAlt, Clock, Star, Edit, InfoCircle, Lock } from "@boxicons/react";
import { updateSelfServiceSettingsAction, createScheduleRuleAction, updateScheduleRuleAction, deleteScheduleRuleAction } from "@/app/actions/settings";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import {
  MAX_CUSTOM_BOOKING_FIELDS,
  normalizeCustomBookingFields,
  type CustomBookingField,
  type CustomBookingFieldType,
} from "@/lib/booking-fields";

const DAYS_OF_WEEK = [
  { id: 0, label: "Domingo", short: "Dom" },
  { id: 1, label: "Segunda-feira", short: "Seg" },
  { id: 2, label: "Terça-feira", short: "Ter" },
  { id: 3, label: "Quarta-feira", short: "Qua" },
  { id: 4, label: "Quinta-feira", short: "Qui" },
  { id: 5, label: "Sexta-feira", short: "Sex" },
  { id: 6, label: "Sábado", short: "Sáb" },
];

const timeSchema = z.object({
  isOpen: z.boolean(),
  openTime: z.string().optional(),
  closeTime: z.string().optional(),
  breakStart: z.string().optional(),
  breakEnd: z.string().optional(),
  breakReason: z.string().optional(),
  breakVisibleToClient: z.boolean().default(false),
});

const settingsSchema = z.object({
  futureBookingLimitDays: z.coerce.number().min(1, "Mínimo 1 dia"),
  openingTime: z.string().optional(),
  closingTime: z.string().optional(),
  scheduleGenerationType: z.string().optional(),
  allowOverLimitAppointments: z.boolean().default(false),
  termsOfUse: z.string().optional(),
  clinicTermsOfUse: z.string().optional(),
  packageValidityMode: z.string().optional(),

  minAdvanceBookingMinutes: z.coerce.number().min(0).default(30),
  maxConcurrentClientAppointments: z.coerce.number().min(0).default(3),
  clientCancelRescheduleHours: z.coerce.number().default(2),
  allowClientReschedule: z.boolean().default(true),
  autoCompleteAfterEnd: z.boolean().default(false),
  allowNoPreferenceProfessional: z.boolean().default(true),
  allowMultipleServices: z.boolean().default(false),
  showBirthDateOnBooking: z.boolean().default(false),
  requireBirthDateOnBooking: z.boolean().default(false),
  showWhatsappAfterBooking: z.boolean().default(true),
  postBookingMessage: z.string().optional(),
  cancellationPolicy: z.string().optional(),
});

const scheduleRuleSchema = z.object({
  name: z.string().min(1, "Nome obrigatório"),
  isDefault: z.boolean().default(false),
  schedule: z.array(timeSchema.extend({ dayOfWeek: z.number() })),
  exceptions: z.array(timeSchema.extend({ date: z.string() })),
});

export type ScheduleRuleValues = z.infer<typeof scheduleRuleSchema>;
export type SettingsFormValues = z.infer<typeof settingsSchema>;

const TIME_OPTIONS = (() => {
  const options: string[] = [];
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += 15) {
      options.push(
        `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
      );
    }
  }
  return options;
})();

function TimeSelect({
  value,
  onChange,
  disabled,
}: {
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <Select
      value={value || undefined}
      onValueChange={onChange}
      disabled={disabled}
    >
      <SelectTrigger className="h-9 w-28 border-border bg-transparent shadow-sm focus:ring-1 focus:ring-ring">
        <SelectValue placeholder="--:--" />
      </SelectTrigger>
      <SelectContent className="max-h-64 rounded-2xl">
        {TIME_OPTIONS.map((t) => (
          <SelectItem key={t} value={t}>
            {t}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function DatePicker({
  value,
  onChange,
}: {
  value?: string;
  onChange: (value: string) => void;
}) {
  const selectedDate = value
    ? parse(value, "yyyy-MM-dd", new Date())
    : undefined;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn("h-9 w-45 justify-start gap-2 font-normal",
            !value && "text-muted-foreground",
          )}
        >
          <CalendarAlt className="h-4 w-4" />
          {selectedDate
            ? format(selectedDate, "dd 'de' MMMM", { locale: ptBR })
            : "Selecionar data"}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selectedDate}
          onSelect={(date) => date && onChange(format(date, "yyyy-MM-dd"))}
          locale={ptBR}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}

function TimeRangeFields({
  control,
  basePath,
}: {
  control: any;
  basePath: string;
}) {
  return (
    <div className="flex flex-col gap-4 w-full">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
        <div className="flex items-center gap-2">
          <span className="w-16 text-sm font-medium text-muted-foreground">Expediente</span>
          <FormField
            control={control}
            name={`${basePath}.openTime`}
            render={({ field }) => (
              <TimeSelect value={field.value} onChange={field.onChange} />
            )}
          />
          <span className="text-muted-foreground">–</span>
          <FormField
            control={control}
            name={`${basePath}.closeTime`}
            render={({ field }) => (
              <TimeSelect value={field.value} onChange={field.onChange} />
            )}
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="w-12 text-sm font-medium text-muted-foreground">Pausa</span>
          <FormField
            control={control}
            name={`${basePath}.breakStart`}
            render={({ field }) => (
              <TimeSelect value={field.value} onChange={field.onChange} />
            )}
          />
          <span className="text-muted-foreground">–</span>
          <FormField
            control={control}
            name={`${basePath}.breakEnd`}
            render={({ field }) => (
              <TimeSelect value={field.value} onChange={field.onChange} />
            )}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 pl-0 sm:pl-[4.5rem]">
        <FormField
          control={control}
          name={`${basePath}.breakReason`}
          render={({ field }) => (
            <FormItem className="flex-1 min-w-[150px] max-w-xs">
              <FormControl>
                <Input
                  placeholder="Motivo da pausa (ex: Almoço)"
                  className="h-9 text-sm"
                  {...field}
                />
              </FormControl>
            </FormItem>
          )}
        />
        <FormField
          control={control}
          name={`${basePath}.breakVisibleToClient`}
          render={({ field }) => (
            <FormItem className="flex flex-row items-center space-x-2 space-y-0">
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
              <FormLabel className="text-sm font-normal text-muted-foreground cursor-pointer m-0">
                Cliente vê o motivo?
              </FormLabel>
            </FormItem>
          )}
        />
      </div>
    </div>
  );
}

function MobileWeeklySchedule({ form }: { form: any }) {
  const [selectedDays, setSelectedDays] = useState<number[]>(() => {
    const schedule = form.getValues("schedule") || [];
    return schedule
      .filter((s: any) => s.isOpen)
      .map((s: any) => s.dayOfWeek);
  });

  const referenceDayIndex = selectedDays.length > 0 ? selectedDays[0] : 1;
  const referenceValues = form.watch(`schedule.${referenceDayIndex}`);

  const [hasBreak, setHasBreak] = useState(!!referenceValues?.breakStart);

  const handleBatchChange = (field: string, value: any) => {
    selectedDays.forEach((dayId) => {
      form.setValue(`schedule.${dayId}.${field}`, value, { shouldDirty: true });
    });
  };

  const toggleDay = (dayId: number) => {
    const isCurrentlySelected = selectedDays.includes(dayId);

    if (!isCurrentlySelected) {
      form.setValue(`schedule.${dayId}.isOpen`, true);
      if (referenceValues) {
        form.setValue(`schedule.${dayId}.openTime`, referenceValues.openTime);
        form.setValue(`schedule.${dayId}.closeTime`, referenceValues.closeTime);
        form.setValue(`schedule.${dayId}.breakStart`, referenceValues.breakStart);
        form.setValue(`schedule.${dayId}.breakEnd`, referenceValues.breakEnd);
        form.setValue(`schedule.${dayId}.breakReason`, referenceValues.breakReason);
        form.setValue(`schedule.${dayId}.breakVisibleToClient`, referenceValues.breakVisibleToClient);
      }
    } else {
      form.setValue(`schedule.${dayId}.isOpen`, false);
    }

    setSelectedDays((prev) => {
      return prev.includes(dayId)
        ? prev.filter((id) => id !== dayId)
        : [...prev, dayId].sort();
    });
  };

  const applyPreset = (preset: "seg-sex" | "seg-sab" | "todos" | "limpar") => {
    let newDays: number[] = [];
    if (preset === "seg-sex") newDays = [1, 2, 3, 4, 5];
    if (preset === "seg-sab") newDays = [1, 2, 3, 4, 5, 6];
    if (preset === "todos") newDays = [0, 1, 2, 3, 4, 5, 6];
    if (preset === "limpar") newDays = [];

    [0, 1, 2, 3, 4, 5, 6].forEach((dayId) => {
      form.setValue(`schedule.${dayId}.isOpen`, false);
    });

    newDays.forEach((dayId) => {
      form.setValue(`schedule.${dayId}.isOpen`, true);
      if (referenceValues) {
        form.setValue(`schedule.${dayId}.openTime`, referenceValues.openTime);
        form.setValue(`schedule.${dayId}.closeTime`, referenceValues.closeTime);
        form.setValue(`schedule.${dayId}.breakStart`, referenceValues.breakStart);
        form.setValue(`schedule.${dayId}.breakEnd`, referenceValues.breakEnd);
        form.setValue(`schedule.${dayId}.breakReason`, referenceValues.breakReason);
        form.setValue(`schedule.${dayId}.breakVisibleToClient`, referenceValues.breakVisibleToClient);
      }
    });

    setSelectedDays(newDays);
  };

  return (
    <div className="flex flex-col gap-6 w-full">
      <div className="space-y-3">
        <h3 className="text-sm font-medium text-foreground">Dias de Funcionamento</h3>

        <div className="flex flex-wrap gap-2">
          {DAYS_OF_WEEK.map((day) => {
            const isSelected = selectedDays.includes(day.id);
            return (
              <button
                key={day.id}
                type="button"
                onClick={() => toggleDay(day.id)}
                className={cn(
                  "flex h-12 flex-1 items-center justify-center rounded-2xl border text-sm font-medium transition-all min-w-[3.5rem] px-2",
                  isSelected
                    ? "bg-primary text-primary-foreground border-primary shadow-sm"
                    : "bg-background text-muted-foreground border-border hover:bg-muted"
                )}
              >
                <span>{day.short}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" className="text-xs" onClick={() => applyPreset("seg-sex")}>
            Seg a Sex
          </Button>
          <Button type="button" variant="outline" size="sm" className="text-xs" onClick={() => applyPreset("seg-sab")}>
            Seg a Sáb
          </Button>
          <Button type="button" variant="outline" size="sm" className="text-xs" onClick={() => applyPreset("todos")}>
            Todos
          </Button>
          <Button type="button" variant="ghost" size="sm" className="text-xs text-muted-foreground" onClick={() => applyPreset("limpar")}>
            Limpar
          </Button>
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-5 space-y-6">
        <div className="space-y-4">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            Expediente
          </h3>
          <div className="flex gap-4">
            <div className="space-y-2 flex-1">
              <span className="text-xs text-muted-foreground">Abertura</span>
              <TimeSelect
                value={referenceValues?.openTime}
                onChange={(v) => handleBatchChange("openTime", v)}
                disabled={selectedDays.length === 0}
              />
            </div>
            <div className="space-y-2 flex-1">
              <span className="text-xs text-muted-foreground">Fechamento</span>
              <TimeSelect
                value={referenceValues?.closeTime}
                onChange={(v) => handleBatchChange("closeTime", v)}
                disabled={selectedDays.length === 0}
              />
            </div>
          </div>
        </div>

        <div className="space-y-4 pt-2 border-t">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Intervalo</h3>
            <Switch
              checked={hasBreak}
              onCheckedChange={(checked) => {
                setHasBreak(checked);
                if (!checked) {
                  handleBatchChange("breakStart", "");
                  handleBatchChange("breakEnd", "");
                } else {
                  handleBatchChange("breakStart", "12:00");
                  handleBatchChange("breakEnd", "13:00");
                }
              }}
              disabled={selectedDays.length === 0}
            />
          </div>

          {hasBreak && (
            <div className="space-y-4 animate-in fade-in slide-in-from-top-2">
              <div className="flex gap-4">
                <div className="space-y-2 flex-1">
                  <span className="text-xs text-muted-foreground">Início</span>
                  <TimeSelect
                    value={referenceValues?.breakStart}
                    onChange={(v) => handleBatchChange("breakStart", v)}
                  />
                </div>
                <div className="space-y-2 flex-1">
                  <span className="text-xs text-muted-foreground">Fim</span>
                  <TimeSelect
                    value={referenceValues?.breakEnd}
                    onChange={(v) => handleBatchChange("breakEnd", v)}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <div className="flex-1 min-w-[150px] max-w-xs space-y-2">
                  <span className="text-xs text-muted-foreground">Motivo (ex: Almoço)</span>
                  <Input
                    placeholder="Motivo da pausa"
                    className="h-9 text-sm"
                    value={referenceValues?.breakReason || ""}
                    onChange={(e) => handleBatchChange("breakReason", e.target.value)}
                  />
                </div>
                <div className="flex items-center space-x-2 pt-6">
                  <Switch
                    checked={referenceValues?.breakVisibleToClient || false}
                    onCheckedChange={(v) => handleBatchChange("breakVisibleToClient", v)}
                  />
                  <span className="text-sm text-muted-foreground">Cliente vê o motivo?</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ScheduleRuleEditor Component (Modal de Edição de Grade)
// ---------------------------------------------------------------------------
function ScheduleRuleEditor({
  rule,
  open,
  onOpenChange,
}: {
  rule: any;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [isPending, setIsPending] = useState(false);

  const defaultSchedule = DAYS_OF_WEEK.map((day) => ({
    dayOfWeek: day.id,
    isOpen: day.id >= 1 && day.id <= 5,
    openTime: day.id >= 1 && day.id <= 5 ? "09:00" : "",
    closeTime: day.id >= 1 && day.id <= 5 ? "18:00" : "",
    breakStart: day.id >= 1 && day.id <= 5 ? "12:00" : "",
    breakEnd: day.id >= 1 && day.id <= 5 ? "13:00" : "",
    breakReason: "",
    breakVisibleToClient: false,
  }));

  const form = useForm<ScheduleRuleValues>({
    resolver: zodResolver(scheduleRuleSchema),
    defaultValues: {
      name: rule?.name || "Nova Grade",
      isDefault: rule?.isDefault || false,
      schedule: rule?.schedule && rule.schedule.length > 0 ? rule.schedule : defaultSchedule,
      exceptions: rule?.exceptions || [],
    },
    mode: "onChange",
  });

  const {
    fields: exceptionFields,
    append: appendException,
    remove: removeException,
  } = useFieldArray({
    name: "exceptions",
    control: form.control,
  });

  async function onSubmit(data: ScheduleRuleValues) {
    setIsPending(true);
    try {
      let response;
      if (rule?.id) {
        response = await updateScheduleRuleAction(rule.id, data);
      } else {
        response = await createScheduleRuleAction(data.name, data.isDefault);
        if (response.success && response.data) {
          // Update the newly created rule with its schedule/exceptions
          response = await updateScheduleRuleAction(response.data.id, data);
        }
      }

      if (!response.success) {
        toast.error(response.error || "Erro ao salvar a grade.");
        return;
      }

      toast.success("Grade de horários salva com sucesso!");
      onOpenChange(false);
    } catch (error) {
      toast.error("Ocorreu um erro inesperado.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl w-full h-[100dvh] sm:h-[90vh] flex flex-col p-0 gap-0 rounded-none sm:rounded-2xl overflow-hidden bg-background border-0 sm:border">
        <DialogHeader className="p-6 pb-4 border-b">
          <DialogTitle>{rule?.id ? "Editar Grade de Horários" : "Nova Grade de Horários"}</DialogTitle>
          <DialogDescription>
            Defina o padrão semanal e exceções para esta grade, que poderá ser atribuída a um ou mais profissionais.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex-1 overflow-y-auto flex flex-col">
            <div className="p-6 space-y-8 flex-1">

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nome da Grade</FormLabel>
                      <FormControl>
                        <Input placeholder="Ex: Grade Manhã" {...field} />
                      </FormControl>
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="isDefault"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between h-[76px] mt-2 sm:mt-0">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base">Tornar Padrão</FormLabel>

                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>

              <div className="space-y-4">
                <h3 className="font-semibold flex items-center gap-2">
                  <Clock className="w-5 h-5 text-muted-foreground" />
                  Padrão Semanal
                </h3>
                <MobileWeeklySchedule form={form} />
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold flex items-center gap-2">
                    <CalendarAlt className="w-5 h-5 text-muted-foreground" />
                    Exceções (Feriados, Folgas)
                  </h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => appendException({ date: "", isOpen: false, breakVisibleToClient: false })}
                  >
                    <Plus className="mr-2 h-4 w-4" />
                    Adicionar
                  </Button>
                </div>

                <div className="space-y-4">
                  {exceptionFields.length === 0 && (
                    <p className="text-sm text-muted-foreground">Nenhuma exceção configurada.</p>
                  )}
                  {exceptionFields.map((field, index) => {
                    const isOpen = form.watch(`exceptions.${index}.isOpen`);
                    return (
                      <div key={field.id} className="p-4 rounded-2xl border bg-card">
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex flex-wrap items-center gap-4">
                            <FormField
                              control={form.control}
                              name={`exceptions.${index}.date`}
                              render={({ field }) => (
                                <DatePicker value={field.value} onChange={field.onChange} />
                              )}
                            />
                            <FormField
                              control={form.control}
                              name={`exceptions.${index}.isOpen`}
                              render={({ field }) => (
                                <FormItem className="flex flex-row items-center space-y-0 space-x-3">
                                  <FormControl>
                                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                                  </FormControl>
                                  <FormLabel className="cursor-pointer">Aberto neste dia?</FormLabel>
                                </FormItem>
                              )}
                            />
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={() => removeException(index)}
                          >
                            <Trash className="h-4 w-4" />
                          </Button>
                        </div>
                        {isOpen && (
                          <div className="pt-4 mt-4 border-t">
                            <TimeRangeFields control={form.control} basePath={`exceptions.${index}`} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="p-6 border-t bg-card flex justify-end gap-3 sticky bottom-0">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <LoaderLines className="mr-2 h-4 w-4 animate-spin" />}
                Salvar Grade
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Main RulesAndHoursForm (Regras Globais e Lista de Grades)
// ---------------------------------------------------------------------------
export function RulesAndHoursForm({
  initialData,
  hasSelfService = true,
}: {
  initialData?: any;
  hasSelfService?: boolean;
}) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [selectedRule, setSelectedRule] = useState<any>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [customFields, setCustomFields] = useState<CustomBookingField[]>(() =>
    normalizeCustomBookingFields(initialData?.customBookingFields),
  );

  const MAX_SCHEDULE_RULES = 3;

  const notifySelfServiceLocked = () => {
    toast.info(
      "Esta configuração faz parte do módulo de Autoatendimento. Ative o Plano Avançado para personalizar.",
      {
        action: {
          label: "Ver Plano Avançado",
          onClick: () => router.push("/admin/plan"),
        },
      },
    );
  };

  const form = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      futureBookingLimitDays: initialData?.futureBookingLimitDays ?? 30,
      openingTime: initialData?.openingTime || "08:00",
      closingTime: initialData?.closingTime || "19:00",
      scheduleGenerationType: initialData?.scheduleGenerationType || "fixed_30",
      allowOverLimitAppointments: initialData?.allowOverLimitAppointments ?? false,
      termsOfUse: initialData?.termsOfUse || DEFAULT_TERMS_OF_USE,
      clinicTermsOfUse: initialData?.clinicTermsOfUse || DEFAULT_CLINIC_TERMS,
      packageValidityMode: initialData?.packageValidityMode || "ACQUISITION",
      minAdvanceBookingMinutes: initialData?.minAdvanceBookingMinutes ?? 30,
      maxConcurrentClientAppointments: initialData?.maxConcurrentClientAppointments ?? 3,
      clientCancelRescheduleHours: initialData?.clientCancelRescheduleHours ?? 2,
      allowClientReschedule: initialData?.allowClientReschedule ?? true,
      autoCompleteAfterEnd: initialData?.autoCompleteAfterEnd ?? false,
      allowNoPreferenceProfessional: initialData?.allowNoPreferenceProfessional ?? true,
      allowMultipleServices: initialData?.allowMultipleServices ?? false,
      showBirthDateOnBooking: initialData?.showBirthDateOnBooking ?? false,
      requireBirthDateOnBooking: initialData?.requireBirthDateOnBooking ?? false,
      showWhatsappAfterBooking: initialData?.showWhatsappAfterBooking ?? true,
      postBookingMessage: initialData?.postBookingMessage || "",
      cancellationPolicy: initialData?.cancellationPolicy || "",
    },
  });

  const handleAddCustomField = () => {
    if (!hasSelfService) {
      notifySelfServiceLocked();
      return;
    }
    if (customFields.length >= MAX_CUSTOM_BOOKING_FIELDS) {
      toast.info(`Limite máximo de ${MAX_CUSTOM_BOOKING_FIELDS} campos personalizados atingido.`);
      return;
    }
    setCustomFields((prev) => [
      ...prev,
      {
        id: `campo_${Date.now()}`,
        label: "",
        type: "text",
        required: false,
        placeholder: "",
      },
    ]);
  };

  const handleUpdateCustomField = (
    index: number,
    patch: Partial<CustomBookingField>,
  ) => {
    setCustomFields((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  };

  const handleRemoveCustomField = (index: number) => {
    setCustomFields((prev) => prev.filter((_, i) => i !== index));
  };

  async function onSubmitSettings(data: SettingsFormValues) {
    setIsPending(true);
    try {
      const cleanedCustomFields = normalizeCustomBookingFields(customFields);
      const response = await updateSelfServiceSettingsAction(
        hasSelfService
          ? {
            futureBookingLimitDays: data.futureBookingLimitDays,
            openingTime: data.openingTime,
            closingTime: data.closingTime,
            scheduleGenerationType: data.scheduleGenerationType,
            allowOverLimitAppointments: data.allowOverLimitAppointments,
            termsOfUse: data.termsOfUse,
            clinicTermsOfUse: data.clinicTermsOfUse,
            packageValidityMode: data.packageValidityMode,
            minAdvanceBookingMinutes: data.minAdvanceBookingMinutes,
            maxConcurrentClientAppointments: data.maxConcurrentClientAppointments,
            clientCancelRescheduleHours: data.clientCancelRescheduleHours,
            allowClientReschedule: data.allowClientReschedule,
            autoCompleteAfterEnd: data.autoCompleteAfterEnd,
            allowNoPreferenceProfessional: data.allowNoPreferenceProfessional,
            allowMultipleServices: data.allowMultipleServices,
            showBirthDateOnBooking: data.showBirthDateOnBooking,
            requireBirthDateOnBooking: data.requireBirthDateOnBooking,
            showWhatsappAfterBooking: data.showWhatsappAfterBooking,
            postBookingMessage: data.postBookingMessage,
            cancellationPolicy: data.cancellationPolicy,
            customBookingFields: cleanedCustomFields,
          }
          : {
            openingTime: data.openingTime,
            closingTime: data.closingTime,
            clinicTermsOfUse: data.clinicTermsOfUse,
            packageValidityMode: data.packageValidityMode,
            autoCompleteAfterEnd: data.autoCompleteAfterEnd,
            cancellationPolicy: data.cancellationPolicy,
            clientCancelRescheduleHours: data.clientCancelRescheduleHours,
            allowClientReschedule: data.allowClientReschedule,
          },
      );

      if (!response.success) {
        toast.error(response.error || "Erro ao salvar as configurações");
        return;
      }
      toast.success("Configurações globais salvas com sucesso.");
    } catch (error) {
      toast.error("Ocorreu um erro inesperado ao salvar.");
    } finally {
      setIsPending(false);
    }
  }

  const handleDeleteRule = async (ruleId: string) => {
    if (confirm("Tem certeza que deseja excluir esta grade de horários?")) {
      const response = await deleteScheduleRuleAction(ruleId);
      if (!response.success) {
        toast.error(response.error || "Erro ao excluir a regra.");
      } else {
        toast.success("Grade excluída com sucesso!");
      }
    }
  };

  const scheduleRules = initialData?.scheduleRules || [];
  const isAtScheduleLimit = scheduleRules.length >= MAX_SCHEDULE_RULES;

  return (
    <div className="space-y-8">

      {/* Lista de Templates de Horários */}
      <Card className="border-none shadow-none bg-transparent sm:bg-card">
        <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 px-0 sm:px-6">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <CardTitle>Grades de Horários (Templates)</CardTitle>
              <span className="text-xs font-medium text-muted-foreground tabular-nums bg-muted/60 px-2.5 py-0.5 rounded-full">
                {scheduleRules.length} de {MAX_SCHEDULE_RULES} grades
              </span>
            </div>
            <CardDescription className="mt-1">
              Crie até {MAX_SCHEDULE_RULES} grades de horários e associe aos seus profissionais.
            </CardDescription>
          </div>
          <Button
            variant={isAtScheduleLimit ? "outline" : "default"}
            onClick={() => {
              if (isAtScheduleLimit) {
                toast.error(
                  `Você atingiu o limite máximo de ${MAX_SCHEDULE_RULES} grades de horários. Exclua uma grade existente para criar outra.`,
                );
                return;
              }
              setSelectedRule(null);
              setIsEditorOpen(true);
            }}
          >
            <Plus className="w-4 h-4 mr-2" />
            {isAtScheduleLimit ? `Limite atingido (${MAX_SCHEDULE_RULES}/${MAX_SCHEDULE_RULES})` : "Nova Grade"}
          </Button>
        </CardHeader>
        <CardContent className="px-0 sm:px-6 space-y-4">
          {scheduleRules.map((rule: any) => (
            <div
              key={rule.id}
              className="flex items-center justify-between p-4 rounded-2xl border bg-card hover:bg-muted/50 transition-colors cursor-pointer"
              onClick={() => {
                setSelectedRule(rule);
                setIsEditorOpen(true);
              }}
            >
              <div className="flex items-center gap-3">
                <div className="bg-primary/10 p-2 rounded-lg text-primary">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-semibold flex items-center gap-2">
                    {rule.name}
                    {rule.isDefault && (
                      <span className="flex items-center gap-1 text-[10px] uppercase font-bold tracking-wider text-yellow-600 bg-yellow-100 dark:bg-yellow-900/30 dark:text-yellow-500 px-2 py-0.5 rounded-2xl">
                        <Star className="w-3 h-3" /> Padrão
                      </span>
                    )}
                  </h4>
                  <p className="text-sm text-muted-foreground">
                    {rule.schedule.filter((s: any) => s.isOpen).length} dias abertos na semana
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="icon" onClick={(e) => {
                  e.stopPropagation();
                  setSelectedRule(rule);
                  setIsEditorOpen(true);
                }}>
                  <Edit className="w-4 h-4 text-muted-foreground" />
                </Button>
                {!rule.isDefault && (
                  <Button variant="ghost" size="icon" onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteRule(rule.id);
                  }}>
                    <Trash className="w-4 h-4 text-muted-foreground hover:text-destructive" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Regras Globais de Agendamento */}
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmitSettings)}>
          <Card className="border-none shadow-none bg-transparent sm:bg-card">
            <CardHeader className="px-0 sm:px-6">
              <CardTitle>Regras de Agendamento e Recepção</CardTitle>
              <CardDescription>
                Configure limites globais aplicáveis a todos os horários e serviços.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-0 sm:px-6 space-y-6">
              <FormField
                control={form.control}
                name="packageValidityMode"
                render={({ field }) => (
                  <FormItem className="space-y-3">
                    <div>
                      <FormLabel className="font-bold">Validade dos Pacotes (Início da Contagem)</FormLabel>
                      <CardDescription>
                        A partir de que momento a data de expiração de um pacote deve começar a contar?
                      </CardDescription>
                    </div>
                    <FormControl>
                      <RadioGroup
                        onValueChange={field.onChange}
                        defaultValue={field.value}
                        className="flex flex-col space-y-1"
                      >
                        <FormItem className="flex items-center space-x-3 space-y-0">
                          <FormControl>
                            <RadioGroupItem value="ACQUISITION" />
                          </FormControl>
                          <FormLabel className="font-normal">
                            A partir da data da compra do pacote
                          </FormLabel>
                        </FormItem>
                        <FormItem className="flex items-center space-x-3 space-y-0">
                          <FormControl>
                            <RadioGroupItem value="FIRST_BOOKING" />
                          </FormControl>
                          <FormLabel className="font-normal">
                            A partir do primeiro agendamento marcado (ou consumido)
                          </FormLabel>
                        </FormItem>
                      </RadioGroup>
                    </FormControl>
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-lg">
                <FormField
                  control={form.control}
                  name="openingTime"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-bold">Início da Grade (Global)</FormLabel>
                      <CardDescription className="mb-2">
                        Horário em que a agenda diária começa a ser exibida.
                      </CardDescription>
                      <FormControl>
                        <Input
                          type="time"
                          className="bg-muted/40 border-none h-11"
                          {...field}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="closingTime"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-bold">Fim da Grade (Global)</FormLabel>
                      <CardDescription className="mb-2">
                        Horário limite em que a agenda diária termina.
                      </CardDescription>
                      <FormControl>
                        <Input
                          type="time"
                          className="bg-muted/40 border-none h-11"
                          {...field}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>

              {/* Automação Interna de Status (Disponível em todos os planos, desativada por padrão) */}
              <FormField
                control={form.control}
                name="autoCompleteAfterEnd"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-2xl border border-border/70 p-4 shadow-xs bg-card">
                    <div className="space-y-0.5 pr-4">
                      <FormLabel className="text-base font-bold">
                        Atualização automática de status (Concluído)
                      </FormLabel>
                      <CardDescription>
                        Quando ativado, agendamentos confirmados que ultrapassarem o horário final programado são marcados automaticamente como &quot;Realizado / Concluído&quot;. Desativado por padrão.
                      </CardDescription>
                    </div>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />

              {/* Regras de Cancelamento e Remarcação na Área do Cliente */}
              <div className="rounded-2xl border border-border/70 bg-muted/10 p-4 sm:p-5 space-y-5">
                <div>
                  <h4 className="text-sm font-bold text-foreground">
                    Cancelamento e Remarcação na Área do Cliente
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Defina até quando o cliente pode cancelar ou remarcar seus atendimentos online.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
                  <FormField
                    control={form.control}
                    name="clientCancelRescheduleHours"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="font-bold">Tempo limite antes do horário</FormLabel>
                        <CardDescription className="mb-2">
                          Antecedência mínima exigida para cancelar ou remarcar online.
                        </CardDescription>
                        <Select
                          onValueChange={(v) => field.onChange(Number(v))}
                          value={String(field.value ?? 2)}
                        >
                          <FormControl>
                            <SelectTrigger className="bg-background border-border/50 h-11">
                              <SelectValue placeholder="Selecione" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="-1">Não permitir cancelamento/remarcação online</SelectItem>
                            <SelectItem value="0">Sem limite de antecedência (livre)</SelectItem>
                            <SelectItem value="1">Até 1 hora antes</SelectItem>
                            <SelectItem value="2">Até 2 horas antes</SelectItem>
                            <SelectItem value="4">Até 4 horas antes</SelectItem>
                            <SelectItem value="12">Até 12 horas antes</SelectItem>
                            <SelectItem value="24">Até 24 horas antes</SelectItem>
                            <SelectItem value="48">Até 48 horas antes</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="allowClientReschedule"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between rounded-2xl border p-4 bg-card">
                        <div className="space-y-0.5 pr-4">
                          <FormLabel className="text-sm font-bold">
                            Permitir remarcação pelo cliente
                          </FormLabel>
                          <CardDescription className="text-xs">
                            Exibe a opção de escolher outra data/horário direto na Área do Cliente.
                          </CardDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              {/* Configurações exclusivas do módulo de Autoatendimento (Plano Avançado) */}
              <div className="rounded-2xl border border-border/70 bg-muted/20 p-4 sm:p-5 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border/50">
                  <div>
                    <h4 className="text-sm font-bold text-foreground">
                      Configurações de Autoatendimento Online
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Regras aplicadas à página pública de autoagendamento.
                    </p>
                  </div>
                  {!hasSelfService && (
                    <button
                      type="button"
                      onClick={notifySelfServiceLocked}
                      className="inline-flex items-center gap-1.5 self-start sm:self-auto text-xs font-medium text-muted-foreground bg-background border border-border/70 px-3 py-1.5 rounded-full hover:text-foreground transition-colors"
                    >
                      <Lock size="xs" />
                      Exclusivo do Plano Avançado
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div
                    onClick={!hasSelfService ? notifySelfServiceLocked : undefined}
                    className={cn(!hasSelfService && "cursor-not-allowed")}
                  >
                    <FormField
                      control={form.control}
                      name="minAdvanceBookingMinutes"
                      render={({ field }) => (
                        <FormItem className={cn(!hasSelfService && "opacity-60 pointer-events-none")}>
                          <FormLabel className="font-bold flex items-center gap-1.5">
                            Antecedência mínima para agendar
                            {!hasSelfService && <Lock size="xs" className="opacity-70" />}
                          </FormLabel>
                          <CardDescription className="mb-2">
                            Impede o cliente de marcar horários muito próximos ao momento atual.
                          </CardDescription>
                          <Select
                            onValueChange={(v) => field.onChange(Number(v))}
                            value={String(field.value ?? 30)}
                            disabled={!hasSelfService}
                          >
                            <FormControl>
                              <SelectTrigger className="bg-background border-border/50 h-11">
                                <SelectValue placeholder="Selecione" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="0">Sem antecedência mínima</SelectItem>
                              <SelectItem value="10">10 minutos</SelectItem>
                              <SelectItem value="30">30 minutos</SelectItem>
                              <SelectItem value="60">1 hora</SelectItem>
                              <SelectItem value="120">2 horas</SelectItem>
                              <SelectItem value="240">4 horas</SelectItem>
                              <SelectItem value="720">12 horas</SelectItem>
                              <SelectItem value="1440">24 horas</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormItem>
                      )}
                    />
                  </div>

                  <div
                    onClick={!hasSelfService ? notifySelfServiceLocked : undefined}
                    className={cn(!hasSelfService && "cursor-not-allowed")}
                  >
                    <FormField
                      control={form.control}
                      name="maxConcurrentClientAppointments"
                      render={({ field }) => (
                        <FormItem className={cn(!hasSelfService && "opacity-60 pointer-events-none")}>
                          <FormLabel className="font-bold flex items-center gap-1.5">
                            Limite de agendamentos simultâneos por cliente
                            {!hasSelfService && <Lock size="xs" className="opacity-70" />}
                          </FormLabel>
                          <CardDescription className="mb-2">
                            Quantidade máxima de agendamentos futuros ativos por cliente.
                          </CardDescription>
                          <Select
                            onValueChange={(v) => field.onChange(Number(v))}
                            value={String(field.value ?? 3)}
                            disabled={!hasSelfService}
                          >
                            <FormControl>
                              <SelectTrigger className="bg-background border-border/50 h-11">
                                <SelectValue placeholder="Selecione" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="0">Ilimitado</SelectItem>
                              <SelectItem value="1">1 agendamento</SelectItem>
                              <SelectItem value="2">2 agendamentos</SelectItem>
                              <SelectItem value="3">3 agendamentos</SelectItem>
                              <SelectItem value="5">5 agendamentos</SelectItem>
                              <SelectItem value="10">10 agendamentos</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormItem>
                      )}
                    />
                  </div>
                </div>

                <div
                  onClick={!hasSelfService ? notifySelfServiceLocked : undefined}
                  className={cn(!hasSelfService && "cursor-not-allowed")}
                >
                  <FormField
                    control={form.control}
                    name="futureBookingLimitDays"
                    render={({ field }) => (
                      <FormItem className={cn(!hasSelfService && "opacity-60 pointer-events-none")}>
                        <FormLabel className="font-bold flex items-center gap-1.5">
                          Dias disponíveis para agendamento (Limite)
                          {!hasSelfService && <Lock size="xs" className="opacity-70" />}
                        </FormLabel>
                        <CardDescription className="mb-2">
                          Limite máximo de dias no futuro que um cliente pode reservar.
                        </CardDescription>
                        <FormControl>
                          <Input
                            type="number"
                            min="1"
                            disabled={!hasSelfService}
                            className="bg-background border-border/50 h-11 font-bold max-w-xs"
                            {...field}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </div>

                <div
                  onClick={!hasSelfService ? notifySelfServiceLocked : undefined}
                  className={cn(!hasSelfService && "cursor-not-allowed")}
                >
                  <FormField
                    control={form.control}
                    name="scheduleGenerationType"
                    render={({ field }) => (
                      <FormItem className={cn(!hasSelfService && "opacity-60 pointer-events-none")}>
                        <FormLabel className="font-bold flex items-center gap-1.5">
                          Intervalo da Grade (Horários)
                          {!hasSelfService && <Lock size="xs" className="opacity-70" />}
                        </FormLabel>
                        <CardDescription className="mb-2">
                          Define de quanto em quanto tempo os horários aparecerão para o cliente na página de autoatendimento (ex: a cada 15 min, 30 min).
                        </CardDescription>
                        <Select
                          onValueChange={field.onChange}
                          defaultValue={field.value}
                          disabled={!hasSelfService}
                        >
                          <FormControl>
                            <SelectTrigger className="bg-background border-border/50 h-11 max-w-xs">
                              <SelectValue placeholder="Selecione o intervalo" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="fixed_10">A cada 10 minutos</SelectItem>
                            <SelectItem value="fixed_15">A cada 15 minutos</SelectItem>
                            <SelectItem value="fixed_20">A cada 20 minutos</SelectItem>
                            <SelectItem value="fixed_30">A cada 30 minutos</SelectItem>
                            <SelectItem value="fixed_60">A cada 60 minutos</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )}
                  />
                </div>

                <div
                  onClick={!hasSelfService ? notifySelfServiceLocked : undefined}
                  className={cn(!hasSelfService && "cursor-not-allowed")}
                >
                  <FormField
                    control={form.control}
                    name="allowOverLimitAppointments"
                    render={({ field }) => (
                      <FormItem
                        className={cn(
                          "flex flex-row items-center justify-between rounded-2xl border p-4 shadow-sm bg-card",
                          !hasSelfService && "opacity-60 pointer-events-none",
                        )}
                      >
                        <div className="space-y-0.5 pr-4">
                          <FormLabel className="text-base font-bold flex items-center gap-1.5">
                            Permitir agendamentos além do horário de fechamento
                            {!hasSelfService && <Lock size="xs" className="opacity-70 shrink-0" />}
                          </FormLabel>
                          <CardDescription>
                            Se o serviço durar 1h e o profissional fechar às 19:00, o cliente poderá agendar às 18:30 ou 19:00 no autoatendimento (o modo padrão bloqueia esses horários).
                          </CardDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={!hasSelfService}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </div>

                <div
                  onClick={!hasSelfService ? notifySelfServiceLocked : undefined}
                  className={cn("space-y-3", !hasSelfService && "cursor-not-allowed")}
                >
                  <FormField
                    control={form.control}
                    name="allowNoPreferenceProfessional"
                    render={({ field }) => (
                      <FormItem
                        className={cn(
                          "flex flex-row items-center justify-between rounded-2xl border p-4 shadow-sm bg-card",
                          !hasSelfService && "opacity-60 pointer-events-none",
                        )}
                      >
                        <div className="space-y-0.5 pr-4">
                          <FormLabel className="text-base font-bold">
                            Opção &quot;Sem Preferência&quot; de profissionais
                          </FormLabel>
                          <CardDescription>
                            Exibe a opção &quot;Sem Preferência&quot; quando houver 2 ou mais profissionais e distribui automaticamente conforme a agenda do dia.
                          </CardDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={!hasSelfService}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="allowMultipleServices"
                    render={({ field }) => (
                      <FormItem
                        className={cn(
                          "flex flex-row items-center justify-between rounded-2xl border p-4 shadow-sm bg-card",
                          !hasSelfService && "opacity-60 pointer-events-none",
                        )}
                      >
                        <div className="space-y-0.5 pr-4">
                          <FormLabel className="text-base font-bold">
                            Seleção de múltiplos serviços
                          </FormLabel>
                          <CardDescription>
                            Permite que o cliente escolha mais de um serviço no mesmo agendamento, somando duração e valor automaticamente.
                          </CardDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={!hasSelfService}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="showBirthDateOnBooking"
                    render={({ field }) => (
                      <FormItem
                        className={cn(
                          "rounded-2xl border p-4 shadow-sm bg-card space-y-3",
                          !hasSelfService && "opacity-60 pointer-events-none",
                        )}
                      >
                        <div className="flex flex-row items-center justify-between">
                          <div className="space-y-0.5 pr-4">
                            <FormLabel className="text-base font-bold">
                              Campo &quot;Data de nascimento&quot; no agendamento
                            </FormLabel>
                            <CardDescription>
                              Solicita a data de nascimento ao cliente durante o agendamento para alimentar automaticamente o módulo de Aniversariantes.
                            </CardDescription>
                          </div>
                          <FormControl>
                            <Switch
                              checked={field.value}
                              onCheckedChange={field.onChange}
                              disabled={!hasSelfService}
                            />
                          </FormControl>
                        </div>

                        {field.value && (
                          <FormField
                            control={form.control}
                            name="requireBirthDateOnBooking"
                            render={({ field: reqField }) => (
                              <FormItem className="flex flex-row items-center space-x-2 space-y-0 pt-2 border-t border-border/50">
                                <FormControl>
                                  <Checkbox
                                    checked={reqField.value}
                                    onCheckedChange={(checked) =>
                                      reqField.onChange(Boolean(checked))
                                    }
                                    disabled={!hasSelfService}
                                  />
                                </FormControl>
                                <FormLabel className="text-xs font-medium text-muted-foreground cursor-pointer">
                                  Tornar preenchimento obrigatório
                                </FormLabel>
                              </FormItem>
                            )}
                          />
                        )}
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="showWhatsappAfterBooking"
                    render={({ field }) => (
                      <FormItem
                        className={cn(
                          "flex flex-row items-center justify-between rounded-2xl border p-4 shadow-sm bg-card",
                          !hasSelfService && "opacity-60 pointer-events-none",
                        )}
                      >
                        <div className="space-y-0.5 pr-4">
                          <FormLabel className="text-base font-bold">
                            Botão &quot;Enviar agendamento pelo WhatsApp&quot;
                          </FormLabel>
                          <CardDescription>
                            Exibe o botão para o cliente enviar os detalhes do agendamento no WhatsApp da clínica ao finalizar (sem cobrança antecipada).
                          </CardDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={!hasSelfService}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </div>

                {/* Campos Personalizados */}
                <div
                  onClick={!hasSelfService ? notifySelfServiceLocked : undefined}
                  className={cn(
                    "rounded-2xl border bg-card p-4 space-y-4",
                    !hasSelfService && "opacity-60 cursor-not-allowed",
                  )}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h5 className="text-sm font-bold text-foreground">
                        Campos personalizados no agendamento
                      </h5>
                      <p className="text-xs text-muted-foreground">
                        Colete informações extras antes de finalizar (ex: alergias, observação específica). Até {MAX_CUSTOM_BOOKING_FIELDS} campos.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!hasSelfService || customFields.length >= MAX_CUSTOM_BOOKING_FIELDS}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAddCustomField();
                      }}
                      className="rounded-xl gap-1.5 w-fit"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Adicionar campo
                    </Button>
                  </div>

                  {customFields.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic">
                      Nenhum campo personalizado configurado.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {customFields.map((cf, index) => (
                        <div
                          key={cf.id}
                          className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-3"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                            <div className="sm:col-span-6">
                              <Input
                                value={cf.label}
                                disabled={!hasSelfService}
                                onChange={(e) =>
                                  handleUpdateCustomField(index, { label: e.target.value })
                                }
                                placeholder="Pergunta / Rótulo (ex: Possui alergia?)"
                                className="bg-background h-9 text-xs"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <Select
                                value={cf.type}
                                disabled={!hasSelfService}
                                onValueChange={(v) =>
                                  handleUpdateCustomField(index, {
                                    type: v as CustomBookingFieldType,
                                  })
                                }
                              >
                                <SelectTrigger className="bg-background h-9 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="text">Texto curto</SelectItem>
                                  <SelectItem value="textarea">Texto longo</SelectItem>
                                  <SelectItem value="select">Lista de opções</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            <div className="sm:col-span-3 flex items-center justify-between gap-2">
                              <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                                <Checkbox
                                  checked={cf.required}
                                  disabled={!hasSelfService}
                                  onCheckedChange={(checked) =>
                                    handleUpdateCustomField(index, {
                                      required: Boolean(checked),
                                    })
                                  }
                                />
                                Obrigatório
                              </label>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={!hasSelfService}
                                onClick={() => handleRemoveCustomField(index)}
                                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                              >
                                <Trash className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>

                          {cf.type === "select" && (
                            <Input
                              value={(cf.options || []).join(", ")}
                              disabled={!hasSelfService}
                              onChange={(e) =>
                                handleUpdateCustomField(index, {
                                  options: e.target.value
                                    .split(",")
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                })
                              }
                              placeholder="Opções separadas por vírgula (ex: Sim, Não, Às vezes)"
                              className="bg-background h-9 text-xs"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Mensagem pós-agendamento (Rich Text) */}
                <div
                  onClick={!hasSelfService ? notifySelfServiceLocked : undefined}
                  className={cn(!hasSelfService && "cursor-not-allowed")}
                >
                  <FormField
                    control={form.control}
                    name="postBookingMessage"
                    render={({ field }) => (
                      <FormItem className={cn("space-y-2", !hasSelfService && "opacity-60 pointer-events-none")}>
                        <FormLabel className="font-bold">
                          Mensagem exibida após o agendamento
                        </FormLabel>
                        <CardDescription>
                          Mostra uma mensagem personalizada formatada para o cliente na tela final do agendamento. Deixe em branco para não mostrar nada.
                        </CardDescription>
                        <FormControl>
                          <RichTextEditor
                            value={field.value || ""}
                            onChange={field.onChange}
                            disabled={!hasSelfService}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              <FormField
                control={form.control}
                name="cancellationPolicy"
                render={({ field }) => (
                  <FormItem className="flex flex-col gap-2 rounded-2xl border border-border/70 p-4 sm:p-5 bg-card">
                    <FormLabel className="font-bold text-foreground">
                      Política de cancelamento
                    </FormLabel>
                    <CardDescription className="text-xs">
                      Mostra uma mensagem de política de cancelamento na tela final do agendamento e na Área do Cliente.
                    </CardDescription>
                    <FormControl>
                      <Textarea
                        {...field}
                        className="resize-none h-24 bg-background text-sm"
                        placeholder="Ex: Você pode cancelar esse agendamento até 2 horas antes do horário marcado na Área do Cliente."
                      />
                    </FormControl>
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="clinicTermsOfUse"
                render={({ field }) => (
                  <FormItem className="flex flex-col gap-3 p-5 rounded-2xl border border-blue-200 bg-blue-50/50 dark:bg-blue-950/20 dark:border-blue-800/40 border-l-4 border-l-blue-500">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <FormLabel className="text-foreground font-semibold">Regras e Políticas do Estabelecimento (Área do Cliente)</FormLabel>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 bg-blue-100 dark:bg-blue-900/40 px-2 py-0.5 rounded-2xl">Área do Cliente</span>
                      </div>
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                        <CardDescription className="text-xs text-muted-foreground">
                          Regras gerais exibidas na aba de termos para seus clientes cadastrados (tolerâncias, regras de recepção e cancelamentos via WhatsApp).
                        </CardDescription>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => form.setValue("clinicTermsOfUse", DEFAULT_CLINIC_TERMS)}
                          className="h-7 text-[10px] font-bold bg-muted/50 hover:bg-muted"
                        >
                          Restaurar Padrão
                        </Button>
                      </div>
                    </div>
                    <FormControl>
                      <Textarea
                        {...field}
                        className="resize-none h-48 bg-white dark:bg-black/20"
                        placeholder="Insira as regras e políticas gerais do seu estabelecimento..."
                      />
                    </FormControl>
                  </FormItem>
                )}
              />

              <div className="flex justify-end pt-4">
                <Button type="submit" size="lg" disabled={isPending} className="w-full sm:w-auto h-12">
                  {isPending && <LoaderLines className="mr-2 h-4 w-4 animate-spin" />}
                  Salvar Regras
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
      </Form>

      {/* Editor Modal */}
      {isEditorOpen && (
        <ScheduleRuleEditor
          rule={selectedRule}
          open={isEditorOpen}
          onOpenChange={(open) => setIsEditorOpen(open)}
        />
      )}
    </div>
  );
}
