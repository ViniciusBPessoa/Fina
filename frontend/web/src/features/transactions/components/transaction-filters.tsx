'use client';

/**
 * A barra de filtros (UC-055). Tudo aqui escreve na URL, não em estado local.
 *
 * No computador os campos ficam todos à vista, na coluna ao lado da lista. No
 * celular só a busca fica à mão, e o resto abre num botão: antes eles ocupavam a
 * primeira tela inteira, e o extrato só começava depois de rolar. O que está
 * filtrando aparece escrito, cada palavra com o seu × para tirar só aquela. Sem isso um recorte aplicado fica invisível:
 * um `<select>` mostrando "Alimentação" não se distingue de um mostrando "Todas"
 * sem lê-lo.
 *
 * O painel do celular já nasce aberto quando se chega com filtros na URL — um
 * recorte colado de um link não pode ficar escondido atrás de um botão.
 */

import { useState } from 'react';
import { X } from 'lucide-react';
import type { Account, Category, Tag } from '@fina/contracts';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Money } from '@/components/ui/money';
import { MoneyInput } from '@/components/ui/money-input';
import { SearchBox } from './search-box';
import type { useTransactionFilters } from '../hooks/use-transaction-filters';

interface FiltersProps {
  filters: ReturnType<typeof useTransactionFilters>;
  accounts: Account[];
  categories: Category[];
  tags: Tag[];
}

const TYPE_LABEL: Record<string, string> = {
  EXPENSE: 'Despesa',
  INCOME: 'Receita',
  TRANSFER: 'Transferência',
};

const STATUS_LABEL: Record<string, string> = {
  CLEARED: 'Efetivado',
  PENDING: 'Pendente',
};

/** Uma etiqueta do recorte atual, com o botão que a remove. */
function Chip({
  label,
  removeLabel,
  onRemove,
}: {
  label: React.ReactNode;
  /** O nome do filtro para o leitor de tela, quando `label` não é só texto. */
  removeLabel?: string;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={`Remover filtro ${removeLabel ?? String(label)}`}
      className="hover:decoration-foreground inline-flex min-h-target items-center gap-1.5 font-bold decoration-transparent hover:line-through"
    >
      {label}
      <X className="size-3.5" aria-hidden />
    </button>
  );
}

export function TransactionFilters({ filters, accounts, categories, tags }: FiltersProps) {
  const { state, setFilter, clear, thisMonth, activeCount } = filters;

  const [open, setOpen] = useState(
    // A busca não conta: ela está sempre visível.
    () => activeCount > (state.q ? 1 : 0),
  );

  const accountName = accounts.find((a) => a.id === state.accountId)?.name;
  const categoryName = categories.find((c) => c.id === state.categoryId)?.name;
  const tagName = tags.find((t) => t.id === state.tagId)?.name;

  return (
    <div>
      <div className="flex items-end gap-4">
        <div className="min-w-0 flex-1">
          <SearchBox value={state.q ?? ''} onChange={(q) => setFilter({ q })} />
        </div>
        <Button
          variant="outline"
          className="desk:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
        >
          {open ? 'Menos filtros' : 'Filtros'}
        </Button>
      </div>

      <div
        className={cn(
          'animate-open mt-4 grid grid-cols-2 gap-x-4 gap-y-3.5',
          !open && 'max-desk:hidden',
        )}
      >
        <Input
          label="De"
          type="date"
          value={state.from ?? ''}
          onChange={(e) => setFilter({ from: e.target.value || null })}
          className="min-w-0"
        />
        <Input
          label="Até"
          type="date"
          value={state.to ?? ''}
          onChange={(e) => setFilter({ to: e.target.value || null })}
          className="min-w-0"
        />
        <Button
          variant="outline"
          size="sm"
          onClick={thisMonth}
          className="col-span-2 -my-2 justify-self-start"
        >
          Este mês
        </Button>
        <Select
          label="Conta"
          className="col-span-2"
          value={state.accountId ?? ''}
          onChange={(e) => setFilter({ accountId: e.target.value || null })}
        >
          <option value="">Todas</option>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>

        <Select
          label="Categoria"
          className="col-span-2"
          value={state.categoryId ?? ''}
          onChange={(e) => setFilter({ categoryId: e.target.value || null })}
        >
          <option value="">Todas</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.parentId ? '— ' : ''}
              {category.name}
            </option>
          ))}
        </Select>

        <Select
          label="Tipo"
          value={state.type ?? ''}
          onChange={(e) => setFilter({ type: e.target.value || null })}
        >
          <option value="">Todos</option>
          <option value="EXPENSE">Despesa</option>
          <option value="INCOME">Receita</option>
          <option value="TRANSFER">Transferência</option>
        </Select>

        <Select
          label="Situação"
          value={state.status ?? ''}
          onChange={(e) => setFilter({ status: e.target.value || null })}
        >
          <option value="">Todas</option>
          <option value="CLEARED">Efetivado</option>
          <option value="PENDING">Pendente</option>
        </Select>

        {tags.length > 0 && (
          <Select
            label="Etiqueta"
            className="col-span-2"
            value={state.tagId ?? ''}
            onChange={(e) => setFilter({ tagId: e.target.value || null })}
          >
            <option value="">Todas</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </Select>
        )}

        <MoneyInput
          label="Valor mínimo"
          valueCents={state.minCents}
          onValueChange={(cents) => setFilter({ minCents: cents })}
        />
        <MoneyInput
          label="Valor máximo"
          valueCents={state.maxCents}
          onValueChange={(cents) => setFilter({ maxCents: cents })}
        />

        <Select
          label="Ordenar por"
          className="col-span-2"
          value={state.sort}
          onChange={(e) => setFilter({ sort: e.target.value })}
        >
          <option value="date:desc">Mais recentes primeiro</option>
          <option value="date:asc">Mais antigos primeiro</option>
          <option value="amount:desc">Maior valor</option>
          <option value="amount:asc">Menor valor</option>
        </Select>
      </div>

      {activeCount > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-5">
          <span className="text-muted-foreground">Só o que é</span>

          {state.q && <Chip label={`"${state.q}"`} onRemove={() => setFilter({ q: null })} />}
          {state.from && (
            <Chip
              label={`de ${formatDate(state.from)}`}
              onRemove={() => setFilter({ from: null })}
            />
          )}
          {state.to && (
            <Chip label={`até ${formatDate(state.to)}`} onRemove={() => setFilter({ to: null })} />
          )}
          {accountName && (
            <Chip label={accountName} onRemove={() => setFilter({ accountId: null })} />
          )}
          {categoryName && (
            <Chip label={categoryName} onRemove={() => setFilter({ categoryId: null })} />
          )}
          {/* Sem este chip, quem chega do fecho do mês por `?uncategorized=1`
              veria uma lista curta sem nada explicando por quê — e concluiria
              que os lançamentos sumiram. */}
          {state.uncategorized && (
            <Chip label="sem categoria" onRemove={() => setFilter({ uncategorized: null })} />
          )}
          {tagName && <Chip label={tagName} onRemove={() => setFilter({ tagId: null })} />}
          {state.type && (
            <Chip
              label={TYPE_LABEL[state.type] ?? state.type}
              onRemove={() => setFilter({ type: null })}
            />
          )}
          {state.status && (
            <Chip
              label={STATUS_LABEL[state.status] ?? state.status}
              onRemove={() => setFilter({ status: null })}
            />
          )}
          {state.minCents !== null && (
            <Chip
              label={
                <span>
                  a partir de <Money cents={state.minCents} />
                </span>
              }
              removeLabel="valor mínimo"
              onRemove={() => setFilter({ minCents: null })}
            />
          )}
          {state.maxCents !== null && (
            <Chip
              label={
                <span>
                  até <Money cents={state.maxCents} />
                </span>
              }
              removeLabel="valor máximo"
              onRemove={() => setFilter({ maxCents: null })}
            />
          )}

          <Button variant="outline" size="sm" onClick={clear}>
            Limpar tudo
          </Button>
        </div>
      )}
    </div>
  );
}
