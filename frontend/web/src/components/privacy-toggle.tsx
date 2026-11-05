'use client';

import { Eye, EyeOff } from 'lucide-react';
import { usePrivacy } from '@/providers/privacy-provider';

/**
 * O olho do topo: esconde e mostra todos os valores de uma vez.
 *
 * O ícone mostra o ESTADO (olho aberto = valores à mostra), e o rótulo diz a
 * AÇÃO — é a convenção dos apps de banco, e a que a pessoa já conhece.
 */
export function PrivacyToggle() {
  const { hidden, toggle } = usePrivacy();

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={hidden}
      aria-label={hidden ? 'Mostrar valores' : 'Ocultar valores'}
      title={hidden ? 'Mostrar valores' : 'Ocultar valores'}
      className="grid size-10 place-items-center rounded-full transition-colors hover:bg-current/10"
    >
      {hidden ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
    </button>
  );
}
