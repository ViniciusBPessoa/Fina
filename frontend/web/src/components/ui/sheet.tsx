'use client';

/**
 * Painel lateral — onde o formulário de lançamento mora (§11).
 *
 * Sheet e não página: lançar é uma ação rápida e frequente, e navegar para
 * outra rota faria perder o contexto da tabela que está atrás, incluindo o
 * filtro e a rolagem.
 *
 * Escrito à mão em vez de trazer um Radix inteiro: o que é realmente
 * necessário aqui são três coisas — fechar no Esc, travar a rolagem do fundo e
 * devolver o foco ao fechar — e elas cabem em um `useEffect`.
 */

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Põe o foco no primeiro CAMPO do painel.
 *
 * Duas coisas que a versão anterior errava, e as duas com a mesma linha:
 * `panel.querySelector('input, select, textarea, button')` varria o painel
 * inteiro em ordem de documento, e o primeiro `button` do painel é o × do
 * cabeçalho. Quem abria o formulário com `N` e apertava Enter para começar
 * FECHAVA o painel. E quem abria com o mouse via o anel de foco desenhado em
 * volta do botão de fechar, como se ele fosse a ação principal.
 *
 * A busca agora é só dentro do conteúdo, e os campos de digitação vêm antes
 * dos botões — é isso que cumpre a promessa de "já pode digitar". Elementos
 * desabilitados ou escondidos são pulados, senão o foco cai num campo que não
 * recebe nada.
 */
function focusFirstField(panel: HTMLElement | null): void {
  const content = panel?.querySelector<HTMLElement>('[data-sheet-content]');
  if (!content) return;

  const utilizavel = (el: HTMLElement) => !el.hasAttribute('disabled') && el.offsetParent !== null;

  const campos = [...content.querySelectorAll<HTMLElement>('input, select, textarea')];
  const alvo =
    campos.find(utilizavel) ??
    [...content.querySelectorAll<HTMLElement>('button, a[href]')].find(utilizavel);

  alvo?.focus();
}

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  side?: 'right' | 'bottom';
}

export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  side = 'right',
}: SheetProps) {
  const panel = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    restoreFocus.current = document.activeElement as HTMLElement | null;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);

    // Sem isto a página de trás rola junto com o painel no celular
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    focusFirstField(panel.current);

    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      restoreFocus.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    // `z-60`, e não `z-50`: a barra de baixo do celular (`app-shell.tsx`) já usa
    // 50 e vem depois na página. Empatados, ela ficava por cima e cobria
    // Cancelar e Salvar.
    <div className="fixed inset-0 z-60 flex" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label="Fechar"
        className="animate-fade-in absolute inset-0 bg-black/50 backdrop-blur-[2px]"
        onClick={onClose}
        tabIndex={-1}
      />

      <div
        ref={panel}
        className={cn(
          'bg-card border-border shadow-overlay relative z-10 flex flex-col overflow-hidden',
          // No celular todo painel é uma gaveta que sobe de baixo, ao alcance
          // do polegar, como nos apps de banco. A lateral só existe a partir de
          // `md`, onde há largura para a lista continuar visível atrás.
          'animate-slide-from-bottom mt-auto max-h-[92dvh] w-full rounded-t-3xl border-t',
          side === 'right' &&
            'md:animate-slide-from-right md:mt-0 md:ml-auto md:h-full md:max-h-none md:max-w-lg md:rounded-none md:border-t-0 md:border-l',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'bg-input mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full',
            side === 'right' && 'md:hidden',
          )}
        />
        <header className="border-border flex items-start justify-between gap-4 border-b px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight">{title}</h2>
            {description && (
              <p className="text-muted-foreground mt-0.5 text-sm leading-5">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:bg-accent hover:text-foreground bg-muted -mr-1.5 grid size-8 place-items-center rounded-full transition-colors"
            aria-label="Fechar"
          >
            <X className="size-4" />
          </button>
        </header>

        {/* O formulário respira mais: `max-w-md` num painel de lançamento fazia
            campo de data e campo de valor dividirem 180px cada. */}
        <div data-sheet-content className="flex-1 overflow-y-auto px-6 py-5">
          {children}
        </div>

        {/* O rodapé ganhou fundo próprio. Colado ao formulário, o botão de
            salvar se perdia como se fosse mais um campo. */}
        {footer && (
          <footer className="border-border bg-card border-t px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
