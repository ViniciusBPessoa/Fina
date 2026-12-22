'use client';

/**
 * UC-007, UC-008, UC-011, UC-012 — o que é da conta, não do espaço.
 *
 * O destaque desta tela é a lista de dispositivos: é ela que transforma
 * "alguém pode ter entrado na minha conta" em algo que o usuário consegue ver
 * e resolver sozinho.
 */

import { useState } from 'react';
import { Monitor } from 'lucide-react';
import { ApiError } from '@/lib/api-client';
import {
  useChangePassword,
  useMe,
  useRevokeOtherSessions,
  useRevokeSession,
  useSessions,
  useUpdateProfile,
} from '@/features/auth/api';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { LoadError } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { AppearanceCard } from '@/features/settings/appearance-card';
import { NotificationPreferencesCard } from '@/features/notifications/preferences-card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

export default function SettingsPage() {
  const [error, setError] = useState<string | null>(null);
  const report = (err: unknown) =>
    setError(err instanceof ApiError ? err.message : 'Algo deu errado.');

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="Configurações"
        description="Sua conta, a aparência, seus avisos e seus dispositivos."
      />

      {error && <Alert tone="error">{error}</Alert>}

      <ProfileCard onError={report} />
      <AppearanceCard />
      <NotificationPreferencesCard />
      <PasswordCard onError={report} />
      <SessionsCard onError={report} />
    </div>
  );
}

function ProfileCard({ onError }: { onError: (e: unknown) => void }) {
  const me = useMe();
  const update = useUpdateProfile();
  const [saved, setSaved] = useState(false);

  const [name, setName] = useState('');
  const [monthStartDay, setMonthStartDay] = useState('1');
  const [ready, setReady] = useState(false);

  // Preenche uma vez, quando os dados chegam
  if (me.data && !ready) {
    setName(me.data.user.name);
    setMonthStartDay(String(me.data.user.settings.monthStartDay));
    setReady(true);
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaved(false);
    try {
      await update.mutateAsync({
        name,
        settings: { monthStartDay: Number(monthStartDay) },
      });
      setSaved(true);
    } catch (err) {
      onError(err);
    }
  }

  return (
    <Card className="space-y-4">
      <CardTitle>Perfil</CardTitle>

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Input label="Nome" value={name} onChange={(e) => setName(e.target.value)} />

        <Input
          label="E-mail"
          value={me.data?.user.email ?? ''}
          readOnly
          hint="Para trocar o e-mail é preciso informar a senha atual — em breve."
        />

        <Select
          label="Meu mês financeiro começa no dia"
          value={monthStartDay}
          onChange={(e) => setMonthStartDay(e.target.value)}
        >
          {Array.from({ length: 28 }, (_, i) => i + 1).map((day) => (
            <option key={day} value={day}>
              {day}
            </option>
          ))}
        </Select>
        <p className="text-muted-foreground -mt-2 text-xs">
          Quem recebe no dia 5 costuma preferir que o mês comece no 5. Isso muda o recorte de todos
          os relatórios.
        </p>

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={update.isPending}>
            Salvar
          </Button>
          {saved && <span className="text-income text-sm">Salvo.</span>}
        </div>
      </form>
    </Card>
  );
}

function PasswordCard({ onError }: { onError: (e: unknown) => void }) {
  const change = useChangePassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [done, setDone] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setDone(false);
    try {
      await change.mutateAsync({ currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      setDone(true);
    } catch (err) {
      onError(err);
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <CardTitle>Senha</CardTitle>
        <CardDescription className="mt-1">
          Trocar a senha encerra as sessões nos outros dispositivos. Esta continua aberta.
        </CardDescription>
      </div>

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Input
          label="Senha atual"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <Input
          label="Nova senha"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          hint="Pelo menos 8 caracteres"
        />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={change.isPending || !current || !next}>
            Trocar senha
          </Button>
          {done && <span className="text-income text-sm">Senha alterada.</span>}
        </div>
      </form>
    </Card>
  );
}

/**
 * Quantas sessões a lista mostra antes de pedir para abrir o resto.
 *
 * Uma sessão nasce a cada login, e elas duram. Numa conta usada de verdade a
 * lista passa de cinquenta em poucas semanas — e cinquenta linhas idênticas de
 * "Navegador" empurravam o resto da página de configurações para cinco mil
 * pixels abaixo. As mais recentes são as que interessam: é nelas que estaria o
 * acesso que a pessoa não reconhece.
 */
const SESSOES_VISIVEIS = 8;

function SessionsCard({ onError }: { onError: (e: unknown) => void }) {
  const sessions = useSessions();
  const revoke = useRevokeSession();
  const revokeOthers = useRevokeOtherSessions();
  const [verTodas, setVerTodas] = useState(false);

  const todas = sessions.data ?? [];
  const others = todas.filter((s) => !s.current).length;
  const visiveis = verTodas ? todas : todas.slice(0, SESSOES_VISIVEIS);
  const escondidas = todas.length - visiveis.length;

  return (
    <Card className="space-y-4">
      <div>
        <CardTitle>Dispositivos conectados</CardTitle>
        <CardDescription className="mt-1">
          Não reconhece algum? Encerre a sessão e troque sua senha.
        </CardDescription>
      </div>

      <LoadError queries={[sessions]} what="os dispositivos" />

      <ul className="divide-border divide-y">
        {visiveis.map((session) => (
          <li key={session.id} className="flex items-center justify-between gap-3 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <Monitor className="text-muted-foreground size-4 shrink-0" />
              <div className="min-w-0">
                <p className="truncate text-sm">
                  {shortUserAgent(session.userAgent)}
                  {session.current && <span className="text-income"> · este dispositivo</span>}
                </p>
                <p className="text-muted-foreground text-xs">
                  {session.ip ?? 'IP desconhecido'} · último uso{' '}
                  {new Date(session.lastUsedAt).toLocaleString('pt-BR')}
                </p>
              </div>
            </div>

            {!session.current && (
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  try {
                    await revoke.mutateAsync(session.id);
                  } catch (err) {
                    onError(err);
                  }
                }}
              >
                Encerrar
              </Button>
            )}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-3">
        {escondidas > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setVerTodas(true)}>
            Ver as outras {escondidas}
          </Button>
        )}

        {others > 0 && (
          <Button
            variant="outline"
            onClick={async () => {
              try {
                await revokeOthers.mutateAsync();
              } catch (err) {
                onError(err);
              }
            }}
          >
            Encerrar as outras {others} sessões
          </Button>
        )}
      </div>
    </Card>
  );
}

/** O user-agent cru é ilegível; isto extrai só o que ajuda a reconhecer. */
function shortUserAgent(userAgent: string | null): string {
  if (!userAgent) return 'Dispositivo desconhecido';

  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /OPR\//.test(userAgent)
      ? 'Opera'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Firefox\//.test(userAgent)
          ? 'Firefox'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : 'Navegador';

  const os = /Windows/.test(userAgent)
    ? 'Windows'
    : /Android/.test(userAgent)
      ? 'Android'
      : /iPhone|iPad/.test(userAgent)
        ? 'iOS'
        : /Mac OS/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : '';

  return os ? `${browser} · ${os}` : browser;
}
