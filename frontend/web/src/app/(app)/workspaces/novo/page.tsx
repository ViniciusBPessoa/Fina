'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError } from '@/lib/api-client';
import { useCreateWorkspace } from '@/features/workspaces/api';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

/** UC-014. */
export default function NewWorkspacePage() {
  const router = useRouter();
  const create = useCreateWorkspace();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const result = await create.mutateAsync({ name, currency: 'BRL' });
      router.replace(`/w/${result.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível criar o espaço.');
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-6">
      <div>
        <h1 className="text-[1.375rem] leading-8 font-semibold tracking-tight">Novo espaço</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Um espaço separa finanças que não se misturam — o seu e o da casa, por exemplo. Ele já
          nasce com as categorias padrão.
        </p>
      </div>

      <Card>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <Input
            label="Nome do espaço"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Casa, Pessoal, Viagem…"
            required
          />
          <Button type="submit" className="w-full" disabled={create.isPending}>
            {create.isPending ? 'Criando…' : 'Criar espaço'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
