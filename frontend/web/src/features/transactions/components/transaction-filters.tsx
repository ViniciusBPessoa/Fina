'use client';

/**
 * A barra de filtros (UC-055). Tudo aqui escreve na URL, não em estado local.
 *
 * A busca e o período ficam sempre à mão, porque são o que quase todo mundo usa;
 * o resto abre num botão; e o que está filtrando aparece escrito, cada palavra
 * com o seu × para tirar só aquela. Sem isso um recorte aplicado fica invisível:
 * um `<select>` mostrando "Alimentação" não se distingue de um mostrando "Todas"
 * sem lê-lo.
 *
 * O painel já nasce aberto quando se chega com filtros na URL — um recorte
 * colado de um link não pode ficar escondido atrás de um botão.
 */

import { useState } from 'react';
import { X } from 'lucide-react';
import type { Account, Category, Tag } from '@fina/contracts';
import { formatDate } from '@/lib/format';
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

  // Os filtros "avançados" são os que ficam escondidos. A busca e as datas
  // não contam: elas estão sempre visíveis, e ver o painel abrir por causa
  // delas seria movimento sem motivo.
  const advancedActive =
    [state.accountId, state.categoryId, state.tagId, state.type, state.status].some(
      (v) => v !== null && v !== '',
    ) ||
    state.minCents !== null ||
    state.maxCents !== null;

  const [open, setOpen] = useState(advancedActive);

  const accountName = accounts.find((a) => a.id === state.accountId)?.name;
  const categoryName = categories.find((c) => c.id === state.categoryId)?.name;
  const tagName = tags.find((t) => t.id === state.tagId)?.name;

  return (
    <div>
      {/* A busca ganha a linha inteira no celular.
          Numa tela de 390px, ela e os dois campos de data na mesma linha
          somavam mais que a largura disponível, e o `flex-1` da busca a
          espremia até sumir: o rótulo "Buscar" saía por cima do "De" e o
          campo ficava com trinta pixels. */}
      <div className="space-y-3 sm:flex sm:flex-wrap sm:items-end sm:gap-x-7 sm:gap-y-3 sm:space-y-0">
        <div className="min-w-0 sm:max-w-80 sm:flex-1">
          <SearchBox value={state.q ?? ''} onChange={(q) => setFilter({ q })} />
        </div>

        {/* Os dois campos de data dividem a linha ao meio no celular, e os
            dois botões ficam na linha de baixo. Numa única linha que envolve,
            os botões não encolhem e as datas encolhiam até virar dois
            quadradinhos de trinta pixels. */}
        <div className="grid grid-cols-2 gap-5 sm:flex sm:items-end">
          <Input
            label="De"
            type="date"
            value={state.from ?? ''}
            onChange={(e) => setFilter({ from: e.target.value || null })}
            className="min-w-0 sm:w-[9.5rem]"
          />
          <Input
            label="Até"
            type="date"
            value={state.to ?? ''}
            onChange={(e) => setFilter({ to: e.target.value || null })}
            className="min-w-0 sm:w-[9.5rem]"
          />
        </div>

        <div className="flex gap-6">
          <Button variant="outline" onClick={thisMonth}>
            Este mês
          </Button>

          <Button variant="outline" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? 'Menos filtros' : 'Mais filtros'}
          </Button>
        </div>
      </div>

      {open && (
        <div className="animate-open mt-5 grid gap-x-7 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            label="Conta"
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
            value={state.sort}
            onChange={(e) => setFilter({ sort: e.target.value })}
          >
            <option value="date:desc">Mais recentes primeiro</option>
            <option value="date:asc">Mais antigos primeiro</option>
            <option value="amount:desc">Maior valor</option>
            <option value="amount:asc">Menor valor</option>
          </Select>
        </div>
      )}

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
