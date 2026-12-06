"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma, getTenantPrisma } from "@/lib/prisma";
import { requireAuth, requireSystemOwner } from "@/lib/auth";
import { normalizePlan } from "@/lib/plans";
import {
  normalizeSuggestionCategory,
  normalizeSuggestionStatus,
  type MasterSuggestionItem,
  type SuggestionCategory,
  type SuggestionStatus,
  type UserSuggestionItem,
} from "@/lib/suggestions";

const createSuggestionSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Informe um assunto com pelo menos 3 caracteres.")
    .max(120, "O assunto pode ter no máximo 120 caracteres."),
  message: z
    .string()
    .trim()
    .min(10, "Descreva sua sugestão com pelo menos 10 caracteres.")
    .max(3000, "A mensagem pode ter no máximo 3000 caracteres."),
  category: z
    .enum(["IMPROVEMENT", "NEW_FEATURE", "BUG", "OTHER"])
    .default("IMPROVEMENT"),
});

const updateSuggestionSchema = z.object({
  id: z.string().min(1, "ID inválido."),
  status: z.enum(["NEW", "REVIEWING", "PLANNED", "DONE", "ARCHIVED"]),
  adminNotes: z
    .string()
    .trim()
    .max(2000, "As anotações podem ter no máximo 2000 caracteres.")
    .optional(),
});

export async function createSuggestion(input: {
  title: string;
  message: string;
  category?: SuggestionCategory;
}): Promise<
  | { success: true; data: UserSuggestionItem }
  | { success: false; error: string }
> {
  try {
    const admin = await requireAuth();
    const parsed = createSuggestionSchema.safeParse(input);

    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados inválidos.",
      };
    }

    let authorName = admin.name?.trim() || "";
    if (!authorName) {
      const dbAdmin = await prisma.admin.findUnique({
        where: { id: admin.id },
        select: {
          display_name: true,
          first_name: true,
          last_name: true,
          email: true,
        },
      });
      authorName =
        dbAdmin?.display_name?.trim() ||
        [dbAdmin?.first_name, dbAdmin?.last_name]
          .filter(Boolean)
          .join(" ")
          .trim() ||
        dbAdmin?.email ||
        admin.email ||
        "Usuário";
    }

    const created = await prisma.suggestion.create({
      data: {
        organization_id: admin.organizationId,
        admin_id: admin.id,
        author_name: authorName,
        author_email: admin.email || null,
        category: parsed.data.category,
        title: parsed.data.title,
        message: parsed.data.message,
        status: "NEW",
      },
      select: {
        id: true,
        title: true,
        message: true,
        category: true,
        status: true,
        author_name: true,
        created_at: true,
      },
    });

    revalidatePath("/admin/suggestions");
    revalidatePath("/admin/master");

    return {
      success: true,
      data: {
        id: created.id,
        title: created.title,
        message: created.message,
        category: normalizeSuggestionCategory(created.category),
        status: normalizeSuggestionStatus(created.status),
        author_name: created.author_name,
        created_at: created.created_at.toISOString(),
      },
    };
  } catch (error: any) {
    console.error("[createSuggestion] Erro:", error);
    return {
      success: false,
      error: error?.message || "Não foi possível enviar sua sugestão.",
    };
  }
}

export async function getMyOrganizationSuggestions(): Promise<
  UserSuggestionItem[]
> {
  const admin = await requireAuth();
  const tenantPrisma = getTenantPrisma(admin.organizationId);

  const rows = await tenantPrisma.suggestion.findMany({
    where: admin.role === "OWNER" ? {} : { admin_id: admin.id },
    select: {
      id: true,
      title: true,
      message: true,
      category: true,
      status: true,
      author_name: true,
      created_at: true,
    },
    orderBy: { created_at: "desc" },
    take: 50,
  });

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    message: row.message,
    category: normalizeSuggestionCategory(row.category),
    status: normalizeSuggestionStatus(row.status),
    author_name: row.author_name,
    created_at: row.created_at.toISOString(),
  }));
}

export async function getMasterSuggestions(): Promise<MasterSuggestionItem[]> {
  await requireSystemOwner();

  const rows = await prisma.suggestion.findMany({
    include: {
      organization: {
        select: {
          id: true,
          name: true,
          plan: true,
          settings: {
            select: {
              company_name: true,
              phone_whatsapp: true,
            },
          },
        },
      },
    },
    orderBy: { created_at: "desc" },
    take: 200,
  });

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    message: row.message,
    category: normalizeSuggestionCategory(row.category),
    status: normalizeSuggestionStatus(row.status),
    admin_notes: row.admin_notes,
    author_name: row.author_name,
    author_email: row.author_email,
    organization_id: row.organization_id,
    organization_name:
      row.organization.settings?.company_name || row.organization.name,
    organization_plan: normalizePlan(row.organization.plan),
    phone_whatsapp: row.organization.settings?.phone_whatsapp || "",
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  }));
}

export async function updateSuggestionStatus(
  id: string,
  status: SuggestionStatus,
  adminNotes?: string,
): Promise<
  | {
      success: true;
      data: {
        id: string;
        status: SuggestionStatus;
        admin_notes: string | null;
        updated_at: string;
      };
    }
  | { success: false; error: string }
> {
  try {
    await requireSystemOwner();
    const parsed = updateSuggestionSchema.safeParse({
      id,
      status,
      adminNotes,
    });

    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Dados inválidos.",
      };
    }

    const updated = await prisma.suggestion.update({
      where: { id: parsed.data.id },
      data: {
        status: parsed.data.status,
        ...(adminNotes !== undefined
          ? { admin_notes: parsed.data.adminNotes || null }
          : {}),
      },
      select: {
        id: true,
        status: true,
        admin_notes: true,
        updated_at: true,
      },
    });

    revalidatePath("/admin/master");
    revalidatePath("/admin/suggestions");

    return {
      success: true,
      data: {
        id: updated.id,
        status: normalizeSuggestionStatus(updated.status),
        admin_notes: updated.admin_notes,
        updated_at: updated.updated_at.toISOString(),
      },
    };
  } catch (error: any) {
    console.error("[updateSuggestionStatus] Erro:", error);
    return {
      success: false,
      error: error?.message || "Erro ao atualizar sugestão.",
    };
  }
}

export async function deleteSuggestion(
  id: string,
): Promise<{ success: true } | { success: false; error: string }> {
  try {
    await requireSystemOwner();
    if (!id || typeof id !== "string") {
      return { success: false, error: "ID inválido." };
    }

    await prisma.suggestion.delete({
      where: { id },
    });

    revalidatePath("/admin/master");
    revalidatePath("/admin/suggestions");

    return { success: true };
  } catch (error: any) {
    console.error("[deleteSuggestion] Erro:", error);
    return {
      success: false,
      error: error?.message || "Erro ao excluir sugestão.",
    };
  }
}
