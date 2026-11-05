import { CalendarClock, HardDrive, Users } from 'lucide-react';

/**
 * A casca das telas de entrada: login, cadastro, convite, senha.
 *
 * ETAPA 12: com a família e os amigos usando, a tela de login deixou de ser
 * só uma porta — para quem chega por um convite, ela é a primeira impressão
 * do produto. No desktop ela ganha um painel da marca que diz em três linhas o
 * que o Fina é; no celular, uma faixa da marca no topo e o formulário logo
 * abaixo, ao alcance do polegar.
 */
const POINTS = [
  {
    icon: HardDrive,
    title: 'Seus dados ficam com você',
    text: 'Roda no seu computador. Nada vai para a nuvem de ninguém.',
  },
  {
    icon: CalendarClock,
    title: 'Olha para a frente',
    text: 'Diz quanto vai sobrar nos próximos meses, e não só para onde o dinheiro foi.',
  },
  {
    icon: Users,
    title: 'Feito para dividir',
    text: 'Convide quem divide as contas com você e vejam o mesmo espaço, ao vivo.',
  },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* ------------------------------------------------ painel da marca */}
      <aside className="bg-hero-gradient text-hero-foreground relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="flex items-center gap-3">
          <span className="bg-hero-foreground/15 flex size-11 items-center justify-center rounded-2xl text-xl font-extrabold">
            F
          </span>
          <span className="text-2xl font-extrabold tracking-tight">Fina</span>
        </div>

        <div className="max-w-md">
          <p className="text-[2.25rem] leading-[1.15] font-extrabold tracking-tight text-balance">
            O seu dinheiro, do jeito que você já entende.
          </p>
          <ul className="mt-10 space-y-6">
            {POINTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="bg-hero-foreground/12 grid size-11 shrink-0 place-items-center rounded-full">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span>
                  <span className="block font-bold">{title}</span>
                  <span className="text-hero-muted block text-sm leading-5">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-hero-muted text-xs">
          Paleta nº 286 de <em>A Dictionary of Color Combinations</em>, Sanzo Wada, 1933.
        </p>

        {/* Um círculo grande e discreto, só para o painel não ser um retângulo chapado */}
        <span
          aria-hidden
          className="bg-hero-foreground/5 pointer-events-none absolute -right-40 -bottom-40 size-[28rem] rounded-full"
        />
      </aside>

      {/* ------------------------------------------------------ formulário */}
      <main className="flex min-h-dvh flex-col lg:min-h-0 lg:items-center lg:justify-center">
        <div className="bg-hero-gradient text-hero-foreground px-6 pt-[max(2.5rem,env(safe-area-inset-top))] pb-16 lg:hidden">
          <div className="flex items-center gap-3">
            <span className="bg-hero-foreground/15 flex size-10 items-center justify-center rounded-2xl text-lg font-extrabold">
              F
            </span>
            <span className="text-xl font-extrabold tracking-tight">Fina</span>
          </div>
          <p className="mt-6 text-2xl leading-tight font-extrabold tracking-tight">
            O seu dinheiro, do jeito que você já entende.
          </p>
        </div>

        <div className="-mt-10 w-full px-4 pb-16 lg:mt-0 lg:max-w-md lg:px-0 lg:py-12">
          {children}
        </div>
      </main>
    </div>
  );
}
