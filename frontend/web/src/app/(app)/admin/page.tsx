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
import { Card, CardDescription } from '@/components/ui/card';
import { LoadError } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { Segmented } from '@/components/ui/segmented';
import { formatDateTime, plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { SectionTitle } from '@/components/ui/section-title';
import { Page } from '@/components/ui/page';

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
    <Page width="list" className="space-y-16">
      <PageHeader
        title="Administração"
        description="Contas, cadastro e saúde do sistema. Nenhum dado financeiro aparece aqui: para ver as finanças de um espaço é preciso ser membro dele."
      />

      <SystemCard />
      <RegistrationCard />
      <UsersCard currentUserId={me.data.user.id} />
      <DlqCard />
    </Page>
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
      <div className="flex flex-wrap items-baseline justify-between gap-x-6">
        <div>
          <SectionTitle>Saúde do sistema</SectionTitle>
          <CardDescription className="mt-1">Atualiza sozinho a cada 15 segundos.</CardDescription>
        </div>
        <Badge tone={problems.length === 0 ? 'strong' : 'danger'} className="text-base">
          {problems.length === 0 ? 'Tudo de pé' : 'Precisa de atenção'}
        </Badge>
      </div>

      {problems.length > 0 && (
        <Alert tone="error" className="mt-4">
          {problems.join('; ')}
        </Alert>
      )}

      <dl className="mt-5 grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-3">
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
        <Stat label="Usuários" value={String(data.counts.users)} />
        <Stat label="Espaços" value={String(data.counts.workspaces)} />
        <Stat label="Lançamentos" value={String(data.counts.transactions)} />
      </dl>

      <div className="mt-8">
        <h3 className="font-title type-lead">Últimas execuções dos crons</h3>

        {data.jobs.length === 0 ? (
          <p className="text-muted-foreground mt-2">
            Nenhum cron rodou ainda desde a última subida.
          </p>
        ) : (
          <ul className="mt-2 space-y-1">
            {data.jobs.map((job) => (
              <li key={job.name} className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="break-all">{job.name}</span>
                <span className="text-muted-foreground text-sm">
                  {job.detail && `${job.detail}, `}
                  {formatDateTime(job.finishedAt ?? job.startedAt)}{' '}
                  <Badge tone={job.ok ? 'strong' : 'danger'} className="text-sm">
                    {job.ok
                      ? 'deu certo'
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd>{value}</dd>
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
      <SectionTitle>Cadastro de novas contas</SectionTitle>
      <CardDescription className="mt-1">
        Com o cadastro fechado, o convite continua funcionando: quem foi convidado ainda consegue
        criar a conta.
      </CardDescription>

      <LoadError queries={[settings]} what="esta configuração" className="mt-4" />

      {settings.data && (
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1">
          <Segmented
            label="Cadastro de novas contas"
            value={open ? 'aberto' : 'fechado'}
            onChange={(value) => change.mutate(value === 'aberto')}
            options={[
              { value: 'aberto', label: 'Aberto' },
              { value: 'fechado', label: 'Fechado' },
            ]}
          />
          {settings.data.updatedAt && (
            <span className="text-muted-foreground text-sm">
              alterado em {formatDateTime(settings.data.updatedAt)}
            </span>
          )}
        </div>
      )}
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
    <Card>
      <SectionTitle>Usuários</SectionTitle>
      <CardDescription className="mt-1 mb-4">
        Desativar tira o acesso na hora, encerra as sessões abertas e mantém todos os dados.
      </CardDescription>

      {link && (
        <Alert tone="info" className="mb-4">
          <strong>Link de redefinição para {link.email}</strong>
          <br />
          <code className="font-[inherit] text-sm break-all">{link.url}</code>
          <br />
          Ele vale por uma hora e só funciona uma vez. Entregue por um canal seguro.
        </Alert>
      )}

      <LoadError queries={[users]} what="os usuários" />

      <ul className="space-y-5">
        {users.data?.users.map((user) => (
          <li
            key={user.id}
            className="flex flex-wrap items-baseline justify-between gap-x-8 md:flex-nowrap"
          >
            <div className="min-w-0">
              <p className={cn('break-words', !user.isActive && 'text-muted-foreground')}>
                {user.name}
                {user.role === 'ADMIN' && (
                  <Badge className="text-sm"> administra a instalação</Badge>
                )}
                {!user.isActive && (
                  <Badge tone="danger" className="text-sm">
                    {' '}
                    desativado
                  </Badge>
                )}
              </p>
              <p className="text-muted-foreground text-sm break-all">{user.email}</p>
              <p className="text-muted-foreground text-sm">
                {plural(user.workspaceCount, 'espaço', 'espaços')},{' '}
                {user.lastLoginAt
                  ? `último acesso em ${formatDateTime(user.lastLoginAt)}`
                  : 'nunca entrou'}
              </p>
            </div>
            <div className="flex shrink-0 gap-x-6">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  resetLink.mutate(user.id, {
                    onSuccess: (result) => setLink({ email: result.email, url: result.url }),
                  })
                }
              >
                Link de senha
              </Button>
              {/* Desativar a si mesmo deixaria a instalação sem ninguém que
                  possa reabrir a porta. */}
              {user.id !== currentUserId && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={setActive.isPending}
                  onClick={() => setActive.mutate({ id: user.id, isActive: !user.isActive })}
                >
                  {user.isActive ? 'Desativar' : 'Reativar'}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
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
      <div>
        <div>
          <SectionTitle>Eventos que falharam</SectionTitle>
          <CardDescription className="mt-1">
            Mensagens que esgotaram as cinco tentativas. Reprocessar é seguro: o consumer recusa o
            que já foi processado.
          </CardDescription>
        </div>
      </div>

      {result && (
        <Alert tone="info" className="mt-4">
          {result}
        </Alert>
      )}

      <LoadError queries={[dlq]} what="os eventos" className="mt-4" />

      {dlq.data && dlq.data.messages.length === 0 ? (
        <p className="text-muted-foreground mt-4">Nada falhou. É o esperado.</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {dlq.data?.messages.map((message) => (
            <li key={message.id} className="flex flex-wrap items-baseline justify-between gap-x-6">
              <div className="min-w-0">
                <p className="break-all">{message.subject}</p>
                <p className="text-muted-foreground text-sm">
                  {message.consumer}, {formatDateTime(message.failedAt)}
                </p>
                {message.error && <p className="text-danger mt-1 text-sm">{message.error}</p>}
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
                          ? 'Republicada. Este evento já tinha sido processado, então nada foi refeito. É o comportamento correto.'
                          : 'Republicada. O consumer vai processá-la na próxima entrega.',
                      ),
                  })
                }
              >
                Reprocessar
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
