'use client';

/**
 * A barra de filtros (UC-055). Tudo aqui escreve na URL, não em estado local.
 */

import type { Account, Category, Tag } from '@fina/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { MoneyInput } from '@/components/ui/money-input';
import { SearchBox } from './search-box';
import type { useTransactionFilters } from '../hooks/use-transaction-filters';

interface FiltersProps {
  filters: ReturnType<typeof useTransactionFilters>;
  accounts: Account[];
  categories: Category[];
  tags: Tag[];
}

export function TransactionFilters({ filters, accounts, categories, tags }: FiltersProps) {
  const { state, setFilter, clear, thisMonth, activeCount } = filters;

  return (
    <div className="border-border space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-end gap-2">
        <SearchBox value={state.q ?? ''} onChange={(q) => setFilter({ q })} />

        <Input
          label="De"
          type="date"
          value={state.from ?? ''}
          onChange={(e) => setFilter({ from: e.target.value || null })}
          className="w-40"
        />
        <Input
          label="Até"
          type="date"
          value={state.to ?? ''}
          onChange={(e) => setFilter({ to: e.target.value || null })}
          className="w-40"
        />

        <Button variant="outline" size="sm" onClick={thisMonth}>
          Este mês
        </Button>

        {activeCount > 0 && (
          <Button variant="ghost" size="sm" onClick={clear}>
            Limpar {activeCount} filtro{activeCount > 1 ? 's' : ''}
          </Button>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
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
    </div>
  );
}
