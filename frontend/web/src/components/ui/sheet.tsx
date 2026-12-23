'use client';

/**
 * Painel lateral — onde o formulário de lançamento mora (§11).
 *
 * Sheet e não página: lançar é uma ação rápida e frequente, e navegar para
 * outra rota faria perder o contexto da tabela que está atrás, incluindo o
 * filtro e a rolagem.
 *
 * Escrito à mão em vez de trazer um Radix inteiro: o foco, o Esc e a trava da
 * rolagem são os mesmos do `Dialog` e moram em `useModal`.
 */

import { useRef } from 'react';
import { useModal } from '@/lib/use-modal';
import { cn } from '@/lib/utils';
import { TextAction } from '@/components/ui/text-action';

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
  useModal(open, onClose, panel);

  if (!open) return null;

  return (
    // `z-60`, e não `z-50`: a barra de baixo do celular (`app-shell.tsx`) já usa
    // 50 e vem depois na página. Empatados, ela ficava por cima e cobria
    // Cancelar e Salvar.
    <div className="fixed inset-0 z-60 flex" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label="Fechar"
        className="animate-fade-in bg-background/80 absolute inset-0"
        onClick={onClose}
        tabIndex={-1}
      />

      <div
        ref={panel}
        tabIndex={-1}
        className={cn(
          'bg-background border-foreground shadow-float relative z-10 flex flex-col overflow-hidden',
          // No celular o painel sobe de baixo, ao alcance do polegar. A lateral só
          // existe a partir de `md`, onde há largura para a lista continuar visível
          // atrás.
          'animate-slide-from-bottom mt-auto max-h-[94dvh] w-full border-t-2',
          side === 'right' &&
            'md:animate-slide-from-right md:mt-0 md:ml-auto md:h-full md:max-h-none md:max-w-sheet md:border-t-0 md:border-l-2',
        )}
      >
        <header className="flex items-start justify-between gap-6 px-5 pt-3 pb-2 md:px-9 md:pt-7">
          <div className="min-w-0 pt-2">
            <h2 className="type-panel">{title}</h2>
            {description && <p className="text-muted-foreground mt-1">{description}</p>}
          </div>
          <TextAction onClick={onClose} className="shrink-0">
            Fechar
          </TextAction>
        </header>

        <div data-modal-content className="flex-1 overflow-y-auto px-5 py-4 md:px-9">
          {children}
        </div>

        {footer && (
          <footer
            data-modal-footer
            className="border-border flex flex-wrap items-center justify-end gap-3 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-9"
          >
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
