'use client';

import { useParams, useRouter } from 'next/navigation';
import { Segmented } from '@/components/ui/segmented';
import { useLogout, useMe } from '@/features/auth/api';
import { useWorkspaces } from '@/features/workspaces/api';
import { cn } from '@/lib/utils';
import { usePrivacy } from '@/providers/privacy-provider';
import { useTheme } from '@/providers/theme-provider';
import { TextAction } from '@/components/ui/text-action';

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
        <TextAction onClick={toggle} aria-pressed={hidden}>
          {hidden ? 'Mostrar valores' : 'Ocultar valores'}
        </TextAction>
        <Segmented label="Tema" options={THEMES} value={theme} onChange={setTheme} />
      </section>

      <section className={cn(column, 'lg:col-span-2')}>
        <h2 className={title}>Espaços</h2>
        <ul>
          {workspaces.map((ws) => (
            <li key={ws.id}>
              <TextAction
                href={`/w/${ws.id}`}
                aria-current={ws.id === wsId ? 'true' : undefined}
                current={ws.id === wsId}
              >
                {ws.name}
              </TextAction>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-x-6">
          {wsId && (
            <TextAction href={`/w/${wsId}/workspace`}>Pessoas e configurações do espaço</TextAction>
          )}
          <TextAction href="/workspaces/novo">Criar espaço</TextAction>
        </div>
      </section>

      <section className={column}>
        <h2 className={title}>{me.data?.user.name ?? 'Conta'}</h2>
        <TextAction href="/notificacoes">Avisos</TextAction>
        <TextAction href="/configuracoes">Configurações</TextAction>
        {/* Só para quem é ADMIN do sistema. A rota já barra os outros; não
            mostrar o item evita oferecer uma porta que vai dar 403. */}
        {me.data?.user.role === 'ADMIN' && <TextAction href="/admin">Administração</TextAction>}
        <TextAction onClick={onLogout} disabled={logout.isPending}>
          Sair
        </TextAction>
      </section>
    </div>
  );
}
