// lib/server/services/auth/auth.service.ts
import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { enforceOrganizationProfessionalLimit } from "@/lib/server/services/subscription/entitlements";
import { syncOrganizationDelinquencyStatus } from "@/lib/server/services/subscription/subscription-guard";

export class AuthService {
  /**
   * Valida as credenciais do usuário, verifica restrições de conta
   * e retorna o objeto formatado para a sessão do NextAuth.
   */
  static async validateCredentials(email?: string, password?: string) {
    const cleanEmail = (email || "").toLowerCase().trim();
    console.log("👉 1. Iniciando login para o email:", cleanEmail);

    if (!cleanEmail || !password) {
      console.log("❌ Erro: Credenciais vazias");
      throw new Error("Credenciais inválidas");
    }

    console.log("👉 2. Buscando usuário no Prisma/Neon...");
    let admin = await prisma.admin.findUnique({
      where: { email: cleanEmail },
      include: {
        organizations: {
          select: {
            id: true,
            name: true,
            slug: true,
            subscription_status: true,
            current_period_end: true,
            mp_subscription_id: true,
          },
          take: 1,
        },
      },
    });

    // Fallback: se não achar por busca exata, busca case-insensitive para dar suporte a contas antigas
    if (!admin) {
      admin = await prisma.admin.findFirst({
        where: {
          email: { equals: cleanEmail, mode: "insensitive" },
        },
        include: {
          organizations: {
            select: {
              id: true,
              name: true,
              slug: true,
              subscription_status: true,
              current_period_end: true,
              mp_subscription_id: true,
            },
            take: 1,
          },
        },
      });

      // Auto-cura: se o e-mail no banco estava com maiúsculas antigas, normaliza para lowercase
      if (admin && admin.email !== cleanEmail) {
        await prisma.admin.update({
          where: { id: admin.id },
          data: { email: cleanEmail },
        }).catch((err) => console.error("Falha ao normalizar e-mail do admin:", err));
      }
    }

    console.log(
      "👉 3. Resposta do Prisma:",
      admin ? "Usuário Encontrado" : "Usuário NÃO encontrado",
    );

    if (!admin || !admin.organizations.length) {
      console.log("❌ Erro: Usuário não existe ou não tem organização");
      throw new Error("Usuário não encontrado");
    }

    if (!admin.email_verified) {
      console.log("❌ Erro: E-mail não verificado");
      throw new Error("E-mail não verificado. Verifique sua caixa de entrada.");
    }

    // NOVA TRAVA: Bloqueia acesso se a dona desativou a colaboradora
    if (!admin.active) {
      console.log("❌ Erro: Usuário desativado");
      throw new Error("Sua conta foi desativada. Fale com a administração.");
    }

    console.log("👉 4. Comparando senhas com Bcrypt...");
    const isValidPassword = await bcrypt.compare(password, admin.password);

    if (!isValidPassword) {
      console.log("❌ Erro: Senha incorreta");
      throw new Error("Senha incorreta");
    }

    console.log("✅ 5. Sucesso! Retornando sessão com role:", admin.role);

    const isSystemOwner =
      (admin as any).is_system_owner === true ||
      admin.id === "cmw6jrhek0003cgxgoznhpzm6" ||
      admin.email?.toLowerCase() === "tottenappbr@gmail.com";

    // Bloqueia login de contas canceladas (mantendo dados preservados e instruindo contato com o suporte)
    if (!isSystemOwner) {
      const syncedStatus = await syncOrganizationDelinquencyStatus(admin.organizations[0]);
      if (syncedStatus === "CANCELLED") {
        throw new Error(
          "CONTA_CANCELADA: Esta conta está cancelada. Para reativar seu acesso, entre em contato com o suporte.",
        );
      }
    }

    // Rede de segurança: se a clínica exceder o limite de profissionais do plano, pausa os excedentes antes de liberar login
    if (admin.role !== "OWNER" && !isSystemOwner) {
      const enforcement = await enforceOrganizationProfessionalLimit(
        admin.organizations[0].id,
      ).catch(() => null);

      if (enforcement && enforcement.deactivatedCount > 0) {
        const refreshed = await prisma.admin.findUnique({
          where: { id: admin.id },
          select: { active: true },
        });
        if (refreshed && !refreshed.active) {
          throw new Error(
            "O limite de profissionais do plano atual da sua clínica foi atingido. Fale com a administração.",
          );
        }
      }
    }

    return {
      id: admin.id,
      email: admin.email,
      name: admin.display_name || admin.email,
      role: admin.role,
      permissions: admin.permissions || [], // PEGA DO BANCO
      isSystemOwner,
      organizationId: admin.organizations[0].id,
      organizationName: admin.organizations[0].name,
      organizationSlug: admin.organizations[0].slug,
    };
  }
}
