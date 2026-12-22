'use client';

/**
 * Diálogo central, para confirmar o que não se desfaz sozinho: apagar uma
 * conta, apagar uma categoria em uso, apagar vários lançamentos de uma vez.
 *
 * Fica separado do `Sheet` porque o gesto é outro: o painel lateral é para
 * trabalhar, o diálogo é para parar e decidir.
 */

import { useEffect } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export function Dialog({ open, onClose, title, children, footer, className }: DialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      // Acima da barra de baixo do celular, como o `Sheet`, e acima do próprio
      // `Sheet`, para a confirmação que nasce de dentro de um painel.
      className="fixed inset-0 z-70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="Fechar"
        // O fundo da página quase fechado, e não um preto translúcido: o que está
        // atrás some, e sobra a pergunta.
        className="animate-fade-in bg-background/90 absolute inset-0"
        onClick={onClose}
        tabIndex={-1}
      />
      <div
        className={cn(
          'bg-background border-foreground animate-open relative z-10 max-h-full w-full max-w-lg overflow-y-auto border-2 p-6 sm:p-8',
          className,
        )}
      >
        <h2 className="font-title text-[1.4rem] leading-tight tracking-tight">{title}</h2>
        {children && <div className="text-muted-foreground mt-3 space-y-3">{children}</div>}
        {footer && (
          <div className="mt-7 flex flex-wrap items-center justify-end gap-3">{footer}</div>
        )}
      </div>
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  pending?: boolean;
  /**
   * Quase tudo que passa por aqui apaga alguma coisa, então o padrão é o botão
   * da cor de erro, e não o mesmo de "Salvar".
   */
  destructive?: boolean;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirmar',
  pending,
  destructive = true,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant={destructive ? 'danger' : 'primary'}
            onClick={onConfirm}
            disabled={pending}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {message}
    </Dialog>
  );
}
