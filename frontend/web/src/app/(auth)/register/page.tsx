'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { registerSchema } from '@fina/contracts';
import { ApiError } from '@/lib/api-client';
import { useRegister } from '@/features/auth/api';
import { useInvitePreview } from '@/features/workspaces/api';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const register = useRegister();

  // UC-022: quando o registro vem de um convite, o e-mail é o do convite e
  // não pode ser trocado — senão o link vazado deixaria qualquer um entrar.
  const inviteToken = params.get('invite');
  const invite = useInvitePreview(inviteToken ?? '');
  const invitedEmail = inviteToken ? invite.data?.email : undefined;

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const parsed = registerSchema.safeParse({
      name,
      email: invitedEmail ?? email,
      password,
      ...(inviteToken ? { inviteToken } : {}),
    });

    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) errors[issue.path.join('.')] = issue.message;
      setFieldErrors(errors);
      return;
    }

    try {
      await register.mutateAsync(parsed.data);
      router.replace('/');
      router.refresh();
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
        setFieldErrors(error.fieldErrors);
      } else {
        setFormError('Não foi possível criar a conta. Tente de novo.');
      }
    }
  }

  return (
    <Card className="space-y-6 p-6 sm:p-8">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Criar conta</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Leva um minuto. Você já começa com um espaço pessoal e as categorias prontas.
        </p>
      </div>

      {invite.data && (
        <Alert tone="info">
          <strong>{invite.data.invitedByName}</strong> convidou você para o espaço{' '}
          <strong>{invite.data.workspaceName}</strong>. Crie sua conta para entrar.
        </Alert>
      )}

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {formError && <Alert tone="error">{formError}</Alert>}

        <Input
          label="Nome"
          autoComplete="name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fieldErrors.name}
        />

        <Input
          label="E-mail"
          type="email"
          autoComplete="email"
          value={invitedEmail ?? email}
          onChange={(e) => setEmail(e.target.value)}
          readOnly={Boolean(invitedEmail)}
          hint={invitedEmail ? 'Definido pelo convite' : undefined}
          error={fieldErrors.email}
        />

        <Input
          label="Senha"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="Pelo menos 8 caracteres"
          error={fieldErrors.password}
        />

        <Button type="submit" size="lg" className="w-full" disabled={register.isPending}>
          {register.isPending ? 'Criando…' : 'Criar conta'}
        </Button>
      </form>

      <p className="text-muted-foreground text-center text-sm">
        Já tem conta?{' '}
        <Link
          href="/login"
          className="text-primary-ink font-semibold underline-offset-4 hover:underline"
        >
          Entrar
        </Link>
      </p>
    </Card>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<Card className="h-80 animate-pulse" />}>
      <RegisterForm />
    </Suspense>
  );
}
