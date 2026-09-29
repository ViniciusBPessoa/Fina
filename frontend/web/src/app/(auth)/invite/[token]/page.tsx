'use client';

/**
 * UC-020, UC-021, UC-022 — a tela que abre o link do convite.
 *
 * Ela precisa lidar com três situações, e a diferença entre elas é a razão de
 * a rota ser pública:
 *
 *   · sem sessão e sem conta  → manda registrar, com o e-mail travado
 *   · sem sessão e com conta  → manda entrar e volta para cá
 *   · com sessão              → aceita, avisando se o e-mail logado é outro
 */

import { useRouter } from 'next/navigation';
import { use, useState } from 'react';
import { ApiError } from '@/lib/api-client';
import { useMe } from '@/features/auth/api';
import { useAcceptInvitation, useInvitePreview } from '@/features/workspaces/api';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

const ROLE_LABEL: Record<string, string> = {
  OWNER: 'responsável',
  EDITOR: 'pode lançar e editar',
  VIEWER: 'somente leitura',
};

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();

  const preview = useInvitePreview(token);
  const me = useMe();
  const accept = useAcceptInvitation();
  const [error, setError] = useState<string | null>(null);

  if (preview.isPending) return <Card className="h-56 animate-pulse" />;

  if (preview.isError) {
    const message =
      preview.error instanceof ApiError
        ? preview.error.message
        : 'Não foi possível abrir este convite.';
    return (
      <Card className="space-y-3">
        <Alert tone="error">{message}</Alert>
        <p className="text-muted-foreground text-sm">
          Convites valem por 48 horas e só podem ser usados uma vez. Peça um link novo a quem
          convidou você.
        </p>
      </Card>
    );
  }

  const invite = preview.data;
  const loggedIn = me.isSuccess;
  const emailMismatch = loggedIn && me.data.user.email !== invite.email;

  async function onAccept() {
    setError(null);
    try {
      const result = await accept.mutateAsync(token);
      router.replace(`/w/${result.workspaceId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível aceitar o convite.');
    }
  }

  return (
    <Card className="space-y-5 p-6 sm:p-7">
      <div>
        <h2 className="font-semibold">Convite para {invite.workspaceName}</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          <strong>{invite.invitedByName}</strong> convidou <strong>{invite.email}</strong> como{' '}
          {ROLE_LABEL[invite.role] ?? invite.role}.
        </p>
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      {emailMismatch && (
        <Alert tone="error">
          Você está conectado como <strong>{me.data.user.email}</strong>, mas o convite é para{' '}
          <strong>{invite.email}</strong>. Aceitar vai vincular o espaço à conta conectada.
        </Alert>
      )}

      {loggedIn ? (
        <Button className="w-full" onClick={onAccept} disabled={accept.isPending}>
          {accept.isPending ? 'Entrando no espaço…' : 'Aceitar convite'}
        </Button>
      ) : (
        <div className="space-y-2">
          {invite.hasAccount ? (
            <>
              <Button
                className="w-full"
                onClick={() => router.push(`/login?next=/invite/${token}`)}
              >
                Entrar e aceitar
              </Button>
              <p className="text-muted-foreground text-center text-xs">
                Já existe uma conta com este e-mail.
              </p>
            </>
          ) : (
            <>
              <Button className="w-full" onClick={() => router.push(`/register?invite=${token}`)}>
                Criar conta e entrar
              </Button>
              <p className="text-muted-foreground text-center text-xs">
                O cadastro por convite funciona mesmo quando o registro está fechado.
              </p>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
