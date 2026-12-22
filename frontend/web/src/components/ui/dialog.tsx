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
        // `backdrop-blur` além do escurecimento: o que está atrás continua
        // visível como contexto, mas deixa de competir pela leitura. Só o
        // preto a 40% ainda deixava a tabela atrás nítida o bastante para o
        // olho tentar lê-la.
        className="animate-fade-in absolute inset-0 bg-black/50 backdrop-blur-[2px]"
        onClick={onClose}
        tabIndex={-1}
      />
      <div
        className={cn(
          'bg-card border-border shadow-overlay animate-slide-up relative z-10 w-full max-w-md rounded-2xl border p-6',
          className,
        )}
      >
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {children && (
          <div className="text-muted-foreground mt-2 space-y-3 text-sm leading-5">{children}</div>
        )}
        {footer && <div className="mt-6 flex justify-end gap-2">{footer}</div>}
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
   * vermelho. Antes ele era azul — o mesmo botão de "Salvar" —, e a única
   * diferença entre confirmar e destruir era a palavra escrita nele.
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
