import Link from 'next/link';
import {
  ArrowLeftRight,
  CalendarCheck,
  ClipboardPaste,
  FileUp,
  Plus,
  ReceiptText,
} from 'lucide-react';

/**
 * A fileira de atalhos redondos do Nubank.
 *
 * As ações que se fazem toda semana, a um toque, sem passar pelo menu. No
 * celular a fileira rola de lado (como no app do banco), e no desktop ela
 * cabe inteira. "Fechar o mês" entra aqui porque deixou de ter lugar no menu.
 */
export function QuickActions({ base }: { base: string }) {
  const actions = [
    { href: `${base}/transacoes?novo=1`, label: 'Lançar', icon: Plus },
    { href: `${base}/transacoes?novo=1&tipo=TRANSFER`, label: 'Transferir', icon: ArrowLeftRight },
    { href: `${base}/transacoes?colar=1`, label: 'Colar notificação', icon: ClipboardPaste },
    { href: `${base}/importar`, label: 'Importar extrato', icon: FileUp },
    { href: `${base}/cartoes`, label: 'Pagar fatura', icon: ReceiptText },
    { href: `${base}/fecho`, label: 'Fechar o mês', icon: CalendarCheck },
  ];

  return (
    <nav aria-label="Ações rápidas" className="-mx-4 md:mx-0">
      <ul className="scrollbar-none flex gap-3 overflow-x-auto px-4 pb-1 md:flex-wrap md:gap-5 md:px-0">
        {actions.map(({ href, label, icon: Icon }) => (
          <li key={href} className="shrink-0">
            <Link
              href={href}
              className="group flex w-[4.5rem] flex-col items-center gap-2 text-center text-xs leading-tight font-semibold"
            >
              <span className="bg-card border-border shadow-card group-hover:bg-primary-soft group-hover:text-primary-ink grid size-14 place-items-center rounded-full border transition-colors">
                <Icon className="size-[1.375rem]" aria-hidden />
              </span>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
