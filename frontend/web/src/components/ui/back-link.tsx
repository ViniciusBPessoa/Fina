import { TextAction } from '@/components/ui/text-action';
/**
 * O caminho de volta das telas a que se chega por outra. Sem ele, só se saía
 * pelo "voltar" do navegador — que, no app instalado, nem existe.
 */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <TextAction href={href} tone="quiet">
      Voltar para {label}
    </TextAction>
  );
}
