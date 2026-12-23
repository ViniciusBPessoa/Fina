'use client';

/**
 * UC-123 e UC-124 — a lista do sino.
 *
 * Fora de `w/[wsId]/` de propósito: notificação é do usuário. Quem está em
 * três espaços vê tudo numa lista só, com o espaço identificado em cada linha
 * quando houver mais de um.
 */

import { parseAsBoolean, useQueryStates } from 'nuqs';
import { notificationSpec } from '@fina/contracts';
import { useMarkAllRead, useMarkRead, useNotifications } from '@/features/notifications/api';
import { useWorkspaces } from '@/features/workspaces/api';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LoadError } from '@/components/ui/load-error';
import { MoneyText } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { Segmented } from '@/components/ui/segmented';
import { SkeletonRows } from '@/components/ui/skeleton';
import { formatDateTime, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { TextAction } from '@/components/ui/text-action';
import { Page } from '@/components/ui/page';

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
    <Page className="space-y-10">
      <PageHeader
        title="Avisos"
        description={
          unread > 0
            ? `${plural(unread, 'aviso não lido', 'avisos não lidos')}.`
            : notifications.data
              ? 'Tudo lido.'
              : 'O que o Fina quis avisar.'
        }
        actions={
          unread > 0 && (
            <Button
              variant="outline"
              onClick={() => void markAllRead.mutateAsync()}
              disabled={markAllRead.isPending}
            >
              Marcar tudo como lido
            </Button>
          )
        }
      />

      <Segmented
        label="Quais avisos mostrar"
        value={naoLidas ? 'novos' : 'todos'}
        onChange={(value) => void setState({ naoLidas: value === 'novos' })}
        options={[
          { value: 'todos', label: 'Todos' },
          { value: 'novos', label: 'Não lidos' },
        ]}
      />

      <LoadError queries={[notifications]} what="as notificações" />

      {notifications.isPending && <SkeletonRows rows={4} />}

      {notifications.data && items.length === 0 && (
        <EmptyState
          title={naoLidas ? 'Nenhum aviso por ler' : 'Nenhum aviso ainda'}
          description="Avisos de previstos vencendo, previsão no vermelho e metas atingidas aparecem aqui."
        />
      )}

      <ul className="space-y-8">
        {items.map((n) => {
          const spec = notificationSpec(n.type);
          const naoLida = n.readAt === null;

          return (
            <li key={n.id}>
              <p className="text-muted-foreground text-sm">
                {formatDateTime(n.createdAt)}
                {spec && `, ${spec.label.toLowerCase()}`}
                {workspaceNames &&
                  n.workspaceId &&
                  `, em ${workspaceNames.get(n.workspaceId) ?? 'outro espaço'}`}
              </p>
              {/* O negrito é o "não lido", e o texto ao lado diz o mesmo para
                  quem não vê o peso da letra. */}
              <h2 className={cn('type-lead', naoLida && 'font-bold')}>
                {n.title}
                {naoLida && <span className="sr-only"> (não lido)</span>}
              </h2>
              <p className="max-w-prose">
                <MoneyText>{n.body}</MoneyText>
              </p>
              {naoLida && (
                <TextAction
                  size="sm"
                  onClick={() => void markRead.mutateAsync(n.id)}
                  disabled={markRead.isPending}
                >
                  Marcar como lido
                </TextAction>
              )}
            </li>
          );
        })}
      </ul>
    </Page>
  );
}
