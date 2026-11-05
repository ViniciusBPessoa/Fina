'use client';

import { useRouter } from 'next/navigation';
import { LogOut, Settings, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLogout, useMe } from '@/features/auth/api';
import { ThemeToggle } from './theme-toggle';

/**
 * As iniciais do nome, no máximo duas.
 *
 * Um avatar com as iniciais em vez do boneco genérico de antes: numa aplicação
 * que se usa em dois ou três — o espaço compartilhado do casal, o da casa —
 * saber de qual conta é a sessão aberta importa, e o boneco era igual para
 * todo mundo.
 */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

export function UserMenu() {
  const router = useRouter();
  const { data } = useMe();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  // Fechar no Esc. Sem isto, quem abriu o menu pelo teclado ficava preso nele.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!data) return null;

  async function onLogout() {
    await logout.mutateAsync();
    router.replace('/login');
    router.refresh();
  }

  const itemClass =
    'hover:bg-accent flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left text-sm font-medium transition-colors';

  return (
    <div className="relative" ref={container}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Menu do usuário"
        className="bg-primary-soft text-primary-ink ring-card/0 ml-1 flex size-9 items-center justify-center rounded-full text-xs font-bold transition hover:brightness-95 dark:hover:brightness-110"
      >
        {initials(data.user.name)}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />
          <div
            role="menu"
            className="border-border bg-card text-foreground shadow-overlay animate-slide-up absolute right-0 z-20 mt-2 w-72 overflow-hidden rounded-2xl border p-2"
          >
            <div className="flex items-center gap-2.5 px-2.5 py-2">
              <span className="bg-primary-soft text-primary-ink flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold">
                {initials(data.user.name)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{data.user.name}</p>
                <p className="text-muted-foreground truncate text-xs">{data.user.email}</p>
              </div>
            </div>

            <div className="border-border my-1.5 border-t" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                router.push('/configuracoes');
              }}
              className={itemClass}
            >
              <Settings className="text-muted-foreground size-4" />
              Configurações
            </button>

            {/* Só para quem é ADMIN do sistema. A rota já barra os outros; não
                mostrar o item evita oferecer uma porta que vai dar 403. */}
            {data.user.role === 'ADMIN' && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  router.push('/admin');
                }}
                className={itemClass}
              >
                <ShieldCheck className="text-muted-foreground size-4" />
                Administração
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={onLogout}
              disabled={logout.isPending}
              className={itemClass}
            >
              <LogOut className="text-muted-foreground size-4" />
              Sair
            </button>

            <div className="border-border my-1.5 border-t" />

            {/* Fica também aqui, e não só em Configurações: trocar para o escuro
                à noite é uma ação de dois toques, não uma visita a outra tela. */}
            <div className="px-1 pt-0.5 pb-1">
              <p className="text-muted-foreground mb-1.5 px-1.5 text-xs font-medium">Tema</p>
              <ThemeToggle />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
