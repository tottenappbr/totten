"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { TotemService } from "@/lib/server/services/totem/totem.service";
import { getOrganizationEntitlements } from "@/lib/server/services/subscription/entitlements";
import { runAppointmentLifecycleChecks } from "@/lib/server/services/appointments/appointment-lifecycle.service";
import { getAvailableTimesAndProfessionals } from "./availability";
import { getClientLoyaltyInfo } from "./loyalty";
import { triggerAppointmentWhatsAppEvent } from "@/lib/server/integrations/whatsapp/automation-service";

export async function getClientHistoryByPhone(slug: string, phone: string) {
  try {
    const valorLimpo = phone.replace(/\D/g, "");

    const org = await prisma.organization.findUnique({
      where: { slug }
    });

    if (!org) {
      return { success: false, error: "Organização não encontrada" };
    }

    const entitlements = await getOrganizationEntitlements(org.id);
    if (entitlements.isBlocked) {
      return { success: false, error: "Esta página está temporariamente indisponível." };
    }

    let phoneFormatado = phone;
    if (valorLimpo.length === 11) {
      phoneFormatado = `(${valorLimpo.slice(0, 2)}) ${valorLimpo.slice(2, 7)}-${valorLimpo.slice(7)}`;
    } else if (valorLimpo.length === 10) {
      phoneFormatado = `(${valorLimpo.slice(0, 2)}) ${valorLimpo.slice(2, 6)}-${valorLimpo.slice(6)}`;
    }

    const phoneCandidates = Array.from(
      new Set([
        phone.trim(),
        valorLimpo,
        phoneFormatado,
        `+55${valorLimpo}`,
        `+55 ${phoneFormatado}`,
      ]),
    );

    const client = await prisma.client.findFirst({
      where: {
        organization_id: org.id,
        phone_whatsapp: { in: phoneCandidates }
      }
    });

    if (!client) {
      return { success: false, error: "Cliente não encontrado" };
    }

    const history = await TotemService.getClientHistory(client.id, slug);
    return { success: true, data: history, clientName: client.name };
  } catch (error: any) {
    console.error("Erro ao buscar histórico público:", error);
    return { success: false, error: "Erro ao buscar histórico" };
  }
}

export async function getClientHistoryById(slug: string, clientId: string) {
  try {
    const org = await prisma.organization.findUnique({
      where: { slug }
    });

    if (!org) {
      return { success: false, error: "Organização não encontrada" };
    }

    const entitlements = await getOrganizationEntitlements(org.id);
    if (entitlements.isBlocked) {
      return { success: false, error: "Esta página está temporariamente indisponível." };
    }

    await runAppointmentLifecycleChecks(org.id).catch((err) =>
      console.error("[getClientDashboardData] Erro no lifecycle:", err)
    );

    const client = await prisma.client.findFirst({
      where: {
        id: clientId,
        organization_id: org.id
      }
    });

    if (!client) {
      return { success: false, error: "Cliente não encontrado" };
    }

    const history = await TotemService.getClientHistory(client.id, slug);
    return { success: true, data: history, clientName: client.name };
  } catch (error: any) {
    console.error("Erro ao buscar histórico por id:", error);
    return { success: false, error: "Erro ao buscar histórico" };
  }
}

export async function getClientDashboardData(slug: string, clientId: string) {
  try {
    const org = await prisma.organization.findUnique({
      where: { slug },
      include: { settings: true, link_bio: true }
    });

    if (!org) {
      return { success: false, error: "Organização não encontrada" };
    }

    const entitlements = await getOrganizationEntitlements(org.id);
    if (entitlements.isBlocked) {
      return { success: false, error: "Esta página está temporariamente indisponível." };
    }

    await runAppointmentLifecycleChecks(org.id).catch((err) =>
      console.error("[getClientDashboardData] Erro no lifecycle:", err)
    );

    const client = await prisma.client.findFirst({
      where: {
        id: clientId,
        organization_id: org.id
      },
      include: {
        ClientVoucher: { orderBy: { created_at: "desc" } },
        appointments: {
          include: {
            service: { select: { name: true } },
            professional: { select: { display_name: true } },
            package: { select: { name: true } }
          },
          orderBy: { date_time: "asc" }
        },
        packages: {
          include: {
            appointments: {
              include: {
                service: { select: { name: true } },
                professional: { select: { display_name: true } }
              },
              orderBy: { date_time: "asc" }
            }
          },
          orderBy: { created_at: "desc" }
        }
      }
    });

    if (!client) {
      return { success: false, error: "Cliente não encontrado" };
    }

    const now = new Date();

    // Todos os appointments soltos
    const standaloneAppointments = client.appointments.filter((a: any) => !a.package_id);
    // Appointments dentro dos pacotes
    const packageAppointments = client.packages.flatMap((pkg: any) =>
      pkg.appointments.map((a: any) => ({ ...a, package: { name: pkg.name } }))
    );

    const allAppointments = [...standaloneAppointments, ...packageAppointments];

    // Upcoming: date >= now AND status NOT IN (REALIZADO, CANCELADO)
    const upcoming = allAppointments.filter((app: any) => {
      const isFuture = new Date(app.date_time) >= now;
      const isNotDone = app.status !== "REALIZADO" && app.status !== "CANCELADO";
      return isFuture && isNotDone;
    }).sort((a: any, b: any) => new Date(a.date_time).getTime() - new Date(b.date_time).getTime());

    // Histórico: pacotes
    const historyPackages = client.packages;
    // Histórico: agendamentos soltos (que já passaram ou foram cancelados/realizados)
    const historyStandalone = standaloneAppointments.filter((app: any) => {
      const isPast = new Date(app.date_time) < now;
      const isDone = app.status === "REALIZADO" || app.status === "CANCELADO";
      return isPast || isDone;
    }).sort((a: any, b: any) => new Date(b.date_time).getTime() - new Date(a.date_time).getTime());

    // Config do whatsapp
    let clinicPhone = null;
    const orgSettings = Array.isArray(org.settings) ? org.settings[0] : org.settings;
    if (orgSettings) {
      clinicPhone = orgSettings.phone_whatsapp || orgSettings.phone_landline || null;
    }

    const loyaltyInfo = entitlements.hasLoyalty
      ? await getClientLoyaltyInfo(client.id)
      : null;

    // Histórico de compras do cliente (apenas RECEITAS associadas a ele)
    const clientTransactions = await prisma.transaction.findMany({
      where: {
        client_id: client.id,
        organization_id: org.id,
        type: "RECEITA",
      },
      include: {
        payment_method: {
          select: {
            name: true,
          },
        },
        package: {
          select: {
            name: true,
          },
        },
        appointment: {
          select: {
            service: {
              select: {
                name: true,
              },
            },
          },
        },
      },
      orderBy: {
        date: "desc",
      },
    });

    let totalSpent = 0;
    let pendingPurchasesAmount = 0;
    let paidPurchasesCount = 0;

    const purchases = clientTransactions.map((tx: any) => {
      let numAmount = Number(tx.amount);
      const isPaid = tx.status === "PAGO";
      const isPending = tx.status === "PENDENTE" || tx.status === "ATRASADO";

      let rawDesc = tx.description || "";

      // 1. Recompor o valor bruto pago pelo cliente caso taxa de operadora tenha sido abatida
      const taxMatch = rawDesc.match(/\(Taxa abatida:\s*R\$\s*([\d,.]+)\)/i);
      if (taxMatch) {
        const feeStr = taxMatch[1].replace(/\./g, "").replace(",", ".");
        const feeVal = parseFloat(feeStr);
        if (!isNaN(feeVal) && feeVal > 0) {
          numAmount = Number((numAmount + feeVal).toFixed(2));
        }
        rawDesc = rawDesc.replace(taxMatch[0], "").trim();
      }

      // 2. Extrair título limpo e amigável (sem detalhes administrativos/taxas internas)
      let cleanTitle = "";
      if (tx.package?.name) {
        cleanTitle = tx.package.name;
      } else if (tx.appointment?.service?.name) {
        cleanTitle = tx.appointment.service.name;
      } else {
        // Remove menções residuais a taxas
        rawDesc = rawDesc.replace(/\(Taxa[^)]*\)/gi, "");
        rawDesc = rawDesc.replace(/\(Totem(?:\s*-\s*Agend:[^)]+)?\)/gi, "");
        rawDesc = rawDesc.replace(/\(Baixa Manual\)/gi, "");
        rawDesc = rawDesc.replace(/\(Sessão\)/gi, "");
        rawDesc = rawDesc.replace(/\(Check-in Rápido\)/gi, "");

        // Remove o próprio nome do cliente se estiver entre parênteses
        if (client.name) {
          const escaped = client.name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          rawDesc = rawDesc.replace(new RegExp(`\\s*\\(\\s*${escaped}\\s*\\)\\s*`, "gi"), " ");
        }
        rawDesc = rawDesc.replace(/\(\s*[A-ZÀ-Ú\s]{3,}\s*\)/g, " ");

        // Remove prefixos administrativos
        rawDesc = rawDesc.replace(/^Venda de Pacote:\s*/i, "");
        rawDesc = rawDesc.replace(/^Pacote:\s*/i, "");
        rawDesc = rawDesc.replace(/^Parcela Pacote:\s*/i, "");
        rawDesc = rawDesc.replace(/^Serviço Realizado\s*\/\s*Pago Antecipado:\s*/i, "");
        rawDesc = rawDesc.replace(/^Serviço Realizado:\s*/i, "");
        rawDesc = rawDesc.replace(/^Serviço:\s*/i, "");
        rawDesc = rawDesc.replace(/^Receita:\s*/i, "");

        rawDesc = rawDesc.replace(/\s{2,}/g, " ").trim();
        rawDesc = rawDesc.replace(/^-\s*|\s*-\s*$/g, "").trim();

        cleanTitle = rawDesc || (tx.package_id ? "Pacote" : tx.appointment_id ? "Atendimento" : "Pagamento");
      }

      if (isPaid) {
        totalSpent += numAmount;
        paidPurchasesCount++;
      } else if (isPending) {
        pendingPurchasesAmount += numAmount;
      }

      return {
        id: tx.id,
        date: tx.date.toISOString(),
        description: cleanTitle,
        amount: numAmount,
        type: tx.package_id ? "PACKAGE" : tx.appointment_id ? "APPOINTMENT" : "OTHER",
        status: tx.status,
        paymentMethodName: tx.payment_method?.name || null,
        installment: tx.installment || null,
      };
    });

    const purchasesSummary = {
      totalSpent,
      totalPurchases: paidPurchasesCount,
      pendingPurchasesAmount,
    };

    const payload = {
      success: true,
      client: {
        id: client.id,
        name: client.name,
        cpf: client.cpf,
        phone: client.phone_whatsapp,
      },
      upcoming,
      historyPackages,
      historyStandalone,
      historyVouchers: client.ClientVoucher || [],
      purchases,
      purchasesSummary,
      clinicName: org.name,
      clinicPhone,
      loyaltyInfo,
      customPageActive: entitlements.hasSelfService,
      bookingRules: {
        clientCancelRescheduleHours: (org.settings as any)?.client_cancel_reschedule_hours ?? 2,
        allowClientReschedule: (org.settings as any)?.allow_client_reschedule ?? true,
        cancellationPolicy: (org.settings as any)?.cancellation_policy || "",
        futureBookingLimitDays: org.settings?.future_booking_limit_days ?? 30,
      },
    };

    return JSON.parse(JSON.stringify(payload));
  } catch (error: any) {
    console.error("Erro ao buscar dashboard do cliente:", error);
    return { success: false, error: "Erro ao buscar dashboard" };
  }
}

export async function cancelPendingAppointment(slug: string, clientId: string, appointmentId: string) {
  try {
    const org = await prisma.organization.findUnique({
      where: { slug },
      include: { settings: true },
    });

    if (!org) {
      return { success: false, error: "Organização não encontrada" };
    }

    const entitlements = await getOrganizationEntitlements(org.id);
    if (entitlements.isBlocked) {
      return { success: false, error: "Esta página está temporariamente indisponível." };
    }

    const appt = await prisma.appointment.findFirst({
      where: {
        id: appointmentId,
        client_id: clientId,
        organization_id: org.id
      }
    });

    if (!appt) {
      return { success: false, error: "Agendamento não encontrado" };
    }

    const allowedStatuses = new Set(["PENDENTE", "SOLICITADO", "CONFIRMADO"]);
    if (!allowedStatuses.has(appt.status)) {
      return { success: false, error: "Este agendamento não pode mais ser cancelado por aqui." };
    }

    const limitHours = (org.settings as any)?.client_cancel_reschedule_hours ?? 2;
    if (limitHours < 0) {
      return {
        success: false,
        error: "O cancelamento online está desabilitado por este estabelecimento. Entre em contato pelo WhatsApp.",
      };
    }

    if (limitHours > 0) {
      const hoursUntilAppointment = (new Date(appt.date_time).getTime() - Date.now()) / 3600000;
      if (hoursUntilAppointment < limitHours) {
        return {
          success: false,
          error: `O cancelamento online deve ser feito com pelo menos ${limitHours} hora(s) de antecedência.`,
        };
      }
    }

    const currentObs = appt.observations ? `${appt.observations} | ` : "";
    await prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        status: "CANCELADO",
        observations: `${currentObs}[Cancelado pelo cliente via Área do Cliente]`,
      },
    });

    await Promise.allSettled([
      triggerAppointmentWhatsAppEvent({
        organizationId: org.id,
        appointmentId,
        event: "client_cancelled",
      }),
      triggerAppointmentWhatsAppEvent({
        organizationId: org.id,
        appointmentId,
        event: "pro_cancelled",
      }),
    ]);

    revalidatePath("/admin/agenda");
    revalidatePath(`/${slug}/cliente`);
    return { success: true };
  } catch (error: any) {
    console.error("Erro ao cancelar agendamento:", error);
    return { success: false, error: "Erro ao cancelar agendamento" };
  }
}

export async function rescheduleClientAppointment(
  slug: string,
  clientId: string,
  appointmentId: string,
  newDateStr: string,
  newTimeStr: string
) {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDateStr) || !/^\d{2}:\d{2}$/.test(newTimeStr)) {
      return { success: false, error: "Data ou horário inválido." };
    }

    const org = await prisma.organization.findUnique({
      where: { slug },
      include: { settings: true },
    });

    if (!org) {
      return { success: false, error: "Organização não encontrada" };
    }

    const entitlements = await getOrganizationEntitlements(org.id);
    if (entitlements.isBlocked) {
      return { success: false, error: "Esta página está temporariamente indisponível." };
    }

    const allowReschedule = (org.settings as any)?.allow_client_reschedule ?? true;
    if (!allowReschedule) {
      return {
        success: false,
        error: "A remarcação online está desabilitada por este estabelecimento. Entre em contato pelo WhatsApp.",
      };
    }

    const limitHours = (org.settings as any)?.client_cancel_reschedule_hours ?? 2;
    if (limitHours < 0) {
      return {
        success: false,
        error: "A remarcação online está desabilitada por este estabelecimento. Entre em contato pelo WhatsApp.",
      };
    }

    const appt = await prisma.appointment.findFirst({
      where: {
        id: appointmentId,
        client_id: clientId,
        organization_id: org.id,
      },
    });

    if (!appt) {
      return { success: false, error: "Agendamento não encontrado" };
    }

    const allowedStatuses = new Set(["PENDENTE", "SOLICITADO", "CONFIRMADO"]);
    if (!allowedStatuses.has(appt.status)) {
      return { success: false, error: "Este agendamento não pode mais ser remarcado por aqui." };
    }

    if (limitHours > 0) {
      const hoursUntilAppointment = (new Date(appt.date_time).getTime() - Date.now()) / 3600000;
      if (hoursUntilAppointment < limitHours) {
        return {
          success: false,
          error: `A remarcação online deve ser feita com pelo menos ${limitHours} hora(s) de antecedência.`,
        };
      }
    }

    const additionalServices = Array.isArray((appt as any).additional_services)
      ? ((appt as any).additional_services as Array<{ id?: string }>)
      : [];
    const additionalIds = additionalServices.map((item) => item?.id).filter((id): id is string => Boolean(id));
    const serviceIds = [appt.service_id, ...additionalIds];

    const availability = await getAvailableTimesAndProfessionals(
      slug,
      serviceIds,
      newDateStr,
      appointmentId
    );

    if (!availability.success || !availability.availableSlots) {
      return { success: false, error: availability.error || "Não foi possível consultar os horários." };
    }

    const prosAtSlot = availability.availableSlots[newTimeStr];
    if (!prosAtSlot || prosAtSlot.length === 0) {
      return { success: false, error: "Este horário não está mais disponível. Selecione outro horário." };
    }

    const samePro = prosAtSlot.find((p) => p.id === appt.professional_id);
    const nextProfessionalId = samePro ? samePro.id : prosAtSlot[0].id;
    const nextDateTime = new Date(`${newDateStr}T${newTimeStr}:00-03:00`);

    if (Number.isNaN(nextDateTime.getTime())) {
      return { success: false, error: "Data ou horário inválido." };
    }

    const currentObs = appt.observations ? `${appt.observations} | ` : "";
    await prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        date_time: nextDateTime,
        professional_id: nextProfessionalId,
        whatsapp_reminder_sent_at: null,
        observations: `${currentObs}[Remarcado pelo cliente via Área do Cliente]`,
      },
    });

    await Promise.allSettled([
      triggerAppointmentWhatsAppEvent({
        organizationId: org.id,
        appointmentId,
        event: "client_rescheduled",
      }),
      triggerAppointmentWhatsAppEvent({
        organizationId: org.id,
        appointmentId,
        event: "pro_rescheduled",
      }),
    ]);

    revalidatePath("/admin/agenda");
    revalidatePath(`/${slug}/cliente`);
    return { success: true };
  } catch (error: any) {
    console.error("Erro ao remarcar agendamento:", error);
    return { success: false, error: "Erro ao remarcar agendamento" };
  }
}
