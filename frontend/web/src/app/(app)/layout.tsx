'use client';

/**
 * Casca da área autenticada.
 *
 * A sessão é verificada aqui, e não em cada página: `useMe` falhando significa
 * que o cookie não vale mais. O `middleware.ts` já barrou quem não tem cookie
 * nenhum; este é o caso do cookie presente mas inválido.
 *
 * A navegação é montada a partir do `wsId` da URL. Fora de um espaço — na
 * criação de workspace, nas configurações da conta — ela some, porque os
 * destinos dela não existiriam.
 */

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo } from 'react';
import { NotificationBell } from '@/features/notifications/notification-bell';
import { useEventStream } from '@/features/notifications/use-event-stream';
import { ShortcutsProvider } from '@/features/shortcuts/shortcuts-provider';
import {
  BarChart3,
  CalendarCheck,
  CalendarClock,
  CreditCard,
  FileUp,
  Home,
  Lightbulb,
  PieChart,
  Receipt,
  Tags,
  Target,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useMe } from '@/features/auth/api';
import { AppShell, type NavGroup } from '@/components/app-shell';
import { UserMenu } from '@/components/user-menu';
import { WorkspaceSwitcher } from '@/components/workspace-switcher';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const me = useMe();
  const params = useParams<{ wsId?: string }>();

  /**
   * Os destinos em três grupos, pela pergunta que cada um responde: como
   * estou, para onde vou, e o que está cadastrado.
   *
   * A ordem dentro de cada grupo é a da frequência de uso, e os quatro
   * primeiros itens do primeiro grupo são exatamente os que cabem na barra do
   * celular — por isso "Lançamentos" vem antes de "Planejamento" e "Cartões"
   * subiu para o primeiro grupo: pagar a fatura é rotina, não cadastro.
   */
  const nav = useMemo<NavGroup[]>(() => {
    const wsId = params?.wsId;
    if (!wsId) return [];

    return [
      {
        label: 'Dia a dia',
        items: [
          { href: `/w/${wsId}`, label: 'Início', icon: Home },
          { href: `/w/${wsId}/transacoes`, label: 'Lançamentos', icon: Receipt },
          { href: `/w/${wsId}/cartoes`, label: 'Cartões', icon: CreditCard },
          { href: `/w/${wsId}/contas`, label: 'Contas', icon: Wallet },
        ],
      },
      {
        label: 'Planejar',
        items: [
          { href: `/w/${wsId}/planejamento`, label: 'Planejamento', icon: CalendarClock },
          { href: `/w/${wsId}/previsao`, label: 'Previsão', icon: TrendingUp },
          { href: `/w/${wsId}/orcamentos`, label: 'Orçamentos', icon: PieChart },
          { href: `/w/${wsId}/metas`, label: 'Metas', icon: Target },
          { href: `/w/${wsId}/fecho`, label: 'Fecho do mês', icon: CalendarCheck },
        ],
      },
      {
        label: 'Organizar',
        items: [
          { href: `/w/${wsId}/relatorios`, label: 'Relatórios', icon: BarChart3 },
          { href: `/w/${wsId}/sugestoes`, label: 'Sugestões', icon: Lightbulb },
          { href: `/w/${wsId}/categorias`, label: 'Categorias', icon: Tags },
          { href: `/w/${wsId}/importar`, label: 'Importar', icon: FileUp },
        ],
      },
    ];
  }, [params?.wsId]);

  useEffect(() => {
    if (me.isError) router.replace('/login');
  }, [me.isError, router]);

  // O SSE vive no LAYOUT, não em cada tela: uma conexão por aba, que sobrevive
  // à navegação entre telas. Montá-lo numa página o derrubaria e reabriria a
  // cada clique no menu.
  useEventStream(!me.isPending && !me.isError);

  if (me.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center" role="status">
        <div className="text-muted-foreground flex items-center gap-2.5 text-sm">
          <span className="border-muted-foreground/30 border-t-primary size-4 animate-spin rounded-full border-2" />
          Carregando…
        </div>
      </div>
    );
  }

  if (me.isError) return null;

  return (
    <AppShell
      nav={nav}
      switcher={<WorkspaceSwitcher />}
      newTransactionHref={params?.wsId ? `/w/${params.wsId}/transacoes?novo=1` : undefined}
      actions={
        <>
          <NotificationBell enabled={!me.isPending && !me.isError} />
          <UserMenu />
        </>
      }
    >
      <ShortcutsProvider wsId={params?.wsId} enabled={!me.isPending && !me.isError} />
      {children}
    </AppShell>
  );
}
