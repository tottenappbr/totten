"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { ShieldAlert, ArrowRight, RefreshCw, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";

interface SubscriptionBlockedViewProps {
  reason?: string;
  status?: "TRIAL" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "CANCELLED" | "INACTIVE";
  isMemberDeactivated?: boolean;
  isOwner?: boolean;
}

export function SubscriptionBlockedView({
  reason,
  status,
  isMemberDeactivated,
  isOwner = true,
}: SubscriptionBlockedViewProps) {
  const isTrialExpired = status === "TRIAL" || (reason && reason.toLowerCase().includes("teste"));
  const isCancelled = status === "CANCELLED";
  const buttonText = isTrialExpired ? "Escolher um Plano" : "Regularizar Assinatura";
  const supportMailtoUrl = `mailto:tottenappbr@gmail.com?subject=${encodeURIComponent(
    "Reativação de conta - Totten",
  )}&body=${encodeURIComponent(
    "Olá, equipe Totten!\n\nMinha conta está cancelada e gostaria de regularizar e reativar meu acesso.\n",
  )}`;

  return (
    <div className="flex flex-col items-center justify-center min-h-[75vh] px-4 text-center animate-in fade-in duration-300">
      <div className="relative mb-6">
        <div className="size-20 rounded-3xl bg-amber-500/10 dark:bg-amber-500/20 flex items-center justify-center border border-amber-500/20 shadow-xs">
          <ShieldAlert className="size-10 text-amber-600 dark:text-amber-400" />
        </div>
      </div>

      <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-foreground max-w-md">
        {isMemberDeactivated
          ? "Acesso pausado"
          : isCancelled
            ? "Conta cancelada"
            : "Acesso temporariamente suspenso"}
      </h1>

      <p className="mt-3 text-sm md:text-base text-muted-foreground max-w-lg leading-relaxed">
        {isMemberDeactivated
          ? reason ||
            "Seu acesso está pausado no momento. Fale com o administrador da clínica."
          : isCancelled
            ? "Esta conta está cancelada. Todos os seus dados estão preservados — para regularizar e reativar seu acesso, envie um e-mail para tottenappbr@gmail.com."
            : !isOwner
              ? "A assinatura da clínica precisa ser regularizada pelo administrador da conta para liberar o acesso novamente."
              : reason ||
                (isTrialExpired
                  ? "Seu período de teste de 14 dias expirou. Escolha um plano para continuar utilizando o Totten."
                  : "Identificamos uma pendência no pagamento da sua assinatura. Regularize para reativar o acesso.")}
      </p>

      {/* Botões empilhados verticalmente (um em cima do outro) */}
      <div className="mt-8 flex flex-col items-center gap-3 w-full max-w-xs">
        {isMemberDeactivated ? (
          <Button
            variant="outline"
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="w-full h-11 text-sm font-medium gap-2 border-border/70"
          >
            <LogOut className="size-4" />
            Sair da conta
          </Button>
        ) : isCancelled ? (
          <>
            <Button asChild className="w-full h-11 text-sm font-semibold gap-2 shadow-sm">
              <a href={supportMailtoUrl}>
                Enviar e-mail para reativar
                <ArrowRight className="size-4" />
              </a>
            </Button>

            <Button
              variant="outline"
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="w-full h-11 text-sm font-medium gap-2 border-border/70"
            >
              <LogOut className="size-4" />
              Sair da conta
            </Button>
          </>
        ) : !isOwner ? (
          <>
            <Button
              variant="outline"
              onClick={() => window.location.reload()}
              className="w-full h-11 text-sm font-medium gap-2 border-border/70"
            >
              <RefreshCw className="size-4" />
              Tentar novamente
            </Button>

            <Button
              variant="ghost"
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="w-full h-11 text-sm font-medium gap-2 text-muted-foreground"
            >
              <LogOut className="size-4" />
              Sair da conta
            </Button>
          </>
        ) : (
          <>
            <Button asChild className="w-full h-11 text-sm font-semibold gap-2 shadow-sm">
              <Link href="/admin/plan">
                {buttonText}
                <ArrowRight className="size-4" />
              </Link>
            </Button>

            <Button
              variant="outline"
              onClick={() => window.location.reload()}
              className="w-full h-11 text-sm font-medium gap-2 border-border/70"
            >
              <RefreshCw className="size-4" />
              Já realizei o pagamento
            </Button>
          </>
        )}
      </div>

      {!isMemberDeactivated && !isCancelled && isOwner && (
        <p className="mt-6 text-xs text-muted-foreground/80 max-w-sm">
          Se você já realizou o pagamento, a liberação costuma ocorrer de forma automática em instantes.
        </p>
      )}
    </div>
  );
}
