export type MasterEmailTemplateId =
  | "overdue_reminder"
  | "account_suspended"
  | "bonus_days"
  | "trial_ending"
  | "marketing_news"
  | "custom";

export interface MasterEmailTemplate {
  id: MasterEmailTemplateId;
  label: string;
  description: string;
  subject: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
}

export const MASTER_EMAIL_TEMPLATES: MasterEmailTemplate[] = [
  {
    id: "overdue_reminder",
    label: "Aviso de inadimplência",
    description: "Lembrete amigável para assinaturas vencidas ou pendentes.",
    subject: "Aviso sobre a assinatura de {{empresa}} no Totten",
    body: `Olá, {{nome}}! Tudo bem?

Identificamos que a mensalidade da {{empresa}} está vencida e aguarda regularização para evitar a interrupção do acesso ao sistema.

Você pode regularizar rapidamente via Cartão de Crédito ou Pix acessando a aba Meu Plano no seu painel.

Se você já realizou o pagamento, basta clicar em "Já paguei, verificar" na mesma página ou responder este contato no nosso WhatsApp de suporte.`,
    ctaLabel: "Regularizar assinatura",
    ctaUrl: "/admin/plan",
  },
  {
    id: "account_suspended",
    label: "Conta cancelada",
    description: "Informa que a conta foi cancelada e orienta contato com o suporte.",
    subject: "Sua conta de {{empresa}} no Totten foi cancelada",
    body: `Olá, {{nome}}.

Informamos que a conta da {{empresa}} no Totten foi cancelada após o vencimento sem renovação.

Fique tranquilo(a): todos os seus clientes, agendamentos, histórico de atendimentos e registros financeiros continuam 100% salvos e preservados.

Para reativar sua conta e liberar o acesso novamente, entre em contato com o suporte do Totten pelo botão abaixo.`,
    ctaLabel: "Falar com o suporte",
    ctaUrl:
      "https://wa.me/5579998752198?text=Ol%C3%A1!%20Gostaria%20de%20reativar%20minha%20conta%20no%20Totten.",
  },
  {
    id: "bonus_days",
    label: "Bonificação de acesso (+30 dias)",
    description: "Comunica liberação manual ou bonificação de dias na assinatura.",
    subject: "Liberamos +30 dias de acesso para {{empresa}} no Totten",
    body: `Olá, {{nome}}!

Passando para avisar que acabamos de liberar uma bonificação de +30 dias de acesso na assinatura da {{empresa}}.

Sua conta já está ativa e pronta para uso normalmente. Qualquer dúvida, conte com a equipe do Totten!`,
    ctaLabel: "Acessar o Totten",
    ctaUrl: "/admin/agenda",
  },
  {
    id: "trial_ending",
    label: "Convite para assinar (Trial)",
    description: "Incentiva clínicas em teste a escolherem um plano oficial.",
    subject: "Como está sendo a experiência da {{empresa}} no Totten?",
    body: `Olá, {{nome}}!

Esperamos que a rotina da {{empresa}} esteja ainda mais organizada com o Totten durante o período de teste.

Para continuar com tudo funcionando sem interrupções quando o teste terminar, você já pode escolher seu plano ideal (Básico, Padrão ou Avançado) com pagamento via Cartão ou Pix.`,
    ctaLabel: "Escolher um plano",
    ctaUrl: "/admin/plan",
  },
  {
    id: "marketing_news",
    label: "Novidades e Marketing",
    description: "Comunicado geral sobre novidades, melhorias ou promoções.",
    subject: "Novidades no Totten para {{empresa}}",
    body: `Olá, {{nome}}!

Temos novidades importantes no Totten para ajudar ainda mais na gestão da {{empresa}}.

[Escreva aqui os detalhes da novidade, condição especial ou comunicado para seus clientes.]

Acesse seu painel para conferir tudo de perto!`,
    ctaLabel: "Ver novidades no Totten",
    ctaUrl: "/admin/agenda",
  },
  {
    id: "custom",
    label: "Mensagem personalizada",
    description: "Começar um e-mail do zero com assunto e texto livres.",
    subject: "",
    body: `Olá, {{nome}}!

`,
    ctaLabel: "",
    ctaUrl: "",
  },
];
