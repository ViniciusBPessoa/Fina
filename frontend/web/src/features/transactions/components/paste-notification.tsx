'use client';

import { useMemo, useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import type { Account, Transaction } from '@fina/contracts';
import { parseNotification } from '@fina/parsers';
import { today } from '@fina/utils';
import { Button } from '@/components/ui/button';
import { CategoryAvatar } from '@/components/ui/category-avatar';
import { Money } from '@/components/ui/money';
import { Sheet } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { formatShortDate } from '@/lib/format';

export type TransactionDraft = Partial<
  Pick<Transaction, 'type' | 'date' | 'amountCents' | 'description' | 'accountId'>
>;

/**
 * Colar a notificação do banco (etapa 12).
 *
 * A pessoa copia o texto da notificação — "Compra de R$ 54,90 APROVADA em
 * IFOOD…" — e cola aqui. O parser (`@fina/parsers`, com testes para Nubank,
 * Itaú, Bradesco, Inter, C6, Santander e Pix) acha valor, direção,
 * estabelecimento e data, e a tela MOSTRA o que entendeu antes de seguir: se
 * leu errado, a pessoa vê aqui, e não depois de salvo.
 *
 * "Continuar" abre o formulário de lançamento de sempre, preenchido. Nada é
 * gravado por este componente.
 *
 * A conta é um palpite: notificação de cartão vai para o primeiro cartão
 * cadastrado; o resto, para a primeira conta corrente. Os quatro dígitos do
 * cartão não ajudam porque o Fina não os guarda — e não deveria guardar.
 */
export function PasteNotificationSheet({
  open,
  onClose,
  accounts,
  onContinue,
}: {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
  onContinue: (draft: TransactionDraft) => void;
}) {
  const [text, setText] = useState('');
  const parsed = useMemo(() => parseNotification(text, today()), [text]);

  const active = accounts.filter((a) => !a.archivedAt);
  const card = active.find((a) => a.type === 'CREDIT_CARD');
  const checking =
    active.find((a) => a.type === 'CHECKING') ?? active.find((a) => a.type !== 'CREDIT_CARD');
  const account =
    parsed?.channel === 'CARD' && parsed.type === 'EXPENSE' ? (card ?? checking) : checking;

  function close() {
    setText('');
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Colar notificação do banco"
      description="Copie o texto da notificação de compra ou de Pix e cole aqui."
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!parsed}
            onClick={() => {
              if (!parsed) return;
              onContinue({
                type: parsed.type,
                amountCents: parsed.amountCents,
                description: parsed.description,
                date: parsed.date,
                ...(account ? { accountId: account.id } : {}),
              });
              setText('');
            }}
          >
            Continuar
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <Textarea
          id="notificacao"
          label="Texto da notificação"
          rows={4}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Compra de R$ 54,90 APROVADA em IFOOD para o cartão com final 1234."
        />

        {text.trim() === '' ? (
          <div className="bg-muted text-muted-foreground flex items-start gap-3 rounded-2xl p-4 text-sm">
            <ClipboardPaste className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              No celular, segure a notificação e escolha <strong>Copiar</strong>. Funciona com as
              notificações de compra e de Pix do Nubank, Itaú, Bradesco, Inter, C6, Santander e
              outros bancos que escrevem o valor em reais.
            </p>
          </div>
        ) : parsed ? (
          <div>
            <p className="eyebrow mb-2">O que eu entendi</p>
            <div className="border-border flex items-center gap-3 rounded-2xl border p-4">
              <CategoryAvatar name={parsed.description} type={parsed.type} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{parsed.description}</p>
                <p className="text-muted-foreground text-xs">
                  {formatShortDate(parsed.date)} · {parsed.type === 'INCOME' ? 'entrada' : 'saída'}
                  {account && ` · ${account.name}`}
                </p>
              </div>
              <Money
                cents={parsed.amountCents}
                signed={parsed.type}
                className={parsed.type === 'INCOME' ? 'text-income font-bold' : 'font-bold'}
              />
            </div>
            <p className="text-muted-foreground mt-2 text-xs">
              No próximo passo você escolhe a categoria e confere tudo antes de salvar.
            </p>
          </div>
        ) : (
          <p className="bg-warning-soft rounded-2xl p-4 text-sm">
            Não achei um valor em reais nesse texto. Confira se copiou a notificação inteira — ela
            precisa ter algo como <strong>R$ 54,90</strong>.
          </p>
        )}
      </div>
    </Sheet>
  );
}
