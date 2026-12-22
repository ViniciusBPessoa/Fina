'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { passwordSchema } from '@fina/contracts';
import { ApiError } from '@/lib/api-client';
import { useResetPassword } from '@/features/auth/api';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const reset = useResetPassword();

  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Senha inválida');
      return;
    }

    try {
      await reset.mutateAsync({ token, password });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível redefinir a senha.');
    }
  }

  if (!token) {
    return <Alert tone="error">Link inválido: falta o token de recuperação.</Alert>;
  }

  if (done) {
    return (
      <Card className="space-y-4">
        <Alert tone="success">
          Senha alterada. Por segurança, todas as sessões abertas foram encerradas.
        </Alert>
        <Button className="w-full" onClick={() => router.replace('/login')}>
          Entrar com a senha nova
        </Button>
      </Card>
    );
  }

  return (
    <Card className="space-y-7">
      <div>
        <h1 className="font-title text-[2rem] leading-[1.18] tracking-tight">Nova senha</h1>
        <p className="text-muted-foreground mt-1">
          Ao concluir, todas as sessões abertas serão encerradas.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-6" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Input
          label="Senha"
          type="password"
          autoComplete="new-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="Pelo menos 8 caracteres"
        />
        <Button type="submit" size="lg" className="w-full" disabled={reset.isPending}>
          {reset.isPending ? 'Salvando…' : 'Definir senha'}
        </Button>
      </form>
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetForm />
    </Suspense>
  );
}
