// app/(public)/cliente/layout.tsx
// Isola a rota pública legada /cliente no tema claro padrão.

export default function LegacyClientPublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div
      className="light bg-background text-foreground"
      data-public-layout="true"
      style={{ colorScheme: "light", minHeight: "100dvh" }}
    >
      {children}
    </div>
  );
}
