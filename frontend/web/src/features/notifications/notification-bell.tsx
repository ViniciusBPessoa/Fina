'use client';

/**
 * O sino (UC-123).
 *
 * Só o CONTADOR é buscado aqui, não a lista: o sino aparece em toda tela e a
 * lista só interessa a quem clica. Trazer o texto de trinta notificações a
 * cada navegação seria carregar o que ninguém vai ler.
 *
 * O número é limitado a "9+" porque o balão precisa caber num círculo de 18px,
 * e a diferença entre 14 e 37 não avisadas não muda nada para quem olha.
 */

import Link from 'next/link';
import { Bell } from 'lucide-react';
import { useUnreadCount } from './api';
import { cn } from '@/lib/utils';

export function NotificationBell({ enabled }: { enabled: boolean }) {
  const unread = useUnreadCount(enabled);
  const count = unread.data?.unreadCount ?? 0;

  return (
    <Link
      href="/notificacoes"
      className="hover:bg-accent relative grid size-9 place-items-center rounded-md"
      aria-label={count > 0 ? `Notificações: ${count} não lidas` : 'Notificações: nenhuma não lida'}
    >
      <Bell className="size-4" aria-hidden />
      {count > 0 && (
        <span
          className={cn(
            'bg-expense text-primary-foreground absolute -top-0.5 -right-0.5',
            'grid min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-medium',
          )}
          aria-hidden
        >
          {count > 9 ? '9+' : count}
        </span>
      )}
    </Link>
  );
}
