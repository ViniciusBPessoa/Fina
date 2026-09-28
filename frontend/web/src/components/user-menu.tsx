'use client';

import { useRouter } from 'next/navigation';
import { LogOut, Settings, ShieldCheck, User } from 'lucide-react';
import { useState } from 'react';
import { useLogout, useMe } from '@/features/auth/api';

export function UserMenu() {
  const router = useRouter();
  const { data } = useMe();
  const logout = useLogout();
  const [open, setOpen] = useState(false);

  if (!data) return null;

  async function onLogout() {
    await logout.mutateAsync();
    router.replace('/login');
    router.refresh();
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Menu do usuário"
        className="hover:bg-accent flex size-8 items-center justify-center rounded-full border border-border transition"
      >
        <User className="size-4" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />
          <div
            role="menu"
            className="border-border bg-card absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-md border shadow-lg"
          >
            <div className="border-border border-b px-3 py-2">
              <p className="truncate text-sm font-medium">{data.user.name}</p>
              <p className="text-muted-foreground truncate text-xs">{data.user.email}</p>
            </div>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                router.push('/configuracoes');
              }}
              className="hover:bg-accent flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
            >
              <Settings className="size-4" />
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
                className="hover:bg-accent flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
              >
                <ShieldCheck className="size-4" />
                Administração
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={onLogout}
              disabled={logout.isPending}
              className="hover:bg-accent flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
            >
              <LogOut className="size-4" />
              Sair
            </button>
          </div>
        </>
      )}
    </div>
  );
}
