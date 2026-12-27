// app/api/totem/search/route.ts
import { NextRequest, NextResponse } from "next/server";
import { requireAuth, AuthError } from "@/lib/auth";
import { TotemSearchService } from "@/lib/server/services/totem/search.service";

export async function POST(request: NextRequest) {
  try {
    // 🛡️ Validação unificada de sessão e tenant
    const admin = await requireAuth();

    const body = await request.json();
    const { value, mode } = body as { value?: string; mode?: "CPF" | "PHONE" };

    if (!value || !mode) {
      return NextResponse.json(
        { error: "Valor e modo de busca são obrigatórios." },
        { status: 400 },
      );
    }

    // Delega toda a lógica de formatação, busca e transação pesada (Auto Check-in) para o Service
    const result = await TotemSearchService.searchAndProcess(
      value,
      mode,
      admin.organizationId,
    );

    // O serviço já retorna o objeto estruturado perfeitamente (NOT_FOUND, MULTIPLE_FOUND ou FOUND)
    return NextResponse.json(result);
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }

    // 🛡️ Mapeamento de erros de domínio para respostas HTTP (Igual ao check-in)
    const domainErrors: Record<string, { message: string; status: number }> = {
      AGENDAMENTO_JA_PROCESSADO: {
        message: "Este agendamento já foi realizado.",
        status: 400,
      },
      AGENDAMENTO_CANCELADO: {
        message: "Este agendamento foi cancelado. Por favor, dirija-se à recepção.",
        status: 400,
      },
      PACOTE_INATIVO: {
        message:
          "Pacote encerrado ou inválido. Por favor, dirija-se à recepção.",
        status: 400,
      },
      PACKAGE_PAUSED: {
        message:
          "Este pacote está pausado no momento. Por favor, procure a recepção para retomar.",
        status: 400,
      },
      PACKAGE_EXPIRED: {
        message:
          "Seu pacote está vencido. Por favor, dirija-se à recepção para renovar.",
        status: 400,
      },
      PACKAGE_COMPLETED: {
        message: "Este pacote já utilizou todas as sessões contratadas.",
        status: 400,
      },
      SALDO_ESGOTADO: {
        message: "Saldo de sessões esgotado. Por favor, dirija-se à recepção.",
        status: 400,
      },
      CHECKIN_JA_REGISTRADO: {
        message: "Check-in já registrado.",
        status: 400,
      },
    };

    if (error.message && domainErrors[error.message]) {
      const mappedError = domainErrors[error.message];
      return NextResponse.json(
        { error: mappedError.message },
        { status: mappedError.status },
      );
    }

    console.error("[TOTEM_SEARCH_POST]", error);
    return NextResponse.json(
      { error: "Erro interno do servidor." },
      { status: 500 },
    );
  }
}