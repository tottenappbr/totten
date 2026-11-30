// app/(public)/[slug]/layout.tsx
// Isola as páginas públicas da clínica (Link Bio, Site, Agenda, Portal do Cliente)
// no tema claro padrão, impedindo que o tema do painel admin vaze para o cliente final.

export default function ClinicPublicLayout({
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
