import Link from "next/link";
import { requireAuth } from "@/lib/auth";
import { AdminHeader } from "@/app/(private)/admin/_components/admin-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Receipt, FileDetail, Archive, Wallet, LightBulb } from "@boxicons/react";

export const dynamic = "force-dynamic";

const previewFeatures = [
  {
    icon: Wallet,
    title: "Emissão integrada aos atendimentos",
    description:
      "Emita notas fiscais diretamente a partir dos atendimentos e vendas registradas no sistema.",
  },
  {
    icon: FileDetail,
    title: "PDF automático para o cliente",
    description:
      "Geração organizada do comprovante fiscal para download e envio rápido ao cliente.",
  },
  {
    icon: Archive,
    title: "Histórico fiscal centralizado",
    description:
      "Acompanhe notas emitidas, pendentes e canceladas em um só lugar, com filtros por período.",
  },
];

export default async function NfsePage() {
  await requireAuth();

  return (
    <>
      <AdminHeader title="Nota Fiscal de Serviço" />
      <div className="flex flex-col gap-6 p-4 md:p-6 max-w-400 mx-auto w-full pb-24 md:pb-6 relative animate-in fade-in duration-500 min-h-[calc(100vh-100px)]">
        <Card className="border border-border/60 bg-card rounded-3xl shadow-xs overflow-hidden">
          <CardHeader className="p-6 md:p-8 pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="h-14 w-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Receipt className="h-7 w-7" />
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <CardTitle className="text-2xl font-bold tracking-tight text-foreground">
                    Nota Fiscal de Serviço
                  </CardTitle>
                  <Badge variant="secondary" className="text-xs font-semibold">
                    Em breve
                  </Badge>
                </div>
                <CardDescription className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
                  Estamos preparando este novo módulo para facilitar a emissão e o controle fiscal dos serviços da sua clínica diretamente pelo Totten.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-6 md:p-8 pt-2 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {previewFeatures.map((feature) => {
                const Icon = feature.icon;
                return (
                  <div
                    key={feature.title}
                    className="rounded-2xl border border-border/50 bg-muted/20 p-5 space-y-2.5"
                  >
                    <div className="h-10 w-10 rounded-xl bg-background border border-border/60 text-primary flex items-center justify-center">
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="text-sm font-bold text-foreground">
                      {feature.title}
                    </h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {feature.description}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button asChild variant="outline" className="rounded-full h-11 px-5">
                <Link href="/admin/finance/dashboard">
                  <Wallet className="h-4 w-4 mr-2" />
                  Voltar ao Financeiro
                </Link>
              </Button>
              <Button asChild variant="secondary" className="rounded-full h-11 px-5">
                <Link href="/admin/suggestions">
                  <LightBulb className="h-4 w-4 mr-2" />
                  Enviar sugestão para este módulo
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
