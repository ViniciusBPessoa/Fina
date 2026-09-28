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
  CalendarClock,
  CreditCard,
  FileUp,
  Home,
  PieChart,
  Receipt,
  Tags,
  Target,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useMe } from '@/features/auth/api';
import { AppShell, type NavItem } from '@/components/app-shell';
import { ThemeToggle } from '@/components/theme-toggle';
import { UserMenu } from '@/components/user-menu';
import { WorkspaceSwitcher } from '@/components/workspace-switcher';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const me = useMe();
  const params = useParams<{ wsId?: string }>();

  const nav = useMemo<NavItem[]>(() => {
    const wsId = params?.wsId;
    if (!wsId) return [];

    return [
      { href: `/w/${wsId}`, label: 'Início', icon: Home },
      { href: `/w/${wsId}/transacoes`, label: 'Lançamentos', icon: Receipt },
      { href: `/w/${wsId}/planejamento`, label: 'Planejamento', icon: CalendarClock },
      { href: `/w/${wsId}/previsao`, label: 'Previsão', icon: TrendingUp },
      { href: `/w/${wsId}/metas`, label: 'Metas', icon: Target },
      { href: `/w/${wsId}/orcamentos`, label: 'Orçamentos', icon: PieChart },
      { href: `/w/${wsId}/relatorios`, label: 'Relatórios', icon: BarChart3 },
      { href: `/w/${wsId}/cartoes`, label: 'Cartões', icon: CreditCard },
      { href: `/w/${wsId}/contas`, label: 'Contas', icon: Wallet },
      { href: `/w/${wsId}/categorias`, label: 'Categorias', icon: Tags },
      { href: `/w/${wsId}/importar`, label: 'Importar', icon: FileUp },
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
      <div className="flex min-h-dvh items-center justify-center">
        <div className="text-muted-foreground text-sm">Carregando…</div>
      </div>
    );
  }

  if (me.isError) return null;

  return (
    <AppShell
      nav={nav}
      header={
        <>
          <div className="flex items-center gap-3">
            <span className="font-semibold tracking-tight">Fina</span>
            <span className="text-muted-foreground">/</span>
            <WorkspaceSwitcher />
          </div>
          <div className="flex items-center gap-2">
            <NotificationBell enabled={!me.isPending && !me.isError} />
            <ThemeToggle />
            <UserMenu />
          </div>
        </>
      }
    >
      <ShortcutsProvider wsId={params?.wsId} enabled={!me.isPending && !me.isError} />
      {children}
    </AppShell>
  );
}
