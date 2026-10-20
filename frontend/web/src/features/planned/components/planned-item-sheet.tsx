'use client';

/**
 * Formulário do lançamento previsto (UC-074 a UC-077).
 *
 * O formulário muda de forma conforme duas escolhas, e é isso que o torna
 * diferente dos outros: a FREQUÊNCIA decide se aparece dia do mês ou dia da
 * semana, e o MODO DE VALOR decide se aparece um valor, uma faixa ou uma média.
 * Mostrar todos os campos sempre faria a pessoa preencher coisas que o item
 * ignora — e o banco recusaria depois, o que é pior.
 */

import { useState } from 'react';
import type {
  Account,
  CategoryTreeNode,
  CreatePlannedItemInput,
  PlannedAmountMode,
  PlannedCertainty,
  PlannedEstimateMode,
  PlannedFrequency,
  PlannedItem,
} from '@fina/contracts';
import { today } from '@fina/utils';
import { ApiError } from '@/lib/api-client';
import { AMOUNT_MODE_LABEL, CERTAINTY_LABEL, FREQUENCY_LABEL, WEEKDAY_LABEL } from '@/lib/format';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import { useCreatePlannedItem, useUpdatePlannedItem } from '../api';

const FREQUENCIES: PlannedFrequency[] = ['MONTHLY', 'WEEKLY', 'YEARLY', 'ONCE'];
const MODES: PlannedAmountMode[] = ['FIXED', 'VARIABLE', 'RANGE'];
const CERTAINTIES: PlannedCertainty[] = ['CONFIRMED', 'PROBABLE', 'UNCERTAIN'];

interface PlannedItemSheetProps {
  wsId: string;
  open: boolean;
  onClose: () => void;
  /** `null` cria; um item edita. */
  item: PlannedItem | null;
  accounts: Account[];
  incomeCategories: CategoryTreeNode[];
  expenseCategories: CategoryTreeNode[];
}

export function PlannedItemSheet({
  wsId,
  open,
  onClose,
  item,
  accounts,
  incomeCategories,
  expenseCategories,
}: PlannedItemSheetProps) {
  const create = useCreatePlannedItem(wsId);
  const update = useUpdatePlannedItem(wsId);
  const editing = item !== null;

  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(item?.name ?? '');
  const [type, setType] = useState<'INCOME' | 'EXPENSE'>(item?.type ?? 'EXPENSE');
  const [accountId, setAccountId] = useState(item?.accountId ?? '');
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? '');
  const [frequency, setFrequency] = useState<PlannedFrequency>(item?.frequency ?? 'MONTHLY');
  const [interval, setInterval] = useState(String(item?.interval ?? 1));
  const [dayOfMonth, setDayOfMonth] = useState(String(item?.dayOfMonth ?? ''));
  const [dayOfWeek, setDayOfWeek] = useState(String(item?.dayOfWeek ?? 1));
  const [startDate, setStartDate] = useState(item?.startDate ?? today());
  const [endDate, setEndDate] = useState(item?.endDate ?? '');
  const [amountMode, setAmountMode] = useState<PlannedAmountMode>(item?.amountMode ?? 'FIXED');
  const [amountCents, setAmountCents] = useState<number | null>(item?.amountCents ?? null);
  const [minCents, setMinCents] = useState<number | null>(item?.minCents ?? null);
  const [maxCents, setMaxCents] = useState<number | null>(item?.maxCents ?? null);
  const [estimateFromLastN, setEstimateFromLastN] = useState(String(item?.estimateFromLastN ?? ''));
  const [estimateMode, setEstimateMode] = useState<PlannedEstimateMode>(
    item?.estimateMode ?? 'MEDIAN',
  );
  const [certainty, setCertainty] = useState<PlannedCertainty>(item?.certainty ?? 'CONFIRMED');
  const [autoConfirm, setAutoConfirm] = useState(item?.autoConfirm ?? false);

  const pending = create.isPending || update.isPending;
  const categories = type === 'INCOME' ? incomeCategories : expenseCategories;

  // Cartão não recebe previsto: confirmar exigiria resolver fatura, que é da
  // etapa 8. Tirar da lista é melhor que deixar escolher e recusar no envio.
  const usable = accounts.filter((a) => a.type !== 'CREDIT_CARD' && !a.archivedAt);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const shared = {
      name,
      accountId,
      categoryId,
      frequency,
      interval: frequency === 'ONCE' ? 1 : Number(interval || 1),
      dayOfMonth: frequency === 'MONTHLY' && dayOfMonth ? Number(dayOfMonth) : null,
      dayOfWeek: frequency === 'WEEKLY' ? Number(dayOfWeek) : null,
      startDate,
      endDate: endDate || null,
      amountMode,
      amountCents: amountMode === 'RANGE' ? amountCents : (amountCents ?? null),
      minCents: amountMode === 'RANGE' ? minCents : null,
      maxCents: amountMode === 'RANGE' ? maxCents : null,
      estimateFromLastN:
        amountMode === 'VARIABLE' && estimateFromLastN ? Number(estimateFromLastN) : null,
      estimateMode,
      certainty,
      autoConfirm,
    };

    try {
      if (editing) {
        await update.mutateAsync({ id: item.id, input: shared });
      } else {
        await create.mutateAsync({ ...shared, type } as CreatePlannedItemInput);
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não consegui salvar.');
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={editing ? 'Editar previsto' : 'Novo previsto'}
      description={
        editing
          ? 'As mudanças valem para as ocorrências futuras. As já confirmadas viraram lançamentos e não mudam.'
          : 'Algo que você sabe que vai entrar ou sair.'
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button type="submit" form="planned-form" disabled={pending}>
            {pending ? 'Salvando…' : 'Salvar'}
          </Button>
        </>
      }
    >
      <form id="planned-form" onSubmit={onSubmit} className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}

        <Input
          label="Nome"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Aluguel, salário, conta de luz…"
          required
          autoFocus
        />

        {!editing && (
          <Select
            label="Entra ou sai?"
            value={type}
            onChange={(e) => {
              setType(e.target.value as 'INCOME' | 'EXPENSE');
              // A categoria da lista anterior não serve para o novo tipo.
              setCategoryId('');
            }}
            hint="Não dá para mudar depois: trocar o sinal mexeria nas ocorrências já confirmadas."
          >
            <option value="EXPENSE">Sai — despesa</option>
            <option value="INCOME">Entra — receita</option>
          </Select>
        )}

        <Select
          label="Conta"
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          required
        >
          <option value="">Escolha…</option>
          {usable.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>

        <Select
          label="Categoria"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          required
        >
          <option value="">Escolha…</option>
          {categories.map((category) => (
            <optgroup key={category.id} label={category.name}>
              <option value={category.id}>{category.name}</option>
              {category.children.map((child) => (
                <option key={child.id} value={child.id}>
                  {'  '}
                  {child.name}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>

        <hr className="border-border" />

        <Select
          label="Com que frequência"
          value={frequency}
          onChange={(e) => setFrequency(e.target.value as PlannedFrequency)}
        >
          {FREQUENCIES.map((f) => (
            <option key={f} value={f}>
              {FREQUENCY_LABEL[f]}
            </option>
          ))}
        </Select>

        {frequency !== 'ONCE' && (
          <Input
            label="A cada quantos períodos"
            type="number"
            min={1}
            max={60}
            value={interval}
            onChange={(e) => setInterval(e.target.value)}
            hint={
              frequency === 'WEEKLY'
                ? '1 = toda semana · 2 = a cada duas semanas'
                : frequency === 'MONTHLY'
                  ? '1 = todo mês · 3 = a cada trimestre'
                  : '1 = todo ano'
            }
          />
        )}

        {frequency === 'MONTHLY' && (
          <Input
            label="Dia do mês"
            type="number"
            min={1}
            max={31}
            value={dayOfMonth}
            onChange={(e) => setDayOfMonth(e.target.value)}
            hint="Dia 31 cai no último dia dos meses que não têm 31 — e não pula o mês."
          />
        )}

        {frequency === 'WEEKLY' && (
          <Select
            label="Dia da semana"
            value={dayOfWeek}
            onChange={(e) => setDayOfWeek(e.target.value)}
          >
            {WEEKDAY_LABEL.map((label, index) => (
              <option key={label} value={index}>
                {label}
              </option>
            ))}
          </Select>
        )}

        <Input
          label={frequency === 'ONCE' ? 'Quando' : 'A partir de'}
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          required
        />

        {frequency !== 'ONCE' && (
          <Input
            label="Até (opcional)"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            hint="Deixe vazio para não terminar."
          />
        )}

        <hr className="border-border" />

        <Select
          label="O valor"
          value={amountMode}
          onChange={(e) => setAmountMode(e.target.value as PlannedAmountMode)}
        >
          {MODES.map((m) => (
            <option key={m} value={m}>
              {AMOUNT_MODE_LABEL[m]}
            </option>
          ))}
        </Select>

        {amountMode === 'RANGE' ? (
          <>
            <MoneyInput label="Mínimo" valueCents={minCents} onValueChange={setMinCents} />
            <MoneyInput
              label="Esperado (opcional)"
              valueCents={amountCents}
              onValueChange={setAmountCents}
              hint="Vazio usa o meio da faixa."
            />
            <MoneyInput label="Máximo" valueCents={maxCents} onValueChange={setMaxCents} />
          </>
        ) : (
          <MoneyInput
            label={amountMode === 'VARIABLE' ? 'Valor padrão' : 'Valor'}
            valueCents={amountCents}
            onValueChange={setAmountCents}
            hint={
              amountMode === 'VARIABLE'
                ? 'Usado enquanto não houver histórico nem valor digitado na grade.'
                : undefined
            }
          />
        )}

        {amountMode === 'VARIABLE' && (
          <>
            <Input
              label="Estimar pelas últimas (opcional)"
              type="number"
              min={1}
              max={24}
              value={estimateFromLastN}
              onChange={(e) => setEstimateFromLastN(e.target.value)}
              hint="Ex.: 6 olha as seis últimas vezes que você confirmou este previsto."
            />

            {/* ETAPA 11. O campo era só o "quantas"; o "como" estava fixo na
                média, e a média é contaminada por um mês atípico: seis meses de
                mercado a R$ 800 mais um mês de R$ 3.000 dão média de R$ 1.114, e
                a previsão passa a reservar meio ano de um dinheiro que não vai
                ser gasto. A mediana devolve R$ 800.

                Os dois modos existem porque a resposta certa depende do gasto:
                luz oscila de verdade entre verão e inverno, e ali o mês alto não
                é acidente, é metade do ano. */}
            {estimateFromLastN && (
              <Select
                label="Como resumir essas vezes"
                value={estimateMode}
                onChange={(e) => setEstimateMode(e.target.value as PlannedEstimateMode)}
                hint={
                  estimateMode === 'MEDIAN'
                    ? 'A mediana ignora o mês fora do normal. Boa para gasto que tem um valor típico e um mês atípico de vez em quando.'
                    : 'A média conta todos os meses por igual. Boa para gasto que oscila de verdade, como luz no verão e no inverno.'
                }
              >
                <option value="MEDIAN">Valor do meio (mediana)</option>
                <option value="MEAN">Média</option>
              </Select>
            )}
          </>
        )}

        <hr className="border-border" />

        <Select
          label="Quanta certeza você tem"
          value={certainty}
          onChange={(e) => setCertainty(e.target.value as PlannedCertainty)}
          hint="A previsão da etapa 5 usa isso: o cenário conservador conta só o que é certo."
        >
          {CERTAINTIES.map((c) => (
            <option key={c} value={c}>
              {CERTAINTY_LABEL[c]}
            </option>
          ))}
        </Select>

        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={autoConfirm}
            onChange={(e) => setAutoConfirm(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            Confirmar sozinho na data
            <span className="text-muted-foreground block text-xs">
              Para débito automático e salário: a Fina cria o lançamento sem você precisar
              confirmar.
            </span>
          </span>
        </label>
      </form>
    </Sheet>
  );
}
