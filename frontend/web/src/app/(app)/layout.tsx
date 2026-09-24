'use client';

/**
 * Casca da área autenticada.
 *
 * A sessão é verificada aqui, e não em cada página: `useMe` falhando significa
 * que o cookie não vale mais. O `middleware.ts` já barrou quem não tem cookie
 * nenhum; este é o caso do cookie presente mas inválido.
 */

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useMe } from '@/features/auth/api';
import { AppShell } from '@/components/app-shell';
import { ThemeToggle } from '@/components/theme-toggle';
import { UserMenu } from '@/components/user-menu';
import { WorkspaceSwitcher } from '@/components/workspace-switcher';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const me = useMe();

  useEffect(() => {
    if (me.isError) router.replace('/login');
  }, [me.isError, router]);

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
      header={
        <>
          <div className="flex items-center gap-3">
            <span className="font-semibold tracking-tight">Fina</span>
            <span className="text-muted-foreground">/</span>
            <WorkspaceSwitcher />
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <UserMenu />
          </div>
        </>
      }
    >
      {children}
    </AppShell>
  );
}
