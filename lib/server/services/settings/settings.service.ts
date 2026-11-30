import { getTenantPrisma } from "@/lib/prisma";
import { toTitleCase } from "@/lib/utils";
import { sanitizeBookingHtml } from "@/lib/sanitize-html";
import { normalizeCustomBookingFields } from "@/lib/booking-fields";

export class SettingsService {
  /**
   * Busca as configurações gerais da organização.
   */
  static async getSettings(organizationId: string) {
    const prisma = getTenantPrisma(organizationId);

    const settings = await prisma.settings.findUnique({
      where: { organization_id: organizationId },
    });

    if (!settings) {
      throw new Error("SETTINGS_NOT_FOUND");
    }

    const defaultFirstName = settings.responsible_name ? settings.responsible_name.split(" ")[0] : "";
    const defaultLastName = settings.responsible_name ? settings.responsible_name.split(" ").slice(1).join(" ") : "";

    return {
      companyName: settings.company_name,
      responsibleName: settings.responsible_name || "",
      responsibleFirstName: settings.responsible_first_name || defaultFirstName,
      responsibleLastName: settings.responsible_last_name || defaultLastName,
      responsibleDisplayName: settings.responsible_display_name || settings.responsible_first_name || defaultFirstName,
      document: settings.document || "",
      contactPhone: settings.phone_landline || "",
      whatsapp: settings.phone_whatsapp || "",
      address: settings.address || "",
      email: settings.email_admin || "",
      openingTime: settings.opening_time,
      closingTime: settings.closing_time,
      autoConfirmAppointments: settings.auto_confirm_appointments,
      scheduleGenerationType: settings.schedule_generation_type,
      allowOverLimitAppointments: settings.allow_over_limit_appointments,
      defaultScheduleView: settings.default_schedule_view,
      autoNoShowMode: settings.auto_no_show_mode,
      autoCompleteOnCheckin: settings.auto_complete_on_checkin,
      autoSettleOnCheckin: settings.auto_settle_on_checkin,
      defaultPaymentMethodId: settings.default_payment_method_id,
    };
  }

  /**
   * Atualiza as configurações gerais da organização via upsert.
   */
  static async updateSettings(organizationId: string, data: any) {
    const prisma = getTenantPrisma(organizationId);

    const existingSettings = await prisma.settings.findUnique({
      where: { organization_id: organizationId },
      include: { organization: true },
    });

    const updateData: any = {};
    if (data.companyName !== undefined) {
      updateData.company_name = toTitleCase(data.companyName);
      // Also update Organization name if company name is changed
      await prisma.organization.update({
        where: { id: organizationId },
        data: { name: toTitleCase(data.companyName) },
      });
    }

    if (data.responsibleFirstName !== undefined) {
      updateData.responsible_first_name = toTitleCase(data.responsibleFirstName);
    }
    if (data.responsibleLastName !== undefined) {
      updateData.responsible_last_name = toTitleCase(data.responsibleLastName);
    }
    if (data.responsibleDisplayName !== undefined) {
      updateData.responsible_display_name = toTitleCase(data.responsibleDisplayName);
    }

    if (data.responsibleFirstName !== undefined || data.responsibleLastName !== undefined) {
      const fName = data.responsibleFirstName !== undefined
        ? data.responsibleFirstName
        : (existingSettings?.responsible_first_name || "");
      const lName = data.responsibleLastName !== undefined
        ? data.responsibleLastName
        : (existingSettings?.responsible_last_name || "");

      updateData.responsible_name = [toTitleCase(fName), toTitleCase(lName)].filter(Boolean).join(" ");
    } else if (data.responsibleName !== undefined) {
      updateData.responsible_name = toTitleCase(data.responsibleName);
    }

    if (data.document !== undefined) updateData.document = data.document;
    if (data.contactPhone !== undefined)
      updateData.phone_landline = data.contactPhone;
    if (data.whatsapp !== undefined) updateData.phone_whatsapp = data.whatsapp;
    if (data.address !== undefined) updateData.address = toTitleCase(data.address);
    if (data.openingTime !== undefined)
      updateData.opening_time = data.openingTime;
    if (data.closingTime !== undefined)
      updateData.closing_time = data.closingTime;
    if (data.autoConfirmAppointments !== undefined)
      updateData.auto_confirm_appointments = data.autoConfirmAppointments;
    if (data.scheduleGenerationType !== undefined)
      updateData.schedule_generation_type = data.scheduleGenerationType;
    if (data.allowOverLimitAppointments !== undefined)
      updateData.allow_over_limit_appointments = data.allowOverLimitAppointments;
    if (data.defaultScheduleView !== undefined)
      updateData.default_schedule_view = data.defaultScheduleView;
    if (data.autoNoShowMode !== undefined)
      updateData.auto_no_show_mode = data.autoNoShowMode;
    if (data.autoCompleteOnCheckin !== undefined)
      updateData.auto_complete_on_checkin = data.autoCompleteOnCheckin;
    if (data.autoSettleOnCheckin !== undefined)
      updateData.auto_settle_on_checkin = data.autoSettleOnCheckin;
    if (data.defaultPaymentMethodId !== undefined)
      updateData.default_payment_method_id = data.defaultPaymentMethodId || null;

    // Sincroniza dados com o Admin OWNER correspondente
    try {
      const owner = await prisma.admin.findFirst({
        where: {
          organizations: { some: { id: organizationId } },
          role: "OWNER",
        },
      });

      if (owner) {
        const adminUpdate: any = {};
        if (data.responsibleFirstName !== undefined) adminUpdate.first_name = toTitleCase(data.responsibleFirstName);
        if (data.responsibleLastName !== undefined) adminUpdate.last_name = toTitleCase(data.responsibleLastName);
        if (data.responsibleDisplayName !== undefined) {
          adminUpdate.display_name = toTitleCase(data.responsibleDisplayName);
        } else if (data.responsibleFirstName !== undefined) {
          adminUpdate.display_name = toTitleCase(data.responsibleFirstName);
        }

        if (Object.keys(adminUpdate).length > 0) {
          await prisma.admin.update({
            where: { id: owner.id },
            data: adminUpdate,
          });
        }
      }
    } catch (syncErr) {
      console.error("[SettingsService.updateSettings] Falha ao sincronizar admin owner:", syncErr);
    }

    return await prisma.settings.upsert({
      where: { organization_id: organizationId },
      update: updateData,
      create: {
        organization_id: organizationId,
        company_name:
          toTitleCase(data.companyName) ||
          existingSettings?.organization.name ||
          "Minha Empresa",
        responsible_name: updateData.responsible_name || data.responsibleName || "",
        responsible_first_name: updateData.responsible_first_name || "",
        responsible_last_name: updateData.responsible_last_name || "",
        responsible_display_name: updateData.responsible_display_name || "",
        document: data.document || "",
        phone_landline: data.contactPhone || "",
        phone_whatsapp: data.whatsapp || "",
        opening_time: data.openingTime || "08:00",
        closing_time: data.closingTime || "19:00",
        auto_confirm_appointments: data.autoConfirmAppointments ?? true,
        schedule_generation_type: data.scheduleGenerationType || "automatic",
        allow_over_limit_appointments: data.allowOverLimitAppointments ?? false,
        default_schedule_view: data.defaultScheduleView || "day",
        auto_no_show_mode: data.autoNoShowMode || "off",
        auto_complete_on_checkin: data.autoCompleteOnCheckin ?? true,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // AUTOATENDIMENTO (Regras e Horários)
  // ---------------------------------------------------------------------------

  /**
   * Busca as regras, horários de expediente e exceções do autoatendimento.
   */
  static async getSelfServiceSettings(organizationId: string) {
    const prisma = getTenantPrisma(organizationId);

    const [settings, scheduleRules] = await Promise.all([
      prisma.settings.findUnique({
        where: { organization_id: organizationId },
        select: { 
          terms_of_use: true, 
          clinic_terms_of_use: true,
          future_booking_limit_days: true,
          opening_time: true,
          closing_time: true,
          schedule_generation_type: true,
          booking_theme: true,
          booking_primary_color: true,
          allow_over_limit_appointments: true,
          require_prepayment: true,
          pix_payment_type: true,
          pix_key: true,
          payment_instructions: true,
          mp_user_id: true,
          mp_access_token: true,
          show_packages: true,
          show_most_booked: true,
          show_team: true,
          show_team_likes: true,
          package_validity_mode: true,
          min_advance_booking_minutes: true,
          max_concurrent_client_appointments: true,
          client_cancel_reschedule_hours: true,
          allow_client_reschedule: true,
          auto_complete_after_end: true,
          allow_no_preference_professional: true,
          allow_multiple_services: true,
          show_birth_date_on_booking: true,
          require_birth_date_on_booking: true,
          show_whatsapp_after_booking: true,
          show_whatsapp_pix_receipt: true,
          pix_expiration_minutes: true,
          post_booking_message: true,
          cancellation_policy: true,
          custom_booking_fields: true,
        } as any,
      }),
      prisma.scheduleRule.findMany({
        where: { organization_id: organizationId },
        include: {
          working_hours: { orderBy: { day_of_week: "asc" } },
          schedule_exceptions: { orderBy: { date: "asc" } }
        },
        orderBy: { is_default: "desc" },
      }),
    ]);

    return {
      termsOfUse: settings?.terms_of_use || "",
      clinicTermsOfUse: settings?.clinic_terms_of_use || "",
      futureBookingLimitDays: settings?.future_booking_limit_days ?? 30,
      openingTime: settings?.opening_time || "08:00",
      closingTime: settings?.closing_time || "19:00",
      scheduleGenerationType: settings?.schedule_generation_type || "fixed_30",
      packageValidityMode: settings?.package_validity_mode || "ACQUISITION",
      bookingTheme: settings?.booking_theme || "light",
      bookingPrimaryColor: settings?.booking_primary_color || "#0f172a",
      allowOverLimitAppointments: settings?.allow_over_limit_appointments ?? false,
      requirePrepayment: settings?.require_prepayment ?? true,
      pixPaymentType: (settings as any)?.pix_payment_type || "MANUAL",
      mercadoPagoConnected: !!((settings as any)?.mp_access_token),
      pixKey: settings?.pix_key || "",
      paymentInstructions: settings?.payment_instructions || "",
      showPackages: settings?.show_packages ?? true,
      showMostBooked: settings?.show_most_booked ?? true,
      showTeam: settings?.show_team ?? true,
      showTeamLikes: settings?.show_team_likes ?? true,
      minAdvanceBookingMinutes: (settings as any)?.min_advance_booking_minutes ?? 30,
      maxConcurrentClientAppointments: (settings as any)?.max_concurrent_client_appointments ?? 3,
      clientCancelRescheduleHours: (settings as any)?.client_cancel_reschedule_hours ?? 2,
      allowClientReschedule: (settings as any)?.allow_client_reschedule ?? true,
      autoCompleteAfterEnd: (settings as any)?.auto_complete_after_end ?? false,
      allowNoPreferenceProfessional: (settings as any)?.allow_no_preference_professional ?? true,
      allowMultipleServices: (settings as any)?.allow_multiple_services ?? false,
      showBirthDateOnBooking: (settings as any)?.show_birth_date_on_booking ?? false,
      requireBirthDateOnBooking: (settings as any)?.require_birth_date_on_booking ?? false,
      showWhatsappAfterBooking: (settings as any)?.show_whatsapp_after_booking ?? true,
      showWhatsappPixReceipt: (settings as any)?.show_whatsapp_pix_receipt ?? true,
      pixExpirationMinutes: (settings as any)?.pix_expiration_minutes ?? 20,
      postBookingMessage: (settings as any)?.post_booking_message || "",
      cancellationPolicy: (settings as any)?.cancellation_policy || "",
      customBookingFields: normalizeCustomBookingFields((settings as any)?.custom_booking_fields),

      scheduleRules: scheduleRules.map((rule) => ({
        id: rule.id,
        name: rule.name,
        isDefault: rule.is_default,
        schedule: rule.working_hours.map((s) => ({
          dayOfWeek: s.day_of_week,
          isOpen: s.is_open,
          openTime: s.open_time || "",
          closeTime: s.close_time || "",
          breakStart: s.break_start || "",
          breakEnd: s.break_end || "",
          breakReason: s.break_reason || "",
          breakVisibleToClient: s.break_visible_to_client,
        })),
        exceptions: rule.schedule_exceptions.map((e) => ({
          date: e.date,
          isOpen: e.is_open,
          openTime: e.open_time || "",
          closeTime: e.close_time || "",
          breakStart: e.break_start || "",
          breakEnd: e.break_end || "",
          breakReason: e.break_reason || "",
          breakVisibleToClient: e.break_visible_to_client,
        })),
      })),
    };
  }

  static async updateSelfServiceSettings(organizationId: string, data: any) {
    const prisma = getTenantPrisma(organizationId);

    return await prisma.$transaction(async (tx) => {
      // 1. Atualizar Configurações no Settings
      const hasAnyField =
        data.termsOfUse !== undefined ||
        data.clinicTermsOfUse !== undefined ||
        data.futureBookingLimitDays !== undefined ||
        data.openingTime !== undefined ||
        data.closingTime !== undefined ||
        data.scheduleGenerationType !== undefined ||
        data.bookingTheme !== undefined ||
        data.bookingPrimaryColor !== undefined ||
        data.allowOverLimitAppointments !== undefined ||
        data.requirePrepayment !== undefined ||
        data.pixPaymentType !== undefined ||
        data.pixKey !== undefined ||
        data.paymentInstructions !== undefined ||
        data.showPackages !== undefined ||
        data.showMostBooked !== undefined ||
        data.showTeam !== undefined ||
        data.showTeamLikes !== undefined ||
        data.packageValidityMode !== undefined ||
        data.minAdvanceBookingMinutes !== undefined ||
        data.maxConcurrentClientAppointments !== undefined ||
        data.clientCancelRescheduleHours !== undefined ||
        data.allowClientReschedule !== undefined ||
        data.autoCompleteAfterEnd !== undefined ||
        data.allowNoPreferenceProfessional !== undefined ||
        data.allowMultipleServices !== undefined ||
        data.showBirthDateOnBooking !== undefined ||
        data.requireBirthDateOnBooking !== undefined ||
        data.showWhatsappAfterBooking !== undefined ||
        data.showWhatsappPixReceipt !== undefined ||
        data.pixExpirationMinutes !== undefined ||
        data.postBookingMessage !== undefined ||
        data.cancellationPolicy !== undefined ||
        data.customBookingFields !== undefined;

      if (hasAnyField) {
        const updateData: any = {};
        if (data.termsOfUse !== undefined) updateData.terms_of_use = data.termsOfUse;
        if (data.clinicTermsOfUse !== undefined) updateData.clinic_terms_of_use = data.clinicTermsOfUse;
        if (data.futureBookingLimitDays !== undefined) updateData.future_booking_limit_days = data.futureBookingLimitDays;
        if (data.openingTime !== undefined) updateData.opening_time = data.openingTime;
        if (data.closingTime !== undefined) updateData.closing_time = data.closingTime;
        if (data.scheduleGenerationType !== undefined) updateData.schedule_generation_type = data.scheduleGenerationType;
        if (data.packageValidityMode !== undefined) updateData.package_validity_mode = data.packageValidityMode;
        
        if (data.bookingTheme !== undefined) updateData.booking_theme = data.bookingTheme;
        if (data.bookingPrimaryColor !== undefined) updateData.booking_primary_color = data.bookingPrimaryColor;
        if (data.allowOverLimitAppointments !== undefined) updateData.allow_over_limit_appointments = data.allowOverLimitAppointments;
        if (data.requirePrepayment !== undefined) updateData.require_prepayment = data.requirePrepayment;
        if (data.pixPaymentType !== undefined) updateData.pix_payment_type = data.pixPaymentType;
        if (data.pixKey !== undefined) updateData.pix_key = data.pixKey;
        if (data.paymentInstructions !== undefined) updateData.payment_instructions = data.paymentInstructions;
        if (data.showPackages !== undefined) updateData.show_packages = data.showPackages;
        if (data.showMostBooked !== undefined) updateData.show_most_booked = data.showMostBooked;
        if (data.showTeam !== undefined) updateData.show_team = data.showTeam;
        if (data.showTeamLikes !== undefined) updateData.show_team_likes = data.showTeamLikes;
        if (data.minAdvanceBookingMinutes !== undefined) {
          updateData.min_advance_booking_minutes = Math.max(0, Number(data.minAdvanceBookingMinutes) || 0);
        }
        if (data.maxConcurrentClientAppointments !== undefined) {
          updateData.max_concurrent_client_appointments = Math.max(0, Number(data.maxConcurrentClientAppointments) || 0);
        }
        if (data.clientCancelRescheduleHours !== undefined) {
          updateData.client_cancel_reschedule_hours = Number(data.clientCancelRescheduleHours);
        }
        if (data.allowClientReschedule !== undefined) {
          updateData.allow_client_reschedule = Boolean(data.allowClientReschedule);
        }
        if (data.autoCompleteAfterEnd !== undefined) {
          updateData.auto_complete_after_end = Boolean(data.autoCompleteAfterEnd);
        }
        if (data.allowNoPreferenceProfessional !== undefined) {
          updateData.allow_no_preference_professional = Boolean(data.allowNoPreferenceProfessional);
        }
        if (data.allowMultipleServices !== undefined) {
          updateData.allow_multiple_services = Boolean(data.allowMultipleServices);
        }
        if (data.showBirthDateOnBooking !== undefined) {
          updateData.show_birth_date_on_booking = Boolean(data.showBirthDateOnBooking);
        }
        if (data.requireBirthDateOnBooking !== undefined) {
          updateData.require_birth_date_on_booking = Boolean(data.requireBirthDateOnBooking);
        }
        if (data.showWhatsappAfterBooking !== undefined) {
          updateData.show_whatsapp_after_booking = Boolean(data.showWhatsappAfterBooking);
        }
        if (data.showWhatsappPixReceipt !== undefined) {
          updateData.show_whatsapp_pix_receipt = Boolean(data.showWhatsappPixReceipt);
        }
        if (data.pixExpirationMinutes !== undefined) {
          updateData.pix_expiration_minutes = Math.max(5, Math.min(120, Number(data.pixExpirationMinutes) || 20));
        }
        if (data.postBookingMessage !== undefined) {
          updateData.post_booking_message = sanitizeBookingHtml(data.postBookingMessage);
        }
        if (data.cancellationPolicy !== undefined) {
          updateData.cancellation_policy = data.cancellationPolicy;
        }
        if (data.customBookingFields !== undefined) {
          updateData.custom_booking_fields = normalizeCustomBookingFields(data.customBookingFields);
        }

        await tx.settings.update({
          where: { organization_id: organizationId },
          data: updateData,
        });
      }
    });
  }


  // ---------------------------------------------------------------------------
  // GERENCIAMENTO DE REGRAS DE HORÁRIOS
  // ---------------------------------------------------------------------------

  static async createScheduleRule(organizationId: string, name: string, isDefault: boolean) {
    const prisma = getTenantPrisma(organizationId);
    
    // Se for default, remove o default das outras
    if (isDefault) {
      await prisma.scheduleRule.updateMany({
        where: { organization_id: organizationId, is_default: true },
        data: { is_default: false },
      });
    }

    return await prisma.scheduleRule.create({
      data: {
        organization_id: organizationId,
        name,
        is_default: isDefault,
        // Cria grade vazia 7 dias
        working_hours: {
          create: Array.from({ length: 7 }).map((_, i) => ({
            organization_id: organizationId,
            day_of_week: i,
            is_open: i >= 1 && i <= 5, // Seg a Sex aberto
            open_time: "08:00",
            close_time: "18:00",
          })),
        },
      },
    });
  }

  static async updateScheduleRule(
    organizationId: string, 
    ruleId: string, 
    data: any
  ) {
    const prisma = getTenantPrisma(organizationId);

    return await prisma.$transaction(async (tx) => {
      if (data.name !== undefined || data.isDefault !== undefined) {
        if (data.isDefault) {
          await tx.scheduleRule.updateMany({
            where: { organization_id: organizationId, is_default: true, id: { not: ruleId } },
            data: { is_default: false },
          });
        }
        await tx.scheduleRule.update({
          where: { id: ruleId, organization_id: organizationId },
          data: {
            name: data.name,
            is_default: data.isDefault,
          },
        });
      }

      // Substituir grade semanal da regra
      if (data.schedule && Array.isArray(data.schedule)) {
        await tx.workingHour.deleteMany({
          where: { organization_id: organizationId, schedule_rule_id: ruleId },
        });

        await tx.workingHour.createMany({
          data: data.schedule.map((s: any) => ({
            organization_id: organizationId,
            schedule_rule_id: ruleId,
            day_of_week: s.dayOfWeek,
            is_open: s.isOpen,
            open_time: s.openTime || null,
            close_time: s.closeTime || null,
            break_start: s.breakStart || null,
            break_end: s.breakEnd || null,
            break_reason: s.breakReason || null,
            break_visible_to_client: s.breakVisibleToClient ?? false,
          })),
        });
      }

      // Substituir exceções
      if (data.exceptions && Array.isArray(data.exceptions)) {
        await tx.scheduleException.deleteMany({
          where: { organization_id: organizationId, schedule_rule_id: ruleId },
        });

        if (data.exceptions.length > 0) {
          await tx.scheduleException.createMany({
            data: data.exceptions.map((e: any) => ({
              organization_id: organizationId,
              schedule_rule_id: ruleId,
              date: e.date,
              is_open: e.isOpen,
              open_time: e.openTime || null,
              close_time: e.closeTime || null,
              break_start: e.breakStart || null,
              break_end: e.breakEnd || null,
              break_reason: e.breakReason || null,
              break_visible_to_client: e.breakVisibleToClient ?? false,
            })),
          });
        }
      }
    });
  }

  static async deleteScheduleRule(organizationId: string, ruleId: string) {
    const prisma = getTenantPrisma(organizationId);
    
    // Verifica se é a default
    const rule = await prisma.scheduleRule.findUnique({
      where: { id: ruleId, organization_id: organizationId },
    });
    
    if (rule?.is_default) {
      throw new Error("Não é possível excluir a regra de horário padrão.");
    }
    
    return await prisma.scheduleRule.delete({
      where: { id: ruleId, organization_id: organizationId },
    });
  }
}
