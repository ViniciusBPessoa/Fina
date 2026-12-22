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
import { lastWorkspaceId } from '@/providers/workspace-provider';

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
    // manifesto não sabe qual é o espaço.
    const novo = new URLSearchParams(window.location.search).has('novo');
    router.replace(novo ? `${base}/lancar` : base);
  }, [me.data, router]);

  return <div className="text-muted-foreground">Abrindo seu espaço…</div>;
}
