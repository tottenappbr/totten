// lib/server/services/packages/package.service.ts (Schema atualizado com due_date)
import { getTenantPrisma, prisma as rootPrisma } from "@/lib/prisma";
import { PaymentMethod } from "@prisma/client";
import { triggerZibeeSyncByIds, deleteTransactionFromZibee } from "@/lib/server/integrations/zibee.service";
import { createSettledRevenueWithFee } from "@/lib/server/services/payments/settlement.service";
import { getOrganizationEntitlements } from "@/lib/server/services/subscription/entitlements";
import {
  addBrasiliaDays,
  addBrasiliaMonths,
  calculatePackageExpirationDate,
  calculateRemainingBrasiliaDays,
  getBrasiliaDayRange,
  isPackageExpired,
  formatBrasiliaDate,
} from "@/lib/date-utils";
import { notifyExpiredPackage } from "@/lib/server/services/packages/package-expiry-alerts.service";

export class PackageService {
  /**
   * Reverte um agendamento e devolve o saldo ao pacote, com todas as garantias contábeis:
   * 1. Auditoria detalhada na jornada do cliente (clientNote)
   * 2. Estorno de sessão no pacote (somente se REALIZADO)
   * 3. Devolução de insumos ao estoque e remoção de despesas de materiais
   * 4. Estorno de pontos do programa de fidelidade
   * 5. Soft delete do check-in (desvincula appointment_id para preservar histórico e evitar cascade do Postgres)
   * 6. Remoção de transações residuais e exclusão do agendamento da agenda
   */
  static async fixAppointment(
    appointmentId: string,
    organizationId: string,
    adminUser?: { id: string; name?: string }
  ) {
    const prisma = getTenantPrisma(organizationId);

    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId, organization_id: organizationId },
      include: {
        package: { include: { service: true } },
        service: {
          include: {
            stock_items: {
              include: { stock_item: true },
            },
          },
        },
        check_in: true,
        client: true,
      },
    });

    if (!appointment) {
      throw new Error("NOT_FOUND");
    }

    const txsToDelete = await prisma.transaction.findMany({
      where: { appointment_id: appointment.id, organization_id: organizationId },
      select: { id: true },
    });

    await prisma.$transaction(async (tx) => {
      const adminName = adminUser?.name || "Administrador";
      const wasRealizado = appointment.status === "REALIZADO";
      const serviceName =
        appointment.snapshot_service_name ||
        appointment.service?.name ||
        appointment.package?.snapshot_service_name ||
        appointment.package?.service?.name ||
        "Serviço";

      const displayDate = appointment.check_in?.date_time || appointment.date_time;
      const dateStr = new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(displayDate);

      // A. Auditoria Detalhada (Histórico de Ações e Jornada do Cliente)
      if (appointment.client_id) {
        const pacoteText =
          appointment.package_id && wasRealizado
            ? " (1 sessão estornada ao pacote)"
            : "";
        const statusLabel = wasRealizado
          ? "Atendimento realizado"
          : `Agendamento (${appointment.status})`;

        await tx.clientNote.create({
          data: {
            text: `Ação: ${statusLabel} de ${serviceName} do dia ${dateStr} foi removido por ${adminName}${pacoteText} e o agendamento correspondente foi removido da agenda.`,
            client_id: appointment.client_id,
            organization_id: organizationId,
            date: new Date(),
          },
        });
      }

      // B. Estorno do pacote (SOMENTE SE a sessão foi realmente consumida / REALIZADO)
      if (wasRealizado && appointment.package_id && appointment.package) {
        const isManuallyArchived =
          !appointment.package.active &&
          appointment.package.used_sessions < appointment.package.total_sessions;
        const finalActive = isManuallyArchived ? false : true;

        await tx.package.update({
          where: { id: appointment.package_id },
          data: {
            used_sessions: { decrement: 1 },
            active: finalActive,
          },
        });
      }

      // C. Desfaz estoque e financeiro (SÓ se houve movimentação de insumos ou baixa)
      const hasMovedStock = Boolean(
        appointment.check_in?.auto_processed ||
        (wasRealizado && (
          appointment.service?.track_stock ||
          (appointment.service?.material_cost && Number(appointment.service.material_cost) > 0)
        ))
      );

      if (hasMovedStock && appointment.service) {
        const service = appointment.service;

        if (service.track_stock && service.stock_items.length > 0) {
          for (const item of service.stock_items) {
            await tx.stockItem.update({
              where: { id: item.stock_item_id },
              data: { quantity: { increment: item.quantity_used } },
            });
          }
        }

        // Remove a(s) despesa(s) automáticas de insumos/materiais vinculadas a este agendamento
        await tx.transaction.deleteMany({
          where: { appointment_id: appointment.id, type: "DESPESA" },
        });
      }

      // D. Reverter pontos de fidelidade concedidos no atendimento (se aplicável)
      if (wasRealizado && appointment.client_id) {
        const loyaltySettings = await tx.loyaltySettings.findUnique({
          where: { organization_id: organizationId },
        });

        if (
          loyaltySettings?.is_active &&
          loyaltySettings?.check_in_active &&
          appointment.client_id
        ) {
          const clientCurrent = await tx.client.findUnique({
            where: { id: appointment.client_id },
            select: { loyalty_points: true, loyalty_enrolled_at: true },
          });
          const isEnrolled = loyaltySettings.scope === "global" || clientCurrent?.loyalty_enrolled_at !== null;
          if (isEnrolled && clientCurrent) {
            const newPoints = Math.max(
              (clientCurrent?.loyalty_points || 0) - loyaltySettings.check_in_points,
              0
            );
            await tx.client.update({
              where: { id: appointment.client_id },
              data: { loyalty_points: newPoints },
            });
          }
        }
      }

      // E. Soft delete do check-in associado (desvincula appointment_id para evitar cascade hard delete do Postgres)
      await tx.checkIn.updateMany({
        where: { appointment_id: appointment.id },
        data: {
          deleted_at: new Date(),
          deleted_by_admin_id: adminUser?.id || null,
          deleted_by_name: adminName,
          appointment_id: null,
        },
      });

      // F. Remoção completa do Agendamento da Agenda
      // Remove quaisquer transações residuais vinculadas ao appointment antes de deletá-lo
      await tx.transaction.deleteMany({
        where: { appointment_id: appointment.id },
      });

      await tx.appointment.delete({
        where: { id: appointment.id },
      });
    });

    for (const t of txsToDelete) {
      deleteTransactionFromZibee(t.id, organizationId);
    }

    return {
      success: true,
      clientId: appointment.client_id,
    };
  }

  /**
   * Cria um novo pacote de serviços para o cliente e gera as transações financeiras.
   */
  static async createPackage(organizationId: string, data: any) {
    const prisma = getTenantPrisma(organizationId);
    const {
      client_id,
      service_id,
      total_sessions,
      price,
      pay_upfront,
      payment_method,
      payment_method_id,
      generate_installments,
      installments_count,
      package_template_id,
      base_date,
    } = data;

    let finalPaymentMethodId = payment_method_id || null;
    let finalPaymentMethodEnum: PaymentMethod | null = null;

    if (payment_method) {
      if (Object.values(PaymentMethod).includes(payment_method as any)) {
        finalPaymentMethodEnum = payment_method as PaymentMethod;
      } else {
        finalPaymentMethodId = payment_method;
      }
    }

    if (finalPaymentMethodId && !finalPaymentMethodEnum) {
      const pmRecord = await prisma.organizationPaymentMethod.findUnique({
        where: { id: finalPaymentMethodId },
        select: { type: true },
      });
      if (pmRecord) {
        finalPaymentMethodEnum = pmRecord.type;
      }
    }

    // Validações de payload
    if (!client_id || !service_id || !total_sessions || price === undefined) {
      throw new Error("INVALID_DATA");
    }

    if (pay_upfront && !payment_method) {
      throw new Error("UPFRONT_PAYMENT_METHOD_REQUIRED");
    }

    if (!pay_upfront && generate_installments) {
      const count = Number(installments_count);
      if (!Number.isFinite(count) || count < 2 || count > 48) {
        throw new Error("INVALID_INSTALLMENTS_COUNT");
      }
    }

    // Validação de existência do cliente no tenant
    const client = await prisma.client.findUnique({
      where: { id: client_id, organization_id: organizationId },
    });

    if (!client) {
      throw new Error("CLIENT_NOT_FOUND");
    }

    // Validação de limite de pacotes ativos por cliente conforme o plano da clínica
    const entitlements = await getOrganizationEntitlements(organizationId);
    if (entitlements.maxActivePackagesPerClient !== null) {
      const existingActivePackages = await prisma.package.findMany({
        where: {
          client_id: client_id,
          organization_id: organizationId,
          active: true,
        },
        select: {
          id: true,
          used_sessions: true,
          total_sessions: true,
          expires_at: true,
        },
      });

      const now = new Date();
      const validActiveCount = existingActivePackages.filter(
        (p) =>
          p.used_sessions < p.total_sessions &&
          !isPackageExpired(p.expires_at, now),
      ).length;

      if (validActiveCount >= entitlements.maxActivePackagesPerClient) {
        throw new Error(
          `PACKAGE_LIMIT_REACHED:${entitlements.maxActivePackagesPerClient}`,
        );
      }
    }

    const service = await prisma.service.findUnique({
      where: { id: service_id, organization_id: organizationId },
    });

    if (!service) {
      throw new Error("SERVICE_NOT_FOUND");
    }

    let finalPackageName = service.name;
    let finalPrice = Number(price);
    let finalTotalSessions = Number(total_sessions);

    let expiresAt: Date | null = null;

    if (package_template_id) {
      const template = await prisma.packageTemplate.findUnique({
        where: {
          id: package_template_id,
          organization_id: organizationId,
        },
        select: { name: true, price: true, total_sessions: true, validity_days: true },
      });
      if (template) {
        finalPackageName = template.name;
        // BLOQUEIO DE SEGURANÇA: Sobrescreve valores do frontend com a regra do banco de dados
        finalPrice = Number(template.price);
        finalTotalSessions = template.total_sessions;

        if (template.validity_days) {
          const settings = await prisma.settings.findUnique({
            where: { organization_id: organizationId },
            select: { package_validity_mode: true },
          });

          if (!settings || settings.package_validity_mode === "ACQUISITION") {
            const startDate = base_date ? new Date(base_date) : new Date();
            expiresAt = calculatePackageExpirationDate(
              startDate,
              template.validity_days,
            );
          }
        }
      }
    }

    // Transação de criação do pacote e financeiro
    const createdTxIds: string[] = [];

    const result = await prisma.$transaction(async (tx) => {
      const novoPacote = await tx.package.create({
        data: {
          name: finalPackageName,
          total_sessions: finalTotalSessions,
          used_sessions: 0,
          price: finalPrice,
          client_id,
          service_id,
          organization_id: organizationId,
          active: true,
          package_template_id: package_template_id || null,
          expires_at: expiresAt,
          snapshot_service_name: service.name,
          snapshot_service_price: service.price,
          snapshot_service_duration: service.duration,
        },
      });

      // 2. GERAR RECEITA À VISTA (PADRONIZAÇÃO: VALOR BRUTO + PREVISÃO D+X + DESPESA DE TAXA)
      if (pay_upfront && (finalPaymentMethodEnum || finalPaymentMethodId) && finalPrice > 0) {
        const txDescription = `Venda de Pacote: ${service.name} (${client.name})`;

        const { createdTxIds: newTxIds } = await createSettledRevenueWithFee({
          tx,
          organizationId,
          grossAmount: finalPrice,
          description: txDescription,
          client_id: client.id,
          package_id: novoPacote.id,
          paymentMethodId: finalPaymentMethodId,
          paymentMethodEnum: finalPaymentMethodEnum,
          status: "PAGO",
        });

        createdTxIds.push(...newTxIds);
      }

      // 3. GERAR PARCELAS (CONTAS A RECEBER PENDENTE - PARCELAMENTO)
      else if (
        !pay_upfront &&
        generate_installments &&
        installments_count > 0 &&
        finalPrice > 0
      ) {
        const count = Number(installments_count);
        const standardAmount = Math.floor((finalPrice / count) * 100) / 100;
        const lastAmount = Number(
          (finalPrice - standardAmount * (count - 1)).toFixed(2)
        );
        const baseDate = new Date();

        for (let i = 0; i < count; i++) {
          const dueDate = addBrasiliaMonths(baseDate, i);
          const currentAmount = i === count - 1 ? lastAmount : standardAmount;

          const createdInstTx = await tx.transaction.create({
            data: {
              type: "RECEITA",
              description: `Pacote: ${service.name}`,
              amount: currentAmount,
              date: baseDate, // Data de competência da venda
              due_date: dueDate, // Data de vencimento da parcela
              status: "PENDENTE",
              installment: `${i + 1}/${count}`,
              organization_id: organizationId,
              client_id: client.id,
              package_id: novoPacote.id,
            },
          });
          createdTxIds.push(createdInstTx.id);
        }
      }

      // 4. VENDA A PRAZO / FIADO SIMPLES (1 COBRANÇA PENDENTE NO CONTAS A RECEBER)
      else if (!pay_upfront && finalPrice > 0) {
        const now = new Date();
        const createdPendingTx = await tx.transaction.create({
          data: {
            type: "RECEITA",
            description: `Pacote: ${service.name}`,
            amount: finalPrice,
            date: now, // Competência da venda
            due_date: now, // Vencimento original
            status: "PENDENTE",
            installment: "1/1",
            organization_id: organizationId,
            client_id: client.id,
            package_id: novoPacote.id,
          },
        });
        createdTxIds.push(createdPendingTx.id);
      }

      // 5. FIDELIDADE: PONTUAÇÃO POR COMPRA DE PACOTE (CASHBACK DE PONTOS)
      if (pay_upfront && finalPrice > 0) {
        const loyaltySettings = await tx.loyaltySettings.findUnique({
          where: { organization_id: organizationId },
        });

        if (
          loyaltySettings?.is_active &&
          loyaltySettings?.spend_points_active &&
          Number(loyaltySettings.spend_points_ratio || 0) > 0 &&
          (loyaltySettings.spend_points_amount || 0) > 0
        ) {
          const clientCurrent = await tx.client.findUnique({
            where: { id: client.id },
            select: { loyalty_points: true, loyalty_enrolled_at: true, name: true },
          });

          const isEnrolled = loyaltySettings.scope === "global" || clientCurrent?.loyalty_enrolled_at !== null;

          if (isEnrolled && clientCurrent) {
            const ratio = Number(loyaltySettings.spend_points_ratio);
            const amountPerRatio = loyaltySettings.spend_points_amount || 1;
            const spendPoints = Math.floor((finalPrice / ratio) * amountPerRatio);

            if (spendPoints > 0) {
              const newPoints = Math.min(
                (clientCurrent.loyalty_points || 0) + spendPoints,
                loyaltySettings.max_points,
              );
              await tx.client.update({
                where: { id: client.id },
                data: { loyalty_points: newPoints, last_loyalty_activity_at: new Date() },
              });

              const diff = newPoints - (clientCurrent.loyalty_points || 0);
              if (diff > 0) {
                await tx.loyaltyTransaction.create({
                  data: {
                    organization_id: organizationId,
                    client_id: client.id,
                    client_name: clientCurrent.name,
                    type: "PACKAGE_PURCHASE",
                    points: diff,
                    balance_after: newPoints,
                    description: `Compra de Pacote: ${finalPackageName} (+${diff} pts por R$ ${finalPrice.toFixed(2)})`,
                    package_id: novoPacote.id,
                    created_by_name: "Gestão de Pacotes",
                  },
                });
              }
            }
          }
        }
      }

      return novoPacote;
    });

    if (createdTxIds.length > 0) {
      triggerZibeeSyncByIds(createdTxIds, organizationId).catch(console.error);
    }

    return result;
  }

  /**
   * Ativa a validade de um pacote no modo FIRST_BOOKING caso ainda não possua expires_at.
   * Seguro para chamar em criação de agendamento, baixa manual, conclusão na agenda e Totem.
   */
  static async activateFirstBookingExpirationIfNeeded(
    tx: any,
    pkg: {
      id: string;
      expires_at: Date | null;
      package_template_id: string | null;
    },
    organizationId: string,
    referenceDate: Date = new Date(),
  ): Promise<Date | null> {
    if (pkg.expires_at) {
      return new Date(pkg.expires_at);
    }

    if (!pkg.package_template_id) {
      return null;
    }

    const settings = await tx.settings.findUnique({
      where: { organization_id: organizationId },
      select: { package_validity_mode: true },
    });

    if (settings?.package_validity_mode !== "FIRST_BOOKING") {
      return null;
    }

    const template = await tx.packageTemplate.findUnique({
      where: { id: pkg.package_template_id },
      select: { validity_days: true },
    });

    if (!template?.validity_days) {
      return null;
    }

    const expiresAt = calculatePackageExpirationDate(
      referenceDate,
      template.validity_days,
    );

    await tx.package.update({
      where: { id: pkg.id },
      data: { expires_at: expiresAt },
    });

    return expiresAt;
  }

  /**
   * Processa pacotes expirados criando agendamentos "VENCIDO" para consumir
   * o saldo remanescente, arquivando o pacote e convertendo agendamentos futuros
   * pendentes em avulsos com log de auditoria.
   * Quando organizationId é omitido, processa globalmente (para uso no cron).
   */
  static async processExpiredPackages(
    organizationId?: string,
  ): Promise<{ expiredPackagesCount: number }> {
    const db = (
      organizationId ? getTenantPrisma(organizationId) : rootPrisma
    ) as typeof rootPrisma;
    const now = new Date();

    // Buscar pacotes ativos não pausados com expires_at no passado; refina em memória até 23:59:59 de Brasília
    const expiredPackagesRaw = await db.package.findMany({
      where: {
        ...(organizationId ? { organization_id: organizationId } : {}),
        active: true,
        paused_at: null,
        expires_at: { lt: now },
      },
      include: {
        client: { select: { name: true } },
      },
      orderBy: { expires_at: "asc" },
      ...(organizationId ? {} : { take: 200 }),
    });

    const expiredPackages = expiredPackagesRaw.filter((p) =>
      isPackageExpired(p.expires_at, now),
    );

    let expiredPackagesCount = 0;
    const newlyExpiredPackages: Array<{
      id: string;
      name: string;
      organization_id: string;
      client_id: string;
      clientName: string;
      expires_at: Date | null;
      remainingSessions: number;
    }> = [];

    for (const pkg of expiredPackages) {
      const remaining = Math.max(0, pkg.total_sessions - pkg.used_sessions);
      const orgId = pkg.organization_id;
      const expiryLabel = pkg.expires_at
        ? formatBrasiliaDate(pkg.expires_at)
        : "data anterior";

      const didExpire = await db.$transaction(async (tx) => {
        // Trava atômica: garante que apenas uma execução processe e notifique este vencimento
        const lockResult = await tx.package.updateMany({
          where: { id: pkg.id, active: true },
          data: {
            used_sessions:
              remaining > 0 ? pkg.total_sessions : pkg.used_sessions,
            active: false,
          },
        });

        if (lockResult.count === 0) {
          return false;
        }

        if (remaining > 0) {
          // Criar N agendamentos fantasmas com status VENCIDO
          const newAppointments = [];
          for (let i = 0; i < remaining; i++) {
            newAppointments.push({
              date_time: new Date(),
              status: "VENCIDO" as any,
              has_charge: false,
              session_number: pkg.used_sessions + i + 1,
              observations: "Sessão expirada automaticamente (Valid. Pacote)",
              client_id: pkg.client_id,
              service_id: pkg.service_id,
              package_id: pkg.id,
              organization_id: orgId,
              snapshot_service_name: pkg.snapshot_service_name,
              snapshot_service_price: pkg.snapshot_service_price,
              snapshot_service_duration: pkg.snapshot_service_duration,
            });
          }

          await tx.appointment.createMany({ data: newAppointments });

          // Registrar log de expiração
          await tx.clientNote.create({
            data: {
              client_id: pkg.client_id,
              organization_id: orgId,
              text: `O pacote "${pkg.name}" expirou em ${expiryLabel}. Foram geradas ${remaining} sessões vencidas automaticamente.`,
              date: new Date(),
            },
          });
        }

        // Converter eventuais agendamentos futuros pendentes vinculados ao pacote expirado
        const pendingAppointments = await tx.appointment.findMany({
          where: {
            package_id: pkg.id,
            organization_id: orgId,
            status: {
              in: ["PENDENTE", "CONFIRMADO", "SOLICITADO"],
            },
          },
          include: {
            service: { select: { name: true } },
          },
        });

        if (pendingAppointments.length > 0) {
          await tx.appointment.updateMany({
            where: {
              id: { in: pendingAppointments.map((a: any) => a.id) },
            },
            data: {
              package_id: null,
              has_charge: true,
            },
          });

          for (const appt of pendingAppointments) {
            const dateStr = new Intl.DateTimeFormat("pt-BR", {
              dateStyle: "short",
              timeStyle: "short",
              timeZone: "America/Sao_Paulo",
            }).format(appt.date_time);

            const serviceName =
              appt.snapshot_service_name || appt.service?.name || "Serviço";

            await tx.clientNote.create({
              data: {
                client_id: appt.client_id,
                organization_id: orgId,
                text: `Ação: O agendamento futuro de ${serviceName} do dia ${dateStr} foi convertido para avulso a cobrar porque o pacote "${pkg.name}" expirou em ${expiryLabel}.`,
                date: new Date(),
              },
            });
          }
        }

        return true;
      });

      if (didExpire) {
        expiredPackagesCount += 1;
        newlyExpiredPackages.push({
          id: pkg.id,
          name: pkg.name,
          organization_id: orgId,
          client_id: pkg.client_id,
          clientName: pkg.client?.name || "Cliente",
          expires_at: pkg.expires_at,
          remainingSessions: remaining,
        });
      }
    }

    // Dispara alertas (E-mail + Web Push) fora da transação e de forma não-bloqueante
    for (const expiredPkg of newlyExpiredPackages) {
      await notifyExpiredPackage(expiredPkg).catch((err) =>
        console.warn("[PROCESS_EXPIRED_NOTIFY]", expiredPkg.id, err),
      );
    }

    return { expiredPackagesCount };
  }

  /**
   * Pausa um pacote ativo, congelando os dias restantes até o vencimento e
   * exigindo o motivo da pausa. Opcionalmente aceita data de retorno automático.
   */
  static async pausePackage(
    organizationId: string,
    packageId: string,
    options: {
      reason: string;
      pauseUntil?: string | Date | null;
      adminName?: string;
    },
  ) {
    const db = getTenantPrisma(organizationId);
    const cleanReason = (options.reason || "").trim();

    if (cleanReason.length < 3) {
      throw new Error("PAUSE_REASON_REQUIRED");
    }

    const pkg = await db.package.findUnique({
      where: { id: packageId, organization_id: organizationId },
    });

    if (!pkg) {
      throw new Error("PACKAGE_NOT_FOUND");
    }

    if (pkg.paused_at) {
      throw new Error("PACKAGE_ALREADY_PAUSED");
    }

    if (!pkg.active) {
      throw new Error("PACKAGE_INACTIVE");
    }

    const now = new Date();
    if (isPackageExpired(pkg.expires_at, now)) {
      throw new Error("PACKAGE_EXPIRED");
    }

    if (pkg.used_sessions >= pkg.total_sessions) {
      throw new Error("PACKAGE_COMPLETED");
    }

    let pauseUntilDate: Date | null = null;
    if (options.pauseUntil) {
      const targetStart = getBrasiliaDayRange(options.pauseUntil).startOfDay;
      const todayEnd = getBrasiliaDayRange(now).endOfDay;
      if (targetStart.getTime() <= todayEnd.getTime()) {
        throw new Error("INVALID_PAUSE_UNTIL");
      }
      pauseUntilDate = targetStart;
    }

    const remainingDays = pkg.expires_at
      ? calculateRemainingBrasiliaDays(pkg.expires_at, now)
      : null;

    const updated = await db.$transaction(async (tx) => {
      const res = await tx.package.update({
        where: { id: pkg.id, organization_id: organizationId },
        data: {
          paused_at: now,
          pause_reason: cleanReason,
          pause_until: pauseUntilDate,
          paused_remaining_days: remainingDays,
        },
      });

      const daysInfo =
        remainingDays !== null
          ? ` (${remainingDays} ${remainingDays === 1 ? "dia guardado" : "dias guardados"})`
          : "";
      const returnInfo = pauseUntilDate
        ? ` Retorno automático em ${formatBrasiliaDate(pauseUntilDate)}.`
        : " Sem data de retorno definida.";

      await tx.clientNote.create({
        data: {
          client_id: pkg.client_id,
          organization_id: organizationId,
          text: `Ação: Pacote "${pkg.name}" pausado por ${options.adminName || "Administrador"}${daysInfo}. Motivo: ${cleanReason}.${returnInfo}`,
          date: now,
        },
      });

      return res;
    });

    return updated;
  }

  /**
   * Retoma um pacote pausado, devolvendo os dias de validade que estavam guardados
   * a partir da data atual (até 23h59 Brasília) e registrando auditoria.
   */
  static async resumePackage(
    organizationId: string,
    packageId: string,
    options?: {
      adminName?: string;
      automatic?: boolean;
    },
  ) {
    const db = getTenantPrisma(organizationId);

    const pkg = await db.package.findUnique({
      where: { id: packageId, organization_id: organizationId },
    });

    if (!pkg) {
      throw new Error("PACKAGE_NOT_FOUND");
    }

    if (!pkg.paused_at) {
      throw new Error("PACKAGE_NOT_PAUSED");
    }

    const now = new Date();
    const newExpiresAt =
      pkg.paused_remaining_days && pkg.paused_remaining_days > 0
        ? getBrasiliaDayRange(addBrasiliaDays(now, pkg.paused_remaining_days))
            .endOfDay
        : pkg.expires_at;

    const updated = await db.$transaction(async (tx) => {
      const lock = await tx.package.updateMany({
        where: {
          id: pkg.id,
          organization_id: organizationId,
          paused_at: { not: null },
        },
        data: {
          paused_at: null,
          pause_reason: null,
          pause_until: null,
          paused_remaining_days: null,
          expires_at: newExpiresAt,
        },
      });

      if (lock.count === 0) {
        return null;
      }

      const actor = options?.automatic
        ? "automaticamente na data prevista"
        : `por ${options?.adminName || "Administrador"}`;
      const expiryInfo = newExpiresAt
        ? ` Nova validade: ${formatBrasiliaDate(newExpiresAt)}.`
        : "";
      const previousReason = pkg.pause_reason
        ? ` Motivo anterior: ${pkg.pause_reason}.`
        : "";

      await tx.clientNote.create({
        data: {
          client_id: pkg.client_id,
          organization_id: organizationId,
          text: `Ação: Pacote "${pkg.name}" retomado ${actor}.${expiryInfo}${previousReason}`,
          date: now,
        },
      });

      return await tx.package.findUnique({
        where: { id: pkg.id },
      });
    });

    return updated;
  }

  /**
   * Retoma automaticamente pacotes pausados cuja data de retorno programada (pause_until)
   * já foi atingida. Quando organizationId é omitido, processa globalmente (cron).
   */
  static async processScheduledPackageResumes(
    organizationId?: string,
  ): Promise<{ resumedPackagesCount: number }> {
    const db = (
      organizationId ? getTenantPrisma(organizationId) : rootPrisma
    ) as typeof rootPrisma;
    const now = new Date();

    const toResume = await db.package.findMany({
      where: {
        ...(organizationId ? { organization_id: organizationId } : {}),
        active: true,
        paused_at: { not: null },
        pause_until: { lte: now },
      },
      select: {
        id: true,
        organization_id: true,
      },
      orderBy: { pause_until: "asc" },
      ...(organizationId ? {} : { take: 200 }),
    });

    let resumedPackagesCount = 0;

    for (const pkg of toResume) {
      try {
        const res = await this.resumePackage(pkg.organization_id, pkg.id, {
          automatic: true,
        });
        if (res) resumedPackagesCount += 1;
      } catch (err) {
        console.warn("[PROCESS_SCHEDULED_RESUME]", pkg.id, err);
      }
    }

    return { resumedPackagesCount };
  }

  /**
   * Trata agendamentos futuros quando um pacote tem suas sessões esgotadas:
   * Em vez de deletar silenciosamente do banco (o que causaria perda de agendamentos e apagaria no-shows),
   * os agendamentos futuros não realizados são convertidos para avulsos a cobrar e um log de auditoria
   * é gravado na tabela ClientNote (Histórico de Ações do Cliente / Logs do Sistema).
   */
  static async handleExhaustedPackageFutureAppointments({
    tx,
    packageId,
    organizationId,
    packageName,
    excludeAppointmentId,
    adminName,
  }: {
    tx: any;
    packageId: string;
    organizationId: string;
    packageName?: string;
    excludeAppointmentId?: string;
    adminName?: string;
  }) {
    const whereClause: any = {
      package_id: packageId,
      organization_id: organizationId,
      status: {
        in: ["PENDENTE", "CONFIRMADO", "SOLICITADO"],
      },
    };

    if (excludeAppointmentId) {
      whereClause.id = { not: excludeAppointmentId };
    }

    const pendingAppointments = await tx.appointment.findMany({
      where: whereClause,
      include: {
        service: { select: { name: true } },
      },
    });

    if (pendingAppointments.length === 0) return;

    await tx.appointment.updateMany({
      where: {
        id: { in: pendingAppointments.map((a: any) => a.id) },
      },
      data: {
        package_id: null,
        has_charge: true,
      },
    });

    for (const appt of pendingAppointments) {
      const dateStr = new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(appt.date_time);

      const serviceName =
        appt.snapshot_service_name || appt.service?.name || "Serviço";

      const noteText = `Ação: O agendamento futuro de ${serviceName} do dia ${dateStr} foi convertido para avulso a cobrar porque o pacote "${packageName || "Pacote"}" esgotou todas as sessões.${adminName ? ` (Operado por ${adminName})` : ""}`;

      await tx.clientNote.create({
        data: {
          client_id: appt.client_id,
          organization_id: organizationId,
          text: noteText,
          date: new Date(),
        },
      });
    }
  }
}
