"use server";

import { prisma } from "@/lib/prisma";
import { addMinutes, isBefore, isEqual, isAfter } from "date-fns";
import { getBrasiliaDayRange } from "@/lib/date-utils";
import { expirePendingPixAppointments } from "@/lib/server/services/appointments/appointment-lifecycle.service";

function parseTimeOnBrasiliaDate(dateStr: string, hhmm: string): Date {
  const cleanTime = hhmm.trim().slice(0, 5);
  return new Date(`${dateStr}T${cleanTime}:00-03:00`);
}

function formatHHmmBrasilia(d: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export async function getAvailableTimesAndProfessionals(
  organizationSlug: string,
  serviceIdOrIds: string | string[],
  dateStr: string, // "YYYY-MM-DD"
  excludeAppointmentId?: string,
) {
  try {
    const org = await prisma.organization.findUnique({
      where: { slug: organizationSlug },
      include: { settings: true },
    });

    if (!org) return { success: false, error: "Organização não encontrada" };

    // Garante que PIX expirado já devolva o horário antes do cálculo
    await expirePendingPixAppointments(org.id).catch(() => {});

    const requestedIds = (
      Array.isArray(serviceIdOrIds) ? serviceIdOrIds : [serviceIdOrIds]
    )
      .map((id) => id?.trim())
      .filter(Boolean);

    if (requestedIds.length === 0) {
      return { success: false, error: "Serviço não informado" };
    }

    const uniqueServiceIds = Array.from(new Set(requestedIds));
    const services = await prisma.service.findMany({
      where: {
        id: { in: uniqueServiceIds },
        organization_id: org.id,
        active: true,
      },
    });

    if (services.length !== uniqueServiceIds.length) {
      return { success: false, error: "Serviço não encontrado" };
    }

    const totalDuration = services.reduce(
      (sum, srv) => sum + (Number(srv.duration) || 60),
      0,
    );

    const { startOfDay: dayStart, endOfDay: dayEnd } = getBrasiliaDayRange(dateStr);
    const dateMid = new Date(`${dateStr}T12:00:00-03:00`);
    const dayOfWeek = dateMid.getUTCDay();

    // Busca profissionais ativos que têm uma schedule_rule
    const candidateProfessionals = await prisma.admin.findMany({
      where: {
        organizations: { some: { id: org.id } },
        active: true,
        schedule_rule_id: { not: null },
      },
      include: {
        services: { select: { id: true } },
        schedule_rule: {
          include: {
            working_hours: {
              where: { day_of_week: dayOfWeek },
            },
            schedule_exceptions: {
              where: { date: dateStr },
            },
          },
        },
        appointments: {
          where: {
            ...(excludeAppointmentId ? { id: { not: excludeAppointmentId } } : {}),
            date_time: {
              gte: dayStart,
              lte: dayEnd,
            },
            status: { notIn: ["CANCELADO"] },
          },
        },
      },
    });

    // Filtra profissionais habilitados para TODOS os serviços selecionados
    const professionals = candidateProfessionals.filter((pro) => {
      if (pro.role === "OWNER" && pro.services.length === 0) return true;
      const proServiceIds = new Set(pro.services.map((s) => s.id));
      return uniqueServiceIds.every((id) => proServiceIds.has(id));
    });

    const availableSlots: Record<string, any[]> = {};

    const baseOpening = org.settings?.opening_time || "08:00";
    const baseClosing = org.settings?.closing_time || "19:00";
    const allowOverLimit = org.settings?.allow_over_limit_appointments ?? false;
    const minAdvanceMinutes =
      (org.settings as any)?.min_advance_booking_minutes ?? 30;
    const allowNoPreference =
      (org.settings as any)?.allow_no_preference_professional ?? true;
    const genType = org.settings?.schedule_generation_type || "fixed_30";

    let interval = 30;
    if (genType === "automatic") {
      interval = totalDuration;
    } else if (genType.startsWith("fixed_")) {
      interval = parseInt(genType.replace("fixed_", ""), 10) || 30;
    }

    const slots: string[] = [];
    let cursor = parseTimeOnBrasiliaDate(dateStr, baseOpening);
    const globalEnd = parseTimeOnBrasiliaDate(dateStr, baseClosing);
    while (isBefore(cursor, globalEnd)) {
      slots.push(formatHHmmBrasilia(cursor));
      cursor = addMinutes(cursor, interval);
    }

    const minAllowedInstant = new Date(Date.now() + minAdvanceMinutes * 60000);

    for (const timeStr of slots) {
      const slotStart = parseTimeOnBrasiliaDate(dateStr, timeStr);
      const slotEnd = addMinutes(slotStart, totalDuration);

      // Antecedência mínima para agendar
      if (minAdvanceMinutes > 0 && isBefore(slotStart, minAllowedInstant)) {
        continue;
      }
      // Nunca mostrar horários no passado
      if (isBefore(slotStart, new Date())) {
        continue;
      }

      availableSlots[timeStr] = [];

      for (const pro of professionals) {
        if (!pro.schedule_rule) continue;

        const exception = pro.schedule_rule.schedule_exceptions[0];
        let isOpen = false;
        let openTime = "";
        let closeTime = "";
        let breakStart = "";
        let breakEnd = "";

        if (exception) {
          isOpen = exception.is_open;
          openTime = exception.open_time || "";
          closeTime = exception.close_time || "";
          breakStart = exception.break_start || "";
          breakEnd = exception.break_end || "";
        } else {
          const workingHour = pro.schedule_rule.working_hours[0];
          if (workingHour) {
            isOpen = workingHour.is_open;
            openTime = workingHour.open_time || "";
            closeTime = workingHour.close_time || "";
            breakStart = workingHour.break_start || "";
            breakEnd = workingHour.break_end || "";
          }
        }

        if (!isOpen || !openTime || !closeTime) continue;

        const proStart = parseTimeOnBrasiliaDate(dateStr, openTime);
        const proEnd = parseTimeOnBrasiliaDate(dateStr, closeTime);

        if (isBefore(slotStart, proStart)) continue;

        if (allowOverLimit) {
          if (isAfter(slotStart, proEnd) || isEqual(slotStart, proEnd)) continue;
        } else {
          if (isAfter(slotEnd, proEnd)) continue;
        }

        // Verifica conflito com intervalo (break)
        let conflictWithBreak = false;
        if (breakStart && breakEnd) {
          const bStart = parseTimeOnBrasiliaDate(dateStr, breakStart);
          const bEnd = parseTimeOnBrasiliaDate(dateStr, breakEnd);
          if (
            (isBefore(slotStart, bEnd) || isEqual(slotStart, bEnd)) &&
            (isAfter(slotEnd, bStart) || isEqual(slotEnd, bStart)) &&
            !isEqual(slotEnd, bStart) &&
            !isEqual(slotStart, bEnd)
          ) {
            conflictWithBreak = true;
          }
        }
        if (conflictWithBreak) continue;

        // Verifica conflito com agendamentos existentes
        let conflictWithAppointment = false;
        for (const appt of pro.appointments) {
          const apptStart = appt.date_time;
          const apptDuration = appt.snapshot_service_duration || 60;
          const apptEnd = addMinutes(apptStart, apptDuration);

          if (
            (isBefore(slotStart, apptEnd) || isEqual(slotStart, apptEnd)) &&
            (isAfter(slotEnd, apptStart) || isEqual(slotEnd, apptStart)) &&
            !isEqual(slotEnd, apptStart) &&
            !isEqual(slotStart, apptEnd)
          ) {
            conflictWithAppointment = true;
            break;
          }
        }
        if (conflictWithAppointment) continue;

        availableSlots[timeStr].push({
          id: pro.id,
          name: pro.display_name || "Profissional",
          image_url: pro.profile_image_url,
        });
      }

      if (availableSlots[timeStr].length === 0) {
        delete availableSlots[timeStr];
      }
    }

    return {
      success: true,
      availableSlots,
      allowNoPreference,
      totalDuration,
    };
  } catch (error) {
    console.error("Error in getAvailableTimesAndProfessionals:", error);
    return { success: false, error: "Erro ao calcular disponibilidade" };
  }
}
