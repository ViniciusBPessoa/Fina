'use client';

/**
 * UC-017 a UC-019, UC-023 a UC-027 numa tela só.
 *
 * O padrão que se repete aqui e vale para o resto da aplicação: ação que o
 * papel não permite aparece **desabilitada com explicação**, não escondida
 * (UC-029). Esconder deixa o usuário achando que o sistema está quebrado;
 * desabilitar com motivo ensina como o acesso funciona.
 *
 * O título é o NOME do espaço, não a palavra "Espaço". Quem chega aqui vem do
 * menu do seletor, onde acabou de ler esse nome; repetir um rótulo genérico
 * deixava a dúvida de QUAL espaço se está prestes a renomear ou apagar — e
 * esta é a única tela da aplicação onde errar de espaço é irreversível.
 */

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Copy, Trash2, UserMinus } from 'lucide-react';
import type { WorkspaceRole } from '@fina/contracts';
import { ApiError } from '@/lib/api-client';
import { plural } from '@/lib/format';
import { useMe } from '@/features/auth/api';
import {
  useCancelInvitation,
  useChangeMemberRole,
  useCreateInvitation,
  useDeleteWorkspace,
  useInvitations,
  useLeaveWorkspace,
  useMembers,
  useRemoveMember,
  useUpdateWorkspace,
} from '@/features/workspaces/api';
import { useWorkspace } from '@/providers/workspace-provider';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { LoadError, failedToLoad } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { SkeletonRows } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

const ROLE_LABEL: Record<WorkspaceRole, string> = {
  OWNER: 'Responsável',
  EDITOR: 'Pode editar',
  VIEWER: 'Somente leitura',
};

export default function WorkspaceSettingsPage() {
  const ws = useWorkspace();
  const me = useMe();
  const router = useRouter();

  const members = useMembers(ws.workspaceId);
  const invitations = useInvitations(ws.workspaceId, ws.canManage);

  const [error, setError] = useState<string | null>(null);
  const report = (err: unknown) =>
    setError(err instanceof ApiError ? err.message : 'Algo deu errado.');

  return (
    <div className="space-y-6">
      <PageHeader
        title={ws.name}
        description="Renomear o espaço, quem tem acesso a ele e o que cada um pode fazer."
      />

      {error && <Alert tone="error">{error}</Alert>}

      {!ws.canManage && (
        <Alert tone="info">
          Só o responsável pelo espaço pode convidar, mudar papéis ou alterar estas configurações.
        </Alert>
      )}

      <RenameCard onError={report} />

      <Card className="space-y-4">
        <div>
          <CardTitle>Membros</CardTitle>
          {/* Enquanto a lista não chega, a frase NÃO conta pessoas. Contava, e
              dizia "0 pessoas com acesso." num espaço que tem gente — é a
              mesma mentira do "R$ 0,00 gastos" dos orçamentos: afirmar zero é
              pior do que não afirmar nada, porque quem lê acredita. */}
          <CardDescription className="mt-1">
            {members.isPending
              ? 'Carregando quem tem acesso…'
              : failedToLoad(members)
                ? 'Quem pode ver e mexer neste espaço.'
                : `${plural(members.data?.length ?? 0, 'pessoa', 'pessoas')} com acesso.`}
          </CardDescription>
        </div>

        <LoadError queries={[members, invitations]} what="quem tem acesso" />

        {members.isPending ? (
          <SkeletonRows rows={2} />
        ) : (
          <ul className="divide-border divide-y">
            {members.data?.map((member) => (
              <MemberRow
                key={member.userId}
                member={member}
                isSelf={member.userId === me.data?.user.id}
                onError={report}
              />
            ))}
          </ul>
        )}
      </Card>

      {ws.canManage && <InviteCard onError={report} invitations={invitations.data ?? []} />}

      <DangerZone onError={report} onLeft={() => router.replace('/')} />
    </div>
  );
}

function RenameCard({ onError }: { onError: (e: unknown) => void }) {
  const ws = useWorkspace();
  const update = useUpdateWorkspace(ws.workspaceId);
  const [name, setName] = useState(ws.name);
  const [saved, setSaved] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaved(false);
    try {
      await update.mutateAsync({ name });
      setSaved(true);
    } catch (err) {
      onError(err);
    }
  }

  return (
    <Card className="space-y-4">
      <CardTitle>Nome</CardTitle>
      <form onSubmit={onSubmit} className="flex items-end gap-3">
        <div className="flex-1">
          <Input
            label="Nome do espaço"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={!ws.canManage}
          />
        </div>
        <Button
          type="submit"
          disabled={!ws.canManage || update.isPending || name === ws.name}
          title={ws.canManage ? undefined : 'Só o responsável pode renomear o espaço'}
        >
          Salvar
        </Button>
      </form>
      {saved && <Alert tone="success">Nome atualizado.</Alert>}
    </Card>
  );
}

function MemberRow({
  member,
  isSelf,
  onError,
}: {
  member: { userId: string; name: string; email: string; role: WorkspaceRole };
  isSelf: boolean;
  onError: (e: unknown) => void;
}) {
  const ws = useWorkspace();
  const changeRole = useChangeMemberRole(ws.workspaceId);
  const removeMember = useRemoveMember(ws.workspaceId);

  async function onRemove() {
    if (
      !window.confirm(
        `Remover ${member.name} deste espaço? Os lançamentos criados por ele permanecem.`,
      )
    ) {
      return;
    }
    try {
      await removeMember.mutateAsync(member.userId);
    } catch (err) {
      onError(err);
    }
  }

  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">
          {member.name}
          {isSelf && <span className="text-muted-foreground font-normal"> (você)</span>}
        </p>
        <p className="text-muted-foreground truncate text-xs">{member.email}</p>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Select
          value={member.role}
          disabled={!ws.canManage}
          title={ws.canManage ? undefined : 'Só o responsável pode mudar papéis'}
          onChange={async (e) => {
            try {
              await changeRole.mutateAsync({
                userId: member.userId,
                role: e.target.value as WorkspaceRole,
              });
            } catch (err) {
              onError(err);
            }
          }}
          className="h-8 w-40 text-xs"
        >
          {(Object.keys(ROLE_LABEL) as WorkspaceRole[]).map((role) => (
            <option key={role} value={role}>
              {ROLE_LABEL[role]}
            </option>
          ))}
        </Select>

        <Button
          variant="ghost"
          size="sm"
          aria-label={`Remover ${member.name}`}
          disabled={!ws.canManage || isSelf}
          title={isSelf ? 'Para sair do espaço, use "Sair" abaixo' : undefined}
          onClick={onRemove}
        >
          <UserMinus className="size-4" />
        </Button>
      </div>
    </li>
  );
}

function InviteCard({
  invitations,
  onError,
}: {
  invitations: Array<{ id: string; email: string; role: WorkspaceRole; expiresAt: string }>;
  onError: (e: unknown) => void;
}) {
  const ws = useWorkspace();
  const invite = useCreateInvitation(ws.workspaceId);
  const cancel = useCancelInvitation(ws.workspaceId);

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<WorkspaceRole>('EDITOR');
  const [lastLink, setLastLink] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setLastLink(null);
    try {
      const result = await invite.mutateAsync({ email, role: role as 'EDITOR' | 'VIEWER' });
      setEmail('');
      // O e-mail automático chega na etapa 6; até lá o link é copiado daqui
      setLastLink(`${window.location.origin}${result.inviteUrl}`);
    } catch (err) {
      onError(err);
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <CardTitle>Convidar</CardTitle>
        <CardDescription className="mt-1">
          O convite vale por 48 horas e só pode ser usado uma vez.
        </CardDescription>
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Input
            label="E-mail"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <Select
          label="Papel"
          value={role}
          onChange={(e) => setRole(e.target.value as WorkspaceRole)}
          className="sm:w-44"
        >
          <option value="EDITOR">{ROLE_LABEL.EDITOR}</option>
          <option value="VIEWER">{ROLE_LABEL.VIEWER}</option>
        </Select>
        <Button type="submit" disabled={invite.isPending}>
          Convidar
        </Button>
      </form>

      {lastLink && (
        <Alert tone="success" className="space-y-2">
          <p>Convite criado. Envie este link para a pessoa:</p>
          <div className="flex items-center gap-2">
            <code className="bg-card flex-1 truncate rounded px-2 py-1 text-xs">{lastLink}</code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void navigator.clipboard.writeText(lastLink)}
            >
              <Copy className="size-3.5" />
              Copiar
            </Button>
          </div>
        </Alert>
      )}

      {invitations.length > 0 && (
        <ul className="divide-border divide-y">
          {invitations.map((inv) => (
            <li key={inv.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm">{inv.email}</p>
                <p className="text-muted-foreground text-xs">
                  {ROLE_LABEL[inv.role]} · expira em{' '}
                  {new Date(inv.expiresAt).toLocaleDateString('pt-BR')}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Cancelar convite de ${inv.email}`}
                onClick={async () => {
                  try {
                    await cancel.mutateAsync(inv.id);
                  } catch (err) {
                    onError(err);
                  }
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DangerZone({ onError, onLeft }: { onError: (e: unknown) => void; onLeft: () => void }) {
  const ws = useWorkspace();
  const leave = useLeaveWorkspace(ws.workspaceId);
  const remove = useDeleteWorkspace(ws.workspaceId);
  const [confirmName, setConfirmName] = useState('');

  return (
    <Card className="border-expense/30 space-y-5">
      <CardTitle className="text-expense">Zona de risco</CardTitle>

      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium">Sair deste espaço</p>
          <p className="text-muted-foreground text-xs">
            Você perde o acesso; seus lançamentos permanecem.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={async () => {
            if (!window.confirm(`Sair de ${ws.name}?`)) return;
            try {
              await leave.mutateAsync();
              onLeft();
            } catch (err) {
              onError(err);
            }
          }}
        >
          Sair
        </Button>
      </div>

      {ws.canManage && (
        <div className="border-border space-y-3 border-t pt-5">
          <div>
            <p className="text-sm font-medium">Apagar o espaço</p>
            <p className="text-muted-foreground text-xs">
              Some na hora e é apagado em definitivo depois de 30 dias. Digite{' '}
              <strong>{ws.name}</strong> para confirmar.
            </p>
          </div>
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <Input
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                placeholder={ws.name}
                aria-label="Confirme o nome do espaço"
              />
            </div>
            <Button
              variant="outline"
              className="border-expense text-expense"
              disabled={confirmName !== ws.name || remove.isPending}
              onClick={async () => {
                try {
                  await remove.mutateAsync(confirmName);
                  onLeft();
                } catch (err) {
                  onError(err);
                }
              }}
            >
              Apagar
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
