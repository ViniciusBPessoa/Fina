import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';

/**
 * O caminho de volta das telas que não estão no menu (Sugestões, Fecho do
 * mês). Sem ele, quem chegava por um aviso do Início só saía pelo "voltar" do
 * browser — que, no app instalado, nem existe.
 */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="text-primary-ink -ml-1 inline-flex items-center gap-0.5 rounded-full py-1 pr-2 text-sm font-semibold hover:underline"
    >
      <ChevronLeft className="size-4" aria-hidden />
      {label}
    </Link>
  );
}
