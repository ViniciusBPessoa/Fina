'use client';

import Link from 'next/link';
import { Users, Settings2 } from 'lucide-react';
import { useWorkspace } from '@/providers/workspace-provider';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';

/**
 * Página inicial do espaço — ETAPA 2.
 *
 * O dashboard de verdade toma este lugar na etapa 7. Por enquanto ela mostra o
 * que já existe: o espaço, o seu papel nele e o caminho para gerenciar acesso.
 */
export default function WorkspaceHomePage() {
  const ws = useWorkspace();

  const ROLE_LABEL = {
    OWNER: 'responsável pelo espaço',
    EDITOR: 'pode lançar e editar',
    VIEWER: 'somente leitura',
  } as const;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{ws.name}</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Você é {ROLE_LABEL[ws.role]} · moeda {ws.currency}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Link href={`/w/${ws.workspaceId}/workspace`}>
          <Card className="hover:border-primary/40 h-full transition">
            <CardTitle className="flex items-center gap-2">
              <Users className="size-4" />
              Membros e convites
            </CardTitle>
            <CardDescription className="mt-1">
              Quem tem acesso a este espaço, com qual papel.
            </CardDescription>
          </Card>
        </Link>

        <Link href="/configuracoes">
          <Card className="hover:border-primary/40 h-full transition">
            <CardTitle className="flex items-center gap-2">
              <Settings2 className="size-4" />
              Sua conta
            </CardTitle>
            <CardDescription className="mt-1">
              Perfil, senha e dispositivos conectados.
            </CardDescription>
          </Card>
        </Link>
      </div>

      <Card>
        <CardTitle>O que vem a seguir</CardTitle>
        <CardDescription className="mt-1">
          Etapa 3: contas, categorias e transações — o núcleo financeiro. É quando este espaço passa
          a ter saldo.
        </CardDescription>
      </Card>
    </div>
  );
}
