// app/(public)/layout.tsx
// Rotas de autenticação (/login, /register, /forgot-password, /check-email)
// seguem o tema escolhido pelo usuário no ThemeProvider (claro ou escuro),
// enquanto as rotas públicas de clínicas ([slug] e cliente) isolam seu próprio tema.

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
