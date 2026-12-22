'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { FreeUntilMonthEnd } from '@fina/contracts';
import { today } from '@fina/utils';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { MarginRow } from '@/components/ui/margin-row';
import { MoneyInput } from '@/components/ui/money-input';
import { useCreateAccount } from '@/features/accounts/api';
import { ApiError } from '@/lib/api-client';

/**
 * A conta nova: uma frase com duas lacunas, e o Fina já responde.
 *
 * Sem isto o Início era uma parede de "R$ 0,00", que não diz o que fazer e ainda
 * afirma um número que ninguém informou. A primeira resposta basta para o livre
 * existir; o resto só o deixa mais certo, e por isso vem depois, sem obrigar.
 */
export function FirstStep({ wsId, base }: { wsId: string; base: string }) {
  const create = useCreateAccount(wsId);
  const [cents, setCents] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (cents === null) return;
    setError(null);
    try {
      await create.mutateAsync({
        name: name.trim() || 'Conta do dia a dia',
        type: 'CHECKING',
        initialBalanceCents: cents,
        initialBalanceDate: today(),
        currency: 'BRL',
        includeInTotal: true,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível guardar. Tente de novo.');
    }
  }

  return (
    <MarginRow margin="para começar">
      <form onSubmit={(event) => void onSubmit(event)}>
        <h1 className="font-title text-[2.1rem] leading-[1.18] tracking-[-0.018em] md:text-[3.2rem]">
          Quanto você tem na conta hoje?
        </h1>
        <p className="text-muted-foreground mt-3 max-w-prose">
          Comece pela conta que você mais usa. Olhe o saldo no aplicativo do banco e copie aqui.
        </p>

        <div className="mt-6 grid max-w-xl gap-x-8 gap-y-5 sm:grid-cols-2">
          <MoneyInput label="Tenho" valueCents={cents} onValueChange={setCents} autoFocus />
          <div>
            <label htmlFor="primeira-conta" className="text-muted-foreground block text-sm">
              Em qual banco
            </label>
            <input
              id="primeira-conta"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Conta do dia a dia"
              maxLength={60}
              className="border-input min-h-[44px] w-full border-b-2 bg-transparent"
            />
          </div>
        </div>
        {error && (
          <Alert tone="error" className="mt-4">
            {error}
          </Alert>
        )}

        <Button
          type="submit"
          size="lg"
          className="mt-8"
          disabled={cents === null || create.isPending}
        >
          {create.isPending ? 'Guardando…' : 'Continuar'}
        </Button>

        <p className="text-muted-foreground mt-8 max-w-prose">
          Com esta resposta o Fina já diz quanto está livre. Depois vêm o que você já sabe que vai
          pagar, o cartão, se usar, e quanto quer guardar. Cada uma deixa o número mais certo.
        </p>
        <Link href={`${base}/contas`} className="lk mt-2">
          Prefiro cadastrar as contas uma a uma
        </Link>
      </form>
    </MarginRow>
  );
}

/** O que ainda deixaria o número mais certo. Some conforme é respondido. */
export function NextSteps({ free, base }: { free: FreeUntilMonthEnd; base: string }) {
  const { details } = free;
  const steps = [
    details.outflows.length === 0 && {
      href: `${base}/planejamento`,
      text: 'O que você já sabe que vai pagar',
    },
    details.cards.length === 0 && { href: `${base}/contas`, text: 'O cartão, se você usa um' },
    details.savingsTargetCents === 0 && {
      href: `${base}/previsao#plano`,
      text: 'Quanto você quer guardar por mês',
    },
  ].filter((step) => step !== false);

  // Falta uma coisa só: é escolha de quem usa, e não começo de conta.
  if (steps.length < 2) return null;

  return (
    <MarginRow margin="para o número ficar mais certo">
      <ul>
        {steps.map((step) => (
          <li key={step.text}>
            <Link href={step.href} className="lk">
              {step.text}
            </Link>
          </li>
        ))}
      </ul>
    </MarginRow>
  );
}
