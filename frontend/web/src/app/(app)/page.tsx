'use client';

/**
 * A raiz da área autenticada só decide para onde ir.
 *
 * Quem tem espaço vai para o último usado (ou o primeiro); quem não tem — caso
 * raro, de quem saiu do próprio espaço pessoal — vai criar um.
 */

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useMe } from '@/features/auth/api';
import { LAST_WORKSPACE_COOKIE } from '@/providers/workspace-provider';

function lastWorkspaceId(): string | null {
  const match = document.cookie.match(new RegExp(`${LAST_WORKSPACE_COOKIE}=([^;]+)`));
  return match?.[1] ?? null;
}

export default function HomePage() {
  const router = useRouter();
  const me = useMe();

  useEffect(() => {
    if (!me.data) return;

    const { memberships } = me.data;
    if (memberships.length === 0) {
      router.replace('/workspaces/novo');
      return;
    }

    const last = lastWorkspaceId();
    const target = memberships.find((m) => m.workspaceId === last) ?? memberships[0];
    const base = `/w/${target.workspaceId}`;
    // O atalho "Novo lançamento" do app instalado abre `/?novo=1`, porque o
    // manifesto não sabe qual é o espaço. O formulário mora no Extrato.
    const { search } = window.location;
    router.replace(new URLSearchParams(search).has('novo') ? `${base}/transacoes${search}` : base);
  }, [me.data, router]);

  return <div className="text-muted-foreground text-sm">Abrindo seu espaço…</div>;
}
