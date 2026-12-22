'use client';

/**
 * UC-123 e UC-124 — a lista do sino.
 *
 * Fora de `w/[wsId]/` de propósito: notificação é do usuário. Quem está em
 * três espaços vê tudo numa lista só, com o espaço identificado em cada linha
 * quando houver mais de um.
 */

import { parseAsBoolean, useQueryStates } from 'nuqs';
import { Bell, CheckCheck } from 'lucide-react';
import { notificationSpec } from '@fina/contracts';
import { useMarkAllRead, useMarkRead, useNotifications } from '@/features/notifications/api';
import { useWorkspaces } from '@/features/workspaces/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
import { MoneyText } from '@/components/ui/money';
import { formatDateTime, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

export default function NotificationsPage() {
  const [{ naoLidas }, setState] = useQueryStates(
    { naoLidas: parseAsBoolean.withDefault(false) },
    { history: 'replace' },
  );

  const notifications = useNotifications(naoLidas);
  const workspaces = useWorkspaces();
  const markRead = useMarkRead();
  const markAllRead = useMarkAllRead();

  const items = notifications.data?.items ?? [];
  const unread = notifications.data?.unreadCount ?? 0;
  // O nome do espaço só aparece quando a pessoa tem mais de um: com um só,
  // repetir o nome em cada linha é ruído.
  const workspaceNames =
    (workspaces.data?.length ?? 0) > 1
      ? new Map(workspaces.data?.map((w) => [w.id, w.name]))
      : null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[1.375rem] leading-8 font-semibold tracking-tight">Notificações</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {unread > 0
              ? `${plural(unread, 'não lida', 'não lidas')}.`
              : notifications.data
                ? 'Tudo lido.'
                : 'O que o Fina quis avisar.'}
          </p>
        </div>
        {unread > 0 && (
          <Button
            variant="outline"
            onClick={() => void markAllRead.mutateAsync()}
            disabled={markAllRead.isPending}
          >
            <CheckCheck className="mr-2 size-4" aria-hidden />
            Marcar todas como lidas
          </Button>
        )}
      </header>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={naoLidas}
          onChange={(e) => void setState({ naoLidas: e.target.checked })}
          className="accent-primary size-4"
        />
        Mostrar só as não lidas
      </label>

      <LoadError queries={[notifications]} what="as notificações" />

      {notifications.isPending && <p className="text-muted-foreground text-sm">Carregando…</p>}

      {notifications.data && items.length === 0 && (
        <EmptyState
          icon={Bell}
          title={naoLidas ? 'Nenhuma não lida' : 'Nenhuma notificação ainda'}
          description="Avisos de previstos vencendo, previsão no vermelho e metas atingidas aparecem aqui."
        />
      )}

      <ul className="space-y-2">
        {items.map((n) => {
          const spec = notificationSpec(n.type);
          const naoLida = n.readAt === null;

          return (
            <li key={n.id}>
              <Card
                className={cn(
                  'flex flex-wrap items-start justify-between gap-3',
                  naoLida && 'border-primary/40',
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {n.title}
                    {naoLida && <Badge tone="neutral">nova</Badge>}
                  </p>
                  <p className="text-muted-foreground mt-1 text-sm">
                    <MoneyText>{n.body}</MoneyText>
                  </p>
                  <p className="text-muted-foreground mt-2 text-xs">
                    {formatDateTime(n.createdAt)}
                    {spec && ` · ${spec.label}`}
                    {workspaceNames && n.workspaceId && ` · ${workspaceNames.get(n.workspaceId)}`}
                  </p>
                </div>
                {naoLida && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void markRead.mutateAsync(n.id)}
                    disabled={markRead.isPending}
                  >
                    Marcar como lida
                  </Button>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
