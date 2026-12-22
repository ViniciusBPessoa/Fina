'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { loginSchema } from '@fina/contracts';
import { ApiError } from '@/lib/api-client';
import { useLogin } from '@/features/auth/api';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const login = useLogin();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});

    // O MESMO schema que a API usa (§10.1): o erro aparece antes da viagem
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) errors[issue.path.join('.')] = issue.message;
      setFieldErrors(errors);
      return;
    }

    try {
      await login.mutateAsync(parsed.data);
      // O destino pode ter vindo do middleware, quando a sessão expirou
      router.replace(params.get('next') ?? '/');
      router.refresh();
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
        setFieldErrors(error.fieldErrors);
      } else {
        setFormError('Não foi possível entrar. Tente de novo.');
      }
    }
  }

  return (
    <Card className="space-y-7">
      <div>
        <h1 className="font-title text-[2rem] leading-[1.18] tracking-tight">Entrar</h1>
        <p className="text-muted-foreground mt-1">Que bom te ver de novo.</p>
      </div>

      <form onSubmit={onSubmit} className="space-y-6" noValidate>
        {formError && <Alert tone="error">{formError}</Alert>}

        <Input
          label="E-mail"
          type="email"
          autoComplete="email"
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldErrors.email}
        />

        <Input
          label="Senha"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldErrors.password}
        />

        <Button type="submit" size="lg" className="w-full" disabled={login.isPending}>
          {login.isPending ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>

      <div className="space-y-1">
        <Link href="/forgot-password" className="lk">
          Esqueci a senha
        </Link>
        <p className="text-muted-foreground">
          Ainda não tem conta?{' '}
          <Link href="/register" className="lk">
            Criar conta
          </Link>
        </p>
      </div>
    </Card>
  );
}

export default function LoginPage() {
  // `useSearchParams` exige Suspense no App Router
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
