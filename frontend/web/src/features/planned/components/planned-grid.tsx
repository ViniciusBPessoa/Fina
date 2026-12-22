'use client';

/**
 * A grade mês a mês (UC-078): itens nas linhas, meses nas colunas.
 *
 * Duas decisões de tela que vêm direto das regras:
 *
 *   A célula de item com valor que VARIA é digitável. Cada valor digitado grava
 *   um `PlannedOverride` daquele mês — só as exceções são gravadas, a ocorrência
 *   em si continua sendo calculada. Esvaziar a célula APAGA a exceção e devolve
 *   o valor do item, e é por isso que o campo aceita ficar vazio em vez de
 *   exigir um número.
 *
 *   Um mês pode ter MAIS DE UMA ocorrência (item semanal), e aí a célula deixa
 *   de ser digitável e passa a abrir o painel. Somar três semanas num campo de
 *   edição faria o valor digitado significar algo que ninguém pediu.
 */

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Occurrence, PlannedItem } from '@fina/contracts';
import { formatMonthShort } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUpsertOverrides } from '../api';
import { OccurrenceSheet } from './occurrence-sheet';

import { Money, PlannedMoney } from '@/components/ui/money';
interface PlannedGridProps {
  wsId: string;
  items: PlannedItem[];
  occurrences: Occurrence[];
  months: string[];
  canEdit: boolean;
  onPrev: () => void;
  onNext: () => void;
}

export function PlannedGrid({
  wsId,
  items,
  occurrences,
  months,
  canEdit,
  onPrev,
  onNext,
}: PlannedGridProps) {
  const [open, setOpen] = useState<Occurrence[] | null>(null);

  /** `itemId:YYYY-MM` → as ocorrências daquela célula. */
  const cells = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    for (const occurrence of occurrences) {
      const key = `${occurrence.plannedItemId}:${occurrence.date.slice(0, 7)}`;
      const list = map.get(key) ?? [];
      list.push(occurrence);
      map.set(key, list);
    }
    return map;
  }, [occurrences]);

  /** O total de cada mês, por sinal — a linha de fechamento da grade. */
  const monthTotals = useMemo(() => {
    const totals = new Map<string, { income: number; expense: number }>();
    for (const month of months) totals.set(month, { income: 0, expense: 0 });

    for (const occurrence of occurrences) {
      if (occurrence.status === 'SKIPPED') continue;
      const bucket = totals.get(occurrence.date.slice(0, 7));
      if (!bucket) continue;
      const cents =
        occurrence.status === 'REALIZED'
          ? (occurrence.realizedAmountCents ?? occurrence.amountCents)
          : occurrence.amountCents;
      if (occurrence.type === 'INCOME') bucket.income += cents;
      else bucket.expense += cents;
    }
    return totals;
  }, [occurrences, months]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" size="sm" onClick={onPrev}>
          <ChevronLeft className="size-4" />
          Antes
        </Button>
        <p className="text-muted-foreground text-xs">
          Clique numa célula para confirmar, ajustar, adiar ou marcar que não vai acontecer.
        </p>
        <Button variant="outline" size="sm" onClick={onNext}>
          Depois
          <ChevronRight className="size-4" />
        </Button>
      </div>

      <div className="border-border overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[46rem] border-collapse text-sm">
          <thead>
            <tr className="border-border bg-muted/40 border-b">
              <th className="bg-background sticky left-0 z-10 px-3 py-2 text-left font-medium">
                Previsto
              </th>
              {months.map((month) => (
                <th key={month} className="px-3 py-2 text-right font-medium whitespace-nowrap">
                  {formatMonthShort(month)}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-border border-b last:border-0">
                <th
                  scope="row"
                  className="bg-background sticky left-0 z-10 max-w-[14rem] px-3 py-2 text-left font-normal"
                >
                  <span className="block truncate">{item.name}</span>
                  <span className="text-muted-foreground flex items-center gap-1 text-xs">
                    {item.type === 'INCOME' ? 'entra' : 'sai'}
                    {item.amountMode === 'VARIABLE' && ' · varia'}
                    {item.amountMode === 'RANGE' && ' · faixa'}
                    {item.autoConfirm && ' · automático'}
                  </span>
                </th>

                {months.map((month) => (
                  <Cell
                    key={month}
                    wsId={wsId}
                    item={item}
                    month={month}
                    occurrences={cells.get(`${item.id}:${month}`) ?? []}
                    canEdit={canEdit}
                    onOpen={setOpen}
                  />
                ))}
              </tr>
            ))}
          </tbody>

          <tfoot>
            <tr className="border-border bg-muted/40 border-t">
              <th className="bg-background sticky left-0 z-10 px-3 py-2 text-left font-medium">
                Saldo do mês
              </th>
              {months.map((month) => {
                const bucket = monthTotals.get(month) ?? { income: 0, expense: 0 };
                const net = bucket.income - bucket.expense;
                return (
                  <td
                    key={month}
                    className={cn(
                      'px-3 py-2 text-right font-medium tabular-nums',
                      net < 0 && 'text-expense',
                    )}
                  >
                    <Money cents={net} />
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>

      {open && (
        <OccurrenceSheet
          wsId={wsId}
          occurrences={open}
          canEdit={canEdit}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function Cell({
  wsId,
  item,
  month,
  occurrences,
  canEdit,
  onOpen,
}: {
  wsId: string;
  item: PlannedItem;
  month: string;
  occurrences: Occurrence[];
  canEdit: boolean;
  onOpen: (occurrences: Occurrence[]) => void;
}) {
  const overrides = useUpsertOverrides(wsId);
  const [draft, setDraft] = useState<string | null>(null);

  if (occurrences.length === 0) {
    return <td className="text-muted-foreground px-3 py-2 text-right">—</td>;
  }

  const single = occurrences.length === 1 ? occurrences[0] : null;

  // Digitável só quando faz sentido: valor que varia, uma ocorrência no mês,
  // ainda não confirmada, e com permissão de escrita.
  const editable =
    canEdit && single !== null && item.amountMode === 'VARIABLE' && single.status === 'PENDING';

  const total = occurrences.reduce(
    (sum, o) =>
      sum + (o.status === 'REALIZED' ? (o.realizedAmountCents ?? o.amountCents) : o.amountCents),
    0,
  );

  const allSkipped = occurrences.every((o) => o.status === 'SKIPPED');
  const anyRealized = occurrences.some((o) => o.status === 'REALIZED');

  async function save(text: string) {
    setDraft(null);
    if (!single) return;

    const trimmed = text.trim().replace(/\./g, '').replace(',', '.');
    const parsed = trimmed === '' ? null : Math.round(Number(trimmed) * 100);
    if (parsed !== null && !Number.isFinite(parsed)) return;
    if (parsed === single.amountCents) return;
    // Entrou e saiu sem digitar, e não havia exceção para apagar.
    if (parsed === null && !single.adjusted) return;

    await overrides.mutateAsync({
      id: item.id,
      input: {
        entries: [
          {
            occurrenceDate: single.occurrenceDate,
            // Valor nulo APAGA a exceção: a célula vazia significa "volte a
            // usar o valor do item".
            status: 'ADJUSTED',
            amountCents: parsed,
          },
        ],
      },
    });
  }

  return (
    // O duplo clique mora na célula: o primeiro clique troca o botão pelo campo,
    // e um `onDoubleClick` no botão nunca chegava a disparar.
    <td
      className="px-1 py-1 text-right"
      onDoubleClick={() => {
        setDraft(null);
        onOpen(occurrences);
      }}
    >
      {draft !== null ? (
        <input
          autoFocus
          data-money
          inputMode="decimal"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => void save(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') setDraft(null);
          }}
          className="border-ring bg-background w-24 rounded border px-2 py-1 text-right tabular-nums outline-none"
          aria-label={`Valor de ${item.name} em ${formatMonthShort(month)}`}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            if (editable) {
              // Sem estimativa o campo abre vazio, e não com um "0,00" a apagar.
              const cents = single?.amountCents ?? 0;
              setDraft(cents === 0 ? '' : (cents / 100).toFixed(2).replace('.', ','));
            } else onOpen(occurrences);
          }}
          title={
            editable
              ? 'Clique para digitar o valor deste mês; duplo clique para as outras ações'
              : 'Clique para ver as ações'
          }
          className={cn(
            'hover:bg-accent w-full rounded px-2 py-1 text-right tabular-nums transition',
            allSkipped && 'text-muted-foreground line-through',
            anyRealized && 'text-income',
            item.type === 'EXPENSE' && !allSkipped && !anyRealized && 'text-foreground',
          )}
        >
          <span className="block">
            {/* Variável sem nenhuma realização ainda: a estimativa é zero
                porque não há o que medir, e "R$ 0,00 estimada" afirmava um
                valor que ninguém estimou (etapa 12). */}
            <PlannedMoney cents={total} />
          </span>
          <span className="text-muted-foreground block text-[0.65rem] leading-tight">
            {occurrences.length > 1 && `${occurrences.length}× · `}
            {single?.postponed && 'adiada'}
            {single?.status === 'REALIZED' && 'confirmada'}
            {single?.status === 'PENDING' && single.adjusted && 'ajustada'}
            {single?.status === 'PENDING' &&
              !single.adjusted &&
              single.estimated &&
              total > 0 &&
              'estimada'}
          </span>
        </button>
      )}
    </td>
  );
}

/** A legenda: sem ela a grade é um monte de números sem estado visível. */
export function GridLegend() {
  return (
    <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
      <Badge tone="neutral">Prevista</Badge>
      <Badge tone="income">Confirmada</Badge>
      <Badge tone="warning">Adiada</Badge>
      <Badge tone="muted">Não vai acontecer</Badge>
      <span>· valor riscado = não vai acontecer</span>
    </div>
  );
}
