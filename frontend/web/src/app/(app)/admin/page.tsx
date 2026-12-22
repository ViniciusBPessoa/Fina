'use client';

/**
 * UC-128 a UC-133 — administração do sistema.
 *
 * Esta tela **não mostra dinheiro de ninguém**, e isso é um critério de
 * aceite, não uma escolha de layout. `ADMIN` cuida de contas, cadastro e saúde
 * do sistema; para ver as finanças de um espaço é preciso ser membro dele, e
 * isso vale para o administrador como vale para qualquer um (§7.17).
 *
 * O painel de saúde mostra o que falha em SILÊNCIO: outbox pendente denuncia
 * um relay parado, e a última execução de cada cron denuncia um job que
 * morreu. Serviço fora do ar a gente descobre na hora; cron que parou às três
 * da manhã, não.
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Activity, KeyRound, RefreshCw, ShieldAlert } from 'lucide-react';
import { useMe } from '@/features/auth/api';
import {
  useAdminSettings,
  useAdminUsers,
  useDlq,
  useReplayDlq,
  useResetLink,
  useSetRegistration,
  useSetUserActive,
  useSystemHealth,
} from '@/features/admin/api';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { LoadError } from '@/components/ui/load-error';
import { formatDateTime, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

export default function AdminPage() {
  const me = useMe();
  const router = useRouter();

  // A rota é protegida no servidor; isto evita mostrar a casca da tela para
  // quem vai receber 403 em toda requisição dentro dela.
  useEffect(() => {
    if (me.data && me.data.user.role !== 'ADMIN') router.replace('/');
  }, [me.data, router]);

  if (!me.data || me.data.user.role !== 'ADMIN') return null;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[1.375rem] leading-8 font-semibold tracking-tight">Administração</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Contas, cadastro e saúde do sistema. Nenhum dado financeiro aparece aqui — para ver as
          finanças de um espaço é preciso ser membro dele.
        </p>
      </header>

      <SystemCard />
      <RegistrationCard />
      <UsersCard currentUserId={me.data.user.id} />
      <DlqCard />
    </div>
  );
}

/** UC-132. */
function SystemCard() {
  const health = useSystemHealth();
  const data = health.data;

  if (!data) return <LoadError queries={[health]} what="a saúde do sistema" />;

  const problems = [
    !data.natsConnected && 'o NATS não respondeu',
    data.stuckOutbox > 0 && `${plural(data.stuckOutbox, 'evento parado', 'eventos parados')}`,
    data.jobs.some((job) => job.failures > 0) && 'algum cron falhou na última execução',
  ].filter(Boolean) as string[];

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <CardTitle>Saúde do sistema</CardTitle>
          <CardDescription className="mt-1">Atualiza sozinho a cada 15 segundos.</CardDescription>
        </div>
        <Badge tone={problems.length === 0 ? 'income' : 'expense'}>
          {problems.length === 0 ? 'Tudo de pé' : 'Precisa de atenção'}
        </Badge>
      </div>

      {problems.length > 0 && (
        <Alert tone="error" className="mt-4">
          {problems.join(' · ')}
        </Alert>
      )}

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <Stat label="NATS" value={data.natsConnected ? 'conectado' : 'sem resposta'} />
        <Stat
          label="Mensagens no stream"
          // `null` é desconhecido, não zero: mostrar "0" para um broker fora
          // do ar diria exatamente o contrário do que está acontecendo.
          value={data.streamMessages === null ? '—' : String(data.streamMessages)}
        />
        <Stat
          label="Na fila de erro"
          value={data.dlqMessages === null ? '—' : String(data.dlqMessages)}
        />
        <Stat label="Outbox pendente" value={String(data.pendingOutbox)} />
        <Stat label="Parados há 10 min" value={String(data.stuckOutbox)} />
        <Stat
          label="No sistema"
          value={`${data.counts.users} · ${data.counts.workspaces} · ${data.counts.transactions}`}
          hint="usuários · espaços · lançamentos"
        />
      </dl>

      <div className="border-border mt-5 border-t pt-4">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <Activity className="size-4" aria-hidden />
          Últimas execuções dos crons
        </h3>

        {data.jobs.length === 0 ? (
          <p className="text-muted-foreground mt-2 text-sm">
            Nenhum cron rodou ainda desde a última subida.
          </p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {data.jobs.map((job) => (
              <li key={job.name} className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-mono text-xs">{job.name}</span>
                <span className="flex items-center gap-2">
                  {job.detail && (
                    <span className="text-muted-foreground text-xs">{job.detail}</span>
                  )}
                  <span className="text-muted-foreground text-xs">
                    {formatDateTime(job.finishedAt ?? job.startedAt)}
                  </span>
                  <Badge tone={job.ok ? 'income' : 'expense'}>
                    {job.ok
                      ? 'ok'
                      : `falhou ${plural(job.failures, 'vez seguida', 'vezes seguidas')}`}
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}

/** UC-130. */
function RegistrationCard() {
  const settings = useAdminSettings();
  const change = useSetRegistration();
  const open = settings.data?.allowRegistration ?? false;

  return (
    <Card>
      <CardTitle>Cadastro de novas contas</CardTitle>
      <CardDescription className="mt-1">
        Com o cadastro fechado, o convite continua funcionando — quem foi convidado ainda consegue
        criar a conta.
      </CardDescription>

      <LoadError queries={[settings]} what="esta configuração" className="mt-4" />

      <div className={cn('mt-4 flex items-center gap-3', !settings.data && 'hidden')}>
        <Button
          variant={open ? 'primary' : 'outline'}
          onClick={() => change.mutate(true)}
          disabled={change.isPending}
        >
          Aberto
        </Button>
        <Button
          variant={open ? 'outline' : 'primary'}
          onClick={() => change.mutate(false)}
          disabled={change.isPending}
        >
          Fechado
        </Button>
        {settings.data?.updatedAt && (
          <span className="text-muted-foreground text-xs">
            alterado em {formatDateTime(settings.data.updatedAt)}
          </span>
        )}
      </div>
    </Card>
  );
}

/** UC-128, UC-129 e UC-131. */
function UsersCard({ currentUserId }: { currentUserId: string }) {
  const users = useAdminUsers();
  const setActive = useSetUserActive();
  const resetLink = useResetLink();
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);

  return (
    <Card className="p-0">
      <div className="p-6 pb-3">
        <CardTitle>Usuários</CardTitle>
        <CardDescription className="mt-1">
          Desativar tira o acesso na hora — as sessões abertas são revogadas junto — e mantém todos
          os dados.
        </CardDescription>
      </div>

      {link && (
        <div className="px-6 pb-3">
          <Alert tone="info">
            <strong>Link de redefinição para {link.email}</strong>
            <br />
            <code className="text-xs break-all">{link.url}</code>
            <br />
            Ele vale por uma hora e só funciona uma vez. Entregue por um canal seguro.
          </Alert>
        </div>
      )}

      <div className="px-6 pb-3 empty:hidden">
        <LoadError queries={[users]} what="os usuários" />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-sm">
          <thead className="border-border text-muted-foreground border-b text-left">
            <tr>
              <th className="px-6 py-3 font-medium">Pessoa</th>
              <th className="px-6 py-3 font-medium">Espaços</th>
              <th className="px-6 py-3 font-medium">Último acesso</th>
              <th className="px-6 py-3 text-right font-medium">Ações</th>
            </tr>
          </thead>
          <tbody>
            {users.data?.users.map((user) => (
              <tr
                key={user.id}
                className={cn(
                  'border-border border-b last:border-0',
                  !user.isActive && 'opacity-60',
                )}
              >
                <td className="px-6 py-3">
                  <span className="font-medium">{user.name}</span>
                  {user.role === 'ADMIN' && (
                    <Badge tone="warning" className="ml-2">
                      admin
                    </Badge>
                  )}
                  {!user.isActive && (
                    <Badge tone="expense" className="ml-2">
                      desativado
                    </Badge>
                  )}
                  <p className="text-muted-foreground text-xs">{user.email}</p>
                </td>
                <td className="px-6 py-3 tabular-nums">{user.workspaceCount}</td>
                <td className="text-muted-foreground px-6 py-3 text-xs">
                  {user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'nunca entrou'}
                </td>
                <td className="px-6 py-3">
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        resetLink.mutate(user.id, {
                          onSuccess: (result) => setLink({ email: result.email, url: result.url }),
                        })
                      }
                    >
                      <KeyRound className="mr-1 size-3.5" aria-hidden />
                      Link de senha
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      // Desativar a si mesmo deixaria a instalação sem
                      // ninguém que possa reabrir a porta.
                      disabled={user.id === currentUserId || setActive.isPending}
                      onClick={() => setActive.mutate({ id: user.id, isActive: !user.isActive })}
                    >
                      {user.isActive ? 'Desativar' : 'Reativar'}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** UC-133. */
function DlqCard() {
  const dlq = useDlq();
  const replay = useReplayDlq();
  const [result, setResult] = useState<string | null>(null);

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <CardTitle>Eventos que falharam</CardTitle>
          <CardDescription className="mt-1">
            Mensagens que esgotaram as cinco tentativas. Reprocessar é seguro: o consumer recusa o
            que já foi processado.
          </CardDescription>
        </div>
        <ShieldAlert className="text-muted-foreground size-5 shrink-0" aria-hidden />
      </div>

      {result && (
        <Alert tone="info" className="mt-4">
          {result}
        </Alert>
      )}

      <LoadError queries={[dlq]} what="os eventos" className="mt-4" />

      {dlq.data && dlq.data.messages.length === 0 ? (
        <p className="text-muted-foreground mt-4 text-sm">Nada falhou. É o esperado.</p>
      ) : (
        <ul className="mt-4 space-y-2 text-sm">
          {dlq.data?.messages.map((message) => (
            <li
              key={message.id}
              className="border-border flex flex-wrap items-start justify-between gap-3 border-t pt-2 first:border-t-0"
            >
              <div className="min-w-0">
                <p className="font-mono text-xs">{message.subject}</p>
                <p className="text-muted-foreground text-xs">
                  {message.consumer} · {formatDateTime(message.failedAt)}
                </p>
                {message.error && <p className="text-expense mt-1 text-xs">{message.error}</p>}
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={replay.isPending}
                onClick={() =>
                  replay.mutate(message.id, {
                    onSuccess: (outcome) =>
                      setResult(
                        outcome.alreadyProcessed
                          ? 'Republicada. Este evento já tinha sido processado, então nada foi refeito — é o comportamento correto.'
                          : 'Republicada. O consumer vai processá-la na próxima entrega.',
                      ),
                  })
                }
              >
                <RefreshCw className="mr-1 size-3.5" aria-hidden />
                Reprocessar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
