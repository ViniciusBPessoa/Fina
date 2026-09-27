'use client';

import Link from 'next/link';
import { Receipt, Settings2, Tags, Users, Wallet } from 'lucide-react';
import { useWorkspace } from '@/providers/workspace-provider';
import { formatCents, plural } from '@/lib/format';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { useAccounts } from '@/features/accounts/api';

/**
 * Página inicial do espaço — ETAPA 3.
 *
 * O dashboard de verdade toma este lugar na etapa 7, com orçamento, gráficos e
 * comparação com o previsto. Por enquanto ela mostra o número que passou a
 * existir agora — o patrimônio — e os caminhos para as telas novas.
 */
export default function WorkspaceHomePage() {
  const ws = useWorkspace();
  const accounts = useAccounts(ws.workspaceId);

  const ROLE_LABEL = {
    OWNER: 'responsável pelo espaço',
    EDITOR: 'pode lançar e editar',
    VIEWER: 'somente leitura',
  } as const;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{ws.name}</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Você é {ROLE_LABEL[ws.role]} · moeda {ws.currency}
        </p>
      </div>

      {accounts.data && (
        <Card className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <CardTitle>Patrimônio</CardTitle>
            <CardDescription className="mt-1">
              {accounts.data.accounts.length === 0
                ? 'Cadastre uma conta para começar a acompanhar.'
                : `Soma de ${plural(accounts.data.accounts.filter((a) => a.includeInTotal).length, 'conta', 'contas')}.`}
            </CardDescription>
          </div>
          <p
            className={`text-2xl font-semibold tabular-nums ${
              accounts.data.totals.netWorthCents < 0 ? 'text-expense' : ''
            }`}
          >
            {formatCents(accounts.data.totals.netWorthCents, ws.currency)}
          </p>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Tile
          href={`/w/${ws.workspaceId}/transacoes`}
          icon={Receipt}
          title="Lançamentos"
          description="Registrar o que entrou e o que saiu, e achar qualquer coisa depois."
        />
        <Tile
          href={`/w/${ws.workspaceId}/contas`}
          icon={Wallet}
          title="Contas"
          description="Saldo por conta, acerto com o banco e evolução no tempo."
        />
        <Tile
          href={`/w/${ws.workspaceId}/categorias`}
          icon={Tags}
          title="Categorias e etiquetas"
          description="Como os seus gastos são classificados."
        />
        <Tile
          href={`/w/${ws.workspaceId}/workspace`}
          icon={Users}
          title="Membros e convites"
          description="Quem tem acesso a este espaço, com qual papel."
        />
        <Tile
          href="/configuracoes"
          icon={Settings2}
          title="Sua conta"
          description="Perfil, senha e dispositivos conectados."
        />
      </div>

      <Card>
        <CardTitle>O que vem a seguir</CardTitle>
        <CardDescription className="mt-1">
          Etapa 4: planejamento — dizer o que <em>vai</em> acontecer e acertar as contas com a
          realidade mês a mês.
        </CardDescription>
      </Card>
    </div>
  );
}

function Tile({
  href,
  icon: Icon,
  title,
  description,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
}) {
  return (
    <Link href={href}>
      <Card className="hover:border-primary/40 h-full transition">
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4" />
          {title}
        </CardTitle>
        <CardDescription className="mt-1">{description}</CardDescription>
      </Card>
    </Link>
  );
}
