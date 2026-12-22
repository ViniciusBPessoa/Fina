import Link from 'next/link';

/**
 * O caminho de volta das telas a que se chega por outra. Sem ele, só se saía
 * pelo "voltar" do navegador — que, no app instalado, nem existe.
 */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="lk text-muted-foreground hover:text-foreground">
      Voltar para {label}
    </Link>
  );
}
