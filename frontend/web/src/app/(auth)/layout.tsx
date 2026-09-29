/**
 * Casca das telas de entrada: login, registro, recuperação e convite.
 *
 * Sem navegação de propósito — quem está aqui ainda não tem para onde ir
 * dentro da aplicação.
 *
 * O cartão sobe um pouco acima do centro da tela (`pb-24` contra `pt-16`).
 * Centrado de verdade, ele fica abaixo do centro ÓPTICO e a tela parece
 * desequilibrada — é o mesmo motivo pelo qual um título impresso nunca fica na
 * metade exata da página.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 pt-16 pb-24">
      <div className="w-full max-w-100 space-y-6">
        <div className="flex flex-col items-center text-center">
          <span
            aria-hidden
            className="bg-primary text-primary-foreground shadow-raised mb-4 flex size-12 items-center justify-center rounded-2xl text-xl font-bold"
          >
            F
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">Fina</h1>
          <p className="text-muted-foreground mt-1 text-sm">Controle e planejamento financeiro</p>
        </div>
        {children}
      </div>
    </div>
  );
}
