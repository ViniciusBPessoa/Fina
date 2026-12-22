'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Segmented } from '@/components/ui/segmented';
import { useLogout, useMe } from '@/features/auth/api';
import { useWorkspaces } from '@/features/workspaces/api';
import { cn } from '@/lib/utils';
import { usePrivacy } from '@/providers/privacy-provider';
import { useTheme } from '@/providers/theme-provider';

const THEMES = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Escuro' },
  { value: 'system', label: 'Do sistema' },
] as const;

/**
 * O pé de "Tudo": o que é deste aparelho, de que espaço se trata e de quem é a
 * conta.
 *
 * As configurações do espaço moram aqui, e não numa coluna do menu: renomear,
 * convidar e apagar tratam do espaço como objeto, e não do dinheiro dentro dele.
 */
export function MenuFooter() {
  const router = useRouter();
  const params = useParams<{ wsId?: string }>();
  const me = useMe();
  const logout = useLogout();
  const { data: workspaces = [] } = useWorkspaces();
  const { hidden, toggle } = usePrivacy();
  const { theme, setTheme } = useTheme();
  const wsId = params?.wsId;

  async function onLogout() {
    await logout.mutateAsync();
    router.replace('/login');
    router.refresh();
  }

  const column = 'flex flex-col items-start';
  const title = 'text-muted-foreground';

  return (
    <div className="border-border grid gap-x-10 gap-y-6 border-t pt-5 sm:grid-cols-2 lg:grid-cols-4">
      <section className={column}>
        <h2 className={title}>Neste aparelho</h2>
        <button type="button" onClick={toggle} aria-pressed={hidden} className="lk">
          {hidden ? 'Mostrar valores' : 'Ocultar valores'}
        </button>
        <Segmented label="Tema" options={THEMES} value={theme} onChange={setTheme} />
      </section>

      <section className={cn(column, 'lg:col-span-2')}>
        <h2 className={title}>Espaços</h2>
        <ul>
          {workspaces.map((ws) => (
            <li key={ws.id}>
              <Link
                href={`/w/${ws.id}`}
                aria-current={ws.id === wsId ? 'true' : undefined}
                className={cn('lk', ws.id === wsId && 'lk-quiet font-bold')}
              >
                {ws.name}
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-x-6">
          {wsId && (
            <Link href={`/w/${wsId}/workspace`} className="lk">
              Pessoas e configurações do espaço
            </Link>
          )}
          <Link href="/workspaces/novo" className="lk">
            Criar espaço
          </Link>
        </div>
      </section>

      <section className={column}>
        <h2 className={title}>{me.data?.user.name ?? 'Conta'}</h2>
        <Link href="/notificacoes" className="lk">
          Avisos
        </Link>
        <Link href="/configuracoes" className="lk">
          Configurações
        </Link>
        {/* Só para quem é ADMIN do sistema. A rota já barra os outros; não
            mostrar o item evita oferecer uma porta que vai dar 403. */}
        {me.data?.user.role === 'ADMIN' && (
          <Link href="/admin" className="lk">
            Administração
          </Link>
        )}
        <button type="button" onClick={onLogout} disabled={logout.isPending} className="lk">
          Sair
        </button>
      </section>
    </div>
  );
}
