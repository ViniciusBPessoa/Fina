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

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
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

    // O primeiro campo recebe o foco: quem abriu com atalho de teclado já pode digitar
    panel.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();

    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      restoreFocus.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label="Fechar"
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
        tabIndex={-1}
      />

      <div
        ref={panel}
        className={cn(
          'bg-background border-border relative z-10 flex flex-col overflow-hidden shadow-xl',
          side === 'right'
            ? 'ml-auto h-full w-full max-w-md border-l'
            : 'mt-auto max-h-[90dvh] w-full rounded-t-xl border-t',
        )}
      >
        <header className="border-border flex items-start justify-between gap-4 border-b px-5 py-4">
          <div>
            <h2 className="font-semibold tracking-tight">{title}</h2>
            {description && <p className="text-muted-foreground mt-0.5 text-sm">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hover:bg-accent rounded-md p-1"
            aria-label="Fechar"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && <footer className="border-border border-t px-5 py-4">{footer}</footer>}
      </div>
    </div>
  );
}
