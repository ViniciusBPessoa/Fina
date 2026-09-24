/**
 * Casca das telas de entrada: login, registro, recuperação e convite.
 *
 * Sem navegação de propósito — quem está aqui ainda não tem para onde ir
 * dentro da aplicação.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-8">
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight">Fina</h1>
          <p className="text-muted-foreground mt-1 text-sm">Controle e planejamento financeiro</p>
        </div>
        {children}
      </div>
    </div>
  );
}
