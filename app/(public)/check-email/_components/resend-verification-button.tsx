"use client";

import { useState } from "react";
import { LoaderDots } from "@boxicons/react";
import { toast } from "sonner";
import { resendVerificationEmail } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";

interface ResendVerificationButtonProps {
  email: string;
}

export function ResendVerificationButton({ email }: ResendVerificationButtonProps) {
  const [resending, setResending] = useState(false);

  const handleResend = async () => {
    setResending(true);
    try {
      const res = await resendVerificationEmail(email);
      if (res.success) {
        toast.success(
          res.message || "Novo link de ativação enviado para o seu e-mail!",
        );
      } else {
        toast.error(res.error || "Não foi possível reenviar o e-mail.");
      }
    } catch {
      toast.error("Erro de conexão ao reenviar o e-mail.");
    } finally {
      setResending(false);
    }
  };

  return (
    <Button
      type="button"
      variant="secondary"
      className="w-full"
      disabled={resending}
      onClick={handleResend}
    >
      {resending ? (
        <span className="flex items-center gap-2">
          <LoaderDots className="h-4 w-4 animate-spin" />
          Reenviando...
        </span>
      ) : (
        "Reenviar e-mail de confirmação"
      )}
    </Button>
  );
}
