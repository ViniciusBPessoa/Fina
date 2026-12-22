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

import { useParams, usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo } from 'react';
import { NotificationBell } from '@/features/notifications/notification-bell';
import { useEventStream } from '@/features/notifications/use-event-stream';
import { ShortcutsProvider } from '@/features/shortcuts/shortcuts-provider';
import {
  ArrowLeftRight,
  BarChart3,
  CalendarClock,
  ClipboardPaste,
  CreditCard,
  FileUp,
  Home,
  LayoutGrid,
  PieChart,
  Plus,
  ReceiptText,
  Tags,
  Target,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useMe } from '@/features/auth/api';
import { AppShell, type NavGroup, type NavItem, type QuickAction } from '@/components/app-shell';
import { PrivacyToggle } from '@/components/privacy-toggle';
import { LoadError } from '@/components/ui/load-error';
import { UserMenu } from '@/components/user-menu';
import { WorkspaceSwitcher } from '@/components/workspace-switcher';
import { ApiError } from '@/lib/api-client';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const me = useMe();
  const params = useParams<{ wsId?: string }>();
  const wsId = params?.wsId;

  /**
   * Os destinos em três grupos, pela pergunta que cada um responde: o dia a
   * dia, para onde vou, e o que está cadastrado.
   *
   * ETAPA 12: "Sugestões" e "Fecho do mês" saíram do menu. Eram telas que se
   * visitam uma vez por mês — ou nunca, porque ninguém lembra que existem. O
   * conteúdo delas agora vai até a pessoa: aparece no Início quando há o que
   * mostrar, e continua a um toque de distância a partir dali e do
   * Planejamento. As rotas seguem existindo.
   */
  const nav = useMemo<NavGroup[]>(() => {
    if (!wsId) return [];

    return [
      {
        label: 'Dia a dia',
        items: [
          { href: `/w/${wsId}`, label: 'Início', icon: Home },
          { href: `/w/${wsId}/transacoes`, label: 'Extrato', icon: ReceiptText },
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
        ],
      },
      {
        label: 'Organizar',
        items: [
          { href: `/w/${wsId}/relatorios`, label: 'Relatórios', icon: BarChart3 },
          { href: `/w/${wsId}/categorias`, label: 'Categorias', icon: Tags },
          { href: `/w/${wsId}/importar`, label: 'Importar', icon: FileUp },
        ],
      },
    ];
  }, [wsId]);

  /** A barra de baixo do celular: os três destinos de todo dia, e o resto na gaveta. */
  const mobileTabs = useMemo<NavItem[]>(() => {
    if (!wsId) return [];
    return [
      { href: `/w/${wsId}`, label: 'Início', icon: Home },
      { href: `/w/${wsId}/transacoes`, label: 'Extrato', icon: ReceiptText },
      { href: `/w/${wsId}/planejamento`, label: 'Planejar', icon: CalendarClock },
      { href: '#mais', label: 'Mais', icon: LayoutGrid },
    ];
  }, [wsId]);

  /** O que o "+" oferece — as quatro formas de registrar dinheiro, e pagar a fatura. */
  const quickActions = useMemo<QuickAction[]>(() => {
    if (!wsId) return [];
    const base = `/w/${wsId}`;
    return [
      {
        href: `${base}/transacoes?novo=1`,
        label: 'Novo lançamento',
        description: 'Uma compra, um recebimento',
        icon: Plus,
      },
      {
        href: `${base}/transacoes?novo=1&tipo=TRANSFER`,
        label: 'Transferir entre contas',
        description: 'Dinheiro mudando de lugar',
        icon: ArrowLeftRight,
      },
      {
        href: `${base}/transacoes?colar=1`,
        label: 'Colar notificação do banco',
        description: 'O texto vira um lançamento pronto',
        icon: ClipboardPaste,
      },
      {
        href: `${base}/importar`,
        label: 'Importar extrato',
        description: 'OFX ou CSV do seu banco',
        icon: FileUp,
      },
    ];
  }, [wsId]);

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

  if (me.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center" role="status">
        <div className="flex flex-col items-center gap-4">
          <span className="bg-hero-gradient text-hero-foreground flex size-12 animate-pulse items-center justify-center rounded-2xl text-xl font-extrabold">
            F
          </span>
          <span className="sr-only">Carregando…</span>
        </div>
      </div>
    );
  }

  if (expired) return null;

  if (!me.data) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg items-center px-4">
        <LoadError queries={[me]} what="a sua conta" className="w-full" />
      </main>
    );
  }

  return (
    <AppShell
      nav={nav}
      mobileTabs={mobileTabs}
      quickActions={quickActions}
      heroHeader={Boolean(wsId) && pathname === `/w/${wsId}`}
      switcher={<WorkspaceSwitcher />}
      actions={
        <>
          <PrivacyToggle />
          <NotificationBell enabled={ready} />
          <UserMenu />
        </>
      }
    >
      <ShortcutsProvider wsId={wsId} enabled={ready} />
      {children}
    </AppShell>
  );
}
