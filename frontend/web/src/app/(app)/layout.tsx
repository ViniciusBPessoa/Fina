'use client';

/**
 * Casca da área autenticada.
 *
 * A sessão é verificada aqui, e não em cada página: `useMe` falhando significa
 * que o cookie não vale mais. O `middleware.ts` já barrou quem não tem cookie
 * nenhum; este é o caso do cookie presente mas inválido.
 *
 * A navegação é montada a partir do `wsId` da URL. Fora de um espaço (avisos,
 * configurações da conta) ela aponta para o último aberto: sem isso, essas telas
 * eram um beco, e só se saía delas pelo logo. Quem não tem espaço nenhum vê só o
 * pé do menu.
 */

import { CalendarDays, House, List, Plus, Wallet } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo } from 'react';
import { AppShell, type MainNavItem, type NavGroup } from '@/components/app-shell';
import { Logo } from '@/components/brand';
import { MenuFooter } from '@/components/menu-footer';
import { LoadError } from '@/components/ui/load-error';
import { useMe } from '@/features/auth/api';
import { useUnreadCount } from '@/features/notifications/api';
import { useEventStream } from '@/features/notifications/use-event-stream';
import { ShortcutsProvider } from '@/features/shortcuts/shortcuts-provider';
import { useWorkspaces } from '@/features/workspaces/api';
import { ApiError } from '@/lib/api-client';
import { lastWorkspaceId } from '@/providers/workspace-provider';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const me = useMe();
  const params = useParams<{ wsId?: string }>();
  const wsId = params?.wsId;
  const memberships = me.data?.memberships;
  const navId = useMemo(() => {
    if (wsId || !memberships) return wsId;
    const last = lastWorkspaceId();
    return (memberships.find((m) => m.workspaceId === last) ?? memberships[0])?.workspaceId;
  }, [wsId, memberships]);

  /**
   * As colunas de "Tudo", pela direção do olhar: o dia a dia, para a frente,
   * para trás, e o que se arruma de vez em quando. "Fecho do mês" e "Sugestões"
   * também aparecem no Início quando há o que mostrar.
   */
  const nav = useMemo<NavGroup[]>(() => {
    if (!navId) return [];
    const base = `/w/${navId}`;

    return [
      {
        label: 'Dia a dia',
        items: [
          { href: base, label: 'Início' },
          { href: `${base}/transacoes`, label: 'Extrato' },
          { href: `${base}/cartoes`, label: 'Cartões' },
          { href: `${base}/contas`, label: 'Contas' },
        ],
      },
      {
        label: 'Para a frente',
        items: [
          { href: `${base}/planejamento`, label: 'Planejamento' },
          { href: `${base}/previsao`, label: 'Previsão' },
          { href: `${base}/orcamentos`, label: 'Orçamentos' },
          { href: `${base}/metas`, label: 'Metas' },
        ],
      },
      {
        label: 'Para trás',
        items: [
          { href: `${base}/relatorios`, label: 'Relatórios' },
          { href: `${base}/fecho`, label: 'Fecho do mês' },
          { href: `${base}/sugestoes`, label: 'Sugestões' },
        ],
      },
      {
        label: 'Arrumar',
        items: [
          { href: `${base}/categorias`, label: 'Categorias' },
          { href: `${base}/importar`, label: 'Importar extrato' },
          { href: `${base}/transacoes?colar=1`, label: 'Colar notificação' },
          { href: `${base}/transacoes?novo=1&tipo=TRANSFER`, label: 'Transferir entre contas' },
        ],
      },
    ];
  }, [navId]);

  // Só o 401 é sessão que não vale mais. API fora do ar também cai em
  // `isError`, e mandar para o login quem está com a sessão boa faria a pessoa
  // digitar a senha para levar outro erro.
  const expired = me.error instanceof ApiError && me.error.status === 401;
  const ready = me.data !== undefined && !expired;

  useEffect(() => {
    if (expired) router.replace('/login');
  }, [expired, router]);

  // O SSE vive no LAYOUT, não em cada tela: uma conexão por aba, que sobrevive
  // à navegação entre telas. Montá-lo numa página o derrubaria e reabriria a
  // cada clique no menu.
  useEventStream(ready);

  // Só o CONTADOR é buscado aqui, não a lista: ele aparece em toda tela, e a
  // lista só interessa a quem a abre (UC-123).
  const unread = useUnreadCount(ready);
  const workspaces = useWorkspaces();

  if (me.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center" role="status">
        <Logo className="h-10 animate-pulse" />
        <span className="sr-only">Carregando…</span>
      </div>
    );
  }

  if (expired) return null;

  if (!me.data) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg items-center px-5">
        <LoadError queries={[me]} what="a sua conta" className="w-full" />
      </main>
    );
  }

  const current = workspaces.data?.find((workspace) => workspace.id === wsId);
  // Fora de um espaço vale o papel no último aberto. Enquanto a lista não chega,
  // Lançar aparece: ele some para quem só lê, e não pisca para quem escreve.
  const role = workspaces.data?.find((workspace) => workspace.id === navId)?.role;
  const main: MainNavItem[] = navId
    ? [
        { href: `/w/${navId}`, label: 'Início', icon: House },
        { href: `/w/${navId}/transacoes`, label: 'Extrato', icon: List },
        ...(role === 'VIEWER'
          ? []
          : [{ href: `/w/${navId}/lancar`, label: 'Lançar', icon: Plus, action: true }]),
        { href: `/w/${navId}/planejamento`, label: 'Planejamento', icon: CalendarDays },
        { href: `/w/${navId}/contas`, label: 'Contas', icon: Wallet },
      ]
    : [];
  // Com um espaço só, o nome dele não informa nada.
  const several = (workspaces.data?.length ?? 0) > 1;

  return (
    <AppShell
      nav={nav}
      main={main}
      place={several ? current?.name : null}
      unread={unread.data?.unreadCount ?? 0}
      menuFooter={<MenuFooter />}
    >
      <ShortcutsProvider wsId={wsId} enabled={ready} />
      {children}
    </AppShell>
  );
}
