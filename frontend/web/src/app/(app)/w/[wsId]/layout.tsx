'use client';

/**
 * Tudo abaixo de `/w/[wsId]` tem workspace e papel resolvidos.
 *
 * Se o id da URL não estiver entre os espaços do usuário, a API responderia
 * 404 de qualquer forma (UC-028) — aqui o redirect evita a tela quebrada.
 */

import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { LoadError } from '@/components/ui/load-error';
import { useWorkspaces } from '@/features/workspaces/api';
import { WorkspaceProvider } from '@/providers/workspace-provider';

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const params = useParams<{ wsId: string }>();
  const query = useWorkspaces();
  const { data: workspaces, isPending } = query;

  const current = workspaces?.find((w) => w.id === params.wsId);

  useEffect(() => {
    if (!isPending && workspaces && !current) router.replace('/');
  }, [isPending, workspaces, current, router]);

  if (isPending) return <div className="text-muted-foreground text-sm">Carregando espaço…</div>;
  if (!workspaces) return <LoadError queries={[query]} what="o seu espaço" />;
  if (!current) return null;

  return (
    <WorkspaceProvider
      value={{
        workspaceId: current.id,
        name: current.name,
        currency: current.currency,
        role: current.role,
        // Estes dois booleanos são o que os botões consultam (UC-029): a UI
        // desabilita com tooltip em vez de esconder, para o VIEWER entender
        // por que não pode.
        canEdit: current.role !== 'VIEWER',
        canManage: current.role === 'OWNER',
      }}
    >
      {children}
    </WorkspaceProvider>
  );
}
