import { getTenantPrisma } from "@/lib/prisma";
import { TotemCheckInService } from "./checkin.service";
import { isPackageExpired } from "@/lib/date-utils";

export class TotemSearchService {
  /**
   * Busca um cliente por CPF ou Telefone no contexto da organização.
   * Se encontrar apenas um agendamento válido para o dia, realiza o Auto Check-in.
   */
  static async searchAndProcess(
    value: string,
    mode: "CPF" | "PHONE",
    organizationId: string,
  ) {
    const prisma = getTenantPrisma(organizationId);
    const valorLimpo = value.replace(/\D/g, "");
    let whereClause: any = {
      organization_id: organizationId,
    };

    // 🔍 PREPARAÇÃO DA BUSCA (CPF OU TELEFONE)
    if (mode === "CPF") {
      const cpfFormatado =
        valorLimpo.length === 11
          ? valorLimpo.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")
          : value;

      const cpfCandidates = Array.from(
        new Set([value.trim(), valorLimpo, cpfFormatado]),
      );
      whereClause.cpf = { in: cpfCandidates };
    } else if (mode === "PHONE") {
      let phoneFormatado = value;
      // Formata como (11) 99999-9999 ou (11) 9999-9999
      if (valorLimpo.length === 11) {
        phoneFormatado = `(${valorLimpo.slice(0, 2)}) ${valorLimpo.slice(2, 7)}-${valorLimpo.slice(7)}`;
      } else if (valorLimpo.length === 10) {
        phoneFormatado = `(${valorLimpo.slice(0, 2)}) ${valorLimpo.slice(2, 6)}-${valorLimpo.slice(6)}`;
      }

      const phoneCandidates = Array.from(
        new Set([
          value.trim(),
          valorLimpo,
          phoneFormatado,
          `+55${valorLimpo}`,
          `+55 ${phoneFormatado}`,
        ]),
      );
      whereClause.phone_whatsapp = { in: phoneCandidates };
    }

    // 🔍 BUSCA O CLIENTE NO BANCO
    const cliente = await prisma.client.findFirst({
      where: whereClause,
    });

    if (!cliente) {
      return { status: "NOT_FOUND" };
    }

    // CORREÇÃO DE FUSO HORÁRIO
    const now = new Date();
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });

    const parts = formatter.formatToParts(now);
    const brYear = Number(parts.find((p) => p.type === "year")?.value);
    const brMonth = Number(parts.find((p) => p.type === "month")?.value) - 1;
    const brDay = Number(parts.find((p) => p.type === "day")?.value);

    const inicioDoDia = new Date(Date.UTC(brYear, brMonth, brDay, 3, 0, 0, 0));
    const fimDoDia = new Date(
      Date.UTC(brYear, brMonth, brDay, 26, 59, 59, 999),
    );

const agendamentos = await prisma.appointment.findMany({
      where: {
        client_id: cliente.id,
        organization_id: organizationId,
        date_time: {
          gte: inicioDoDia,
          lte: fimDoDia,
        },
        // Busca apenas agendamentos pendentes/confirmados (sem filtrar package.active
        // para permitir retornar erro amigável PACKAGE_EXPIRED / PACOTE_INATIVO)
        status: { in: ["PENDENTE", "CONFIRMADO"] },
      },
      include: {
        service: {
          include: {
            stock_items: {
              include: { stock_item: true },
            },
          },
        },
      },
      orderBy: {
        date_time: "asc",
      },
    });

    if (!agendamentos.length) {
      // Sem agendamento para hoje: verifica se o cliente possui pacote/plano ativo para check-in direto
      const clientPackages = await prisma.package.findMany({
        where: {
          client_id: cliente.id,
          organization_id: organizationId,
        },
        include: {
          service: { select: { name: true } },
        },
        orderBy: {
          created_at: "desc",
        },
      });

      const validActivePackages = clientPackages.filter(
        (p) =>
          p.active &&
          !p.paused_at &&
          p.used_sessions < p.total_sessions &&
          !isPackageExpired(p.expires_at),
      );

      if (validActivePackages.length > 0) {
        return {
          status: "PACKAGE_CHECKIN_AVAILABLE",
          clientName: cliente.name,
          packages: validActivePackages.map((pkg) => ({
            id: pkg.id,
            name: pkg.name,
            service_name: pkg.service.name,
            used_sessions: pkg.used_sessions,
            total_sessions: pkg.total_sessions,
            expires_at: pkg.expires_at ? pkg.expires_at.toISOString() : null,
          })),
        };
      }

      if (clientPackages.some((p) => p.active && p.paused_at)) {
        throw new Error("PACKAGE_PAUSED");
      }

      if (
        clientPackages.some(
          (p) => p.expires_at && isPackageExpired(p.expires_at),
        )
      ) {
        throw new Error("PACKAGE_EXPIRED");
      }

      if (clientPackages.some((p) => p.used_sessions >= p.total_sessions)) {
        throw new Error("PACKAGE_COMPLETED");
      }

      return { status: "NO_APPOINTMENT_OR_PACKAGE" };
    }

    // Se tiver mais de um, manda pro front-end escolher
    if (agendamentos.length > 1) {
      return {
        status: "MULTIPLE_FOUND",
        clientName: cliente.name,
        appointments: agendamentos.map((appt) => ({
          id: appt.id,
          date_time: appt.date_time,
          service_name: appt.service.name,
        })),
      };
    }


    // ==========================================================
    // SE CHEGOU AQUI: O Cliente tem apenas 1 agendamento.
    // Fazemos o AUTO CHECK-IN unificado via TotemCheckInService!
    // ==========================================================
    const agendamento = agendamentos[0];

    try {
      const checkInResult = await TotemCheckInService.processCheckIn(
        agendamento.id,
        organizationId,
      );

      return {
        status: "FOUND",
        appointment: {
          id: agendamento.id,
          date_time: agendamento.date_time,
          service_name: checkInResult.serviceName,
          client_name: checkInResult.clientName,
          package_id: agendamento.package_id ?? null,
          package_info: checkInResult.package_info,
        },
      };
    } catch (error: any) {
      // Se for um erro de Violação de Chave Única no check-in (P2002) 
      // ou qualquer falha por concorrência de atualização, tratamos como NOT_FOUND
      if (error.code === "P2002" || error.message === "CHECKIN_JA_REGISTRADO") {
        console.warn(
          `[TOTEM_SEARCH_SERVICE] Check-in duplicado/concorrente para agendamento ${agendamento.id}. Tratando como NOT_FOUND.`
        );
        return { status: "NOT_FOUND" };
      }
      throw error;
    }
  }
  /**
   * Busca os detalhes de um cliente (e seus pacotes ativos) pelo CPF
   * no contexto do Totem (usando a organização do admin logado no dispositivo).
   */
  static async searchClientByCpf(cpf: string, organizationId: string) {
    const prisma = getTenantPrisma(organizationId);
    const cleanCpf = cpf.replace(/\D/g, "");

    const cpfFormatado =
      cleanCpf.length === 11
        ? cleanCpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")
        : cpf;

    const cpfCandidates = Array.from(
      new Set([cpf.trim(), cleanCpf, cpfFormatado]),
    );

    // Busca o cliente dentro do escopo da organização do totem
    const client = await prisma.client.findFirst({
      where: {
        cpf: { in: cpfCandidates },
        organization_id: organizationId,
      },
      include: {
        packages: {
          where: {
            active: true,
            used_sessions: {
              lt: prisma.package.fields.total_sessions, // Verifica saldo de sessões
            },
          },
          include: {
            service: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    if (!client) {
      throw new Error("CLIENT_NOT_FOUND");
    }

    return {
      id: client.id,
      name: client.name,
      phone: client.phone_whatsapp,
      packages: client.packages
        .filter((pkg: any) => !pkg.paused_at && !isPackageExpired(pkg.expires_at))
        .map((pkg: any) => ({
          id: pkg.id,
          name: pkg.name,
          serviceName: pkg.service.name,
          totalSessions: pkg.total_sessions,
          usedSessions: pkg.used_sessions,
          remainingSessions: pkg.total_sessions - pkg.used_sessions,
          price: pkg.price,
        })),
    };
  }
}
