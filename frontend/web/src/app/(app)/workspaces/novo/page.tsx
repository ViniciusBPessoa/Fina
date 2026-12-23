'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError } from '@/lib/api-client';
import { useCreateWorkspace } from '@/features/workspaces/api';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Page } from '@/components/ui/page';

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
    <Page width="form" className="space-y-8">
      <PageHeader
        title="Novo espaço"
        description="Um espaço separa finanças que não se misturam, como as suas e as da casa. Ele já nasce com as categorias padrão."
      />

      <form onSubmit={onSubmit} className="space-y-6" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Input
          label="Nome do espaço"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Casa, Pessoal, Viagem…"
          required
        />
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Criando…' : 'Criar espaço'}
        </Button>
      </form>
    </Page>
  );
}
