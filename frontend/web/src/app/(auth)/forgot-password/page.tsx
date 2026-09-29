'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useForgotPassword } from '@/features/auth/api';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function ForgotPasswordPage() {
  const forgot = useForgotPassword();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    try {
      await forgot.mutateAsync(email);
    } finally {
      // Mostra a mesma confirmação em qualquer caso: se a tela distinguisse
      // sucesso de "e-mail não cadastrado", viraria um verificador de contas
      // e anularia o cuidado que a API tem em responder igual (UC-009).
      setSent(true);
    }
  }

  if (sent) {
    return (
      <Card className="space-y-4 p-6 sm:p-7">
        <Alert tone="success">
          Se houver uma conta com esse e-mail, o link de recuperação foi enviado. Ele vale por 1
          hora.
        </Alert>
        <p className="text-muted-foreground text-sm">
          Sem servidor de e-mail configurado, peça o link ao administrador da instalação.
        </p>
        <Link href="/login" className="text-sm underline underline-offset-4">
          Voltar para o login
        </Link>
      </Card>
    );
  }

  return (
    <Card className="space-y-5 p-6 sm:p-7">
      <div>
        <h2 className="font-semibold">Recuperar senha</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          Enviaremos um link para você definir uma senha nova.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Input
          label="E-mail"
          type="email"
          autoComplete="email"
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <Button type="submit" size="lg" className="w-full" disabled={forgot.isPending}>
          {forgot.isPending ? 'Enviando…' : 'Enviar link'}
        </Button>
      </form>

      <Link
        href="/login"
        className="text-muted-foreground block text-center text-sm underline underline-offset-4"
      >
        Voltar para o login
      </Link>
    </Card>
  );
}
