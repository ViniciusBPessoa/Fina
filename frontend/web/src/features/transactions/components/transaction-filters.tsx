'use client';

/**
 * A barra de filtros (UC-055). Tudo aqui escreve na URL, não em estado local.
 *
 * REDESENHO: eram nove controles sempre abertos — uma parede de campos vazios
 * ocupando um terço da tela antes de qualquer lançamento aparecer. Na captura
 * dava para contar: a lista só começava a 520px do topo. E, pior, um recorte
 * aplicado ficava invisível, porque um `<select>` mostrando "Alimentação" não
 * se distingue de um mostrando "Todas" sem lê-lo.
 *
 * Agora: a busca e o período ficam sempre à mão, porque são o que quase todo
 * mundo usa; o resto abre num botão; e o que está filtrando aparece como
 * etiqueta, cada uma com o seu × para tirar só aquela. Antes, tirar um filtro
 * de seis exigia achar o seletor certo e voltar para "Todas".
 *
 * O painel já nasce aberto quando se chega com filtros na URL — um recorte
 * colado de um link não pode ficar escondido atrás de um botão.
 */

import { useState } from 'react';
import { CalendarDays, SlidersHorizontal, X } from 'lucide-react';
import type { Account, Category, Tag } from '@fina/contracts';
import { formatDate } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
    <span className="bg-primary-soft text-primary inline-flex items-center gap-1 rounded-full py-1 pr-1 pl-2.5 text-xs font-medium">
      {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remover filtro ${removeLabel ?? String(label)}`}
        className="hover:bg-primary/15 grid size-4 place-items-center rounded-full transition-colors"
      >
        <X className="size-3" aria-hidden />
      </button>
    </span>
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
    <Card className="p-3 sm:p-4">
      {/* A busca ganha a linha inteira no celular.
          Numa tela de 390px, ela e os dois campos de data na mesma linha
          somavam mais que a largura disponível, e o `flex-1` da busca a
          espremia até sumir: o rótulo "Buscar" saía por cima do "De" e o
          campo ficava com trinta pixels. */}
      <div className="space-y-2 sm:flex sm:flex-wrap sm:items-end sm:gap-2 sm:space-y-0">
        <div className="min-w-0 sm:max-w-80 sm:flex-1">
          <SearchBox value={state.q ?? ''} onChange={(q) => setFilter({ q })} />
        </div>

        {/* Os dois campos de data dividem a linha ao meio no celular, e os
            dois botões ficam na linha de baixo. Numa única linha que envolve,
            os botões não encolhem e as datas encolhiam até virar dois
            quadradinhos de trinta pixels. */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-end">
          <Input
            label="De"
            type="date"
            value={state.from ?? ''}
            onChange={(e) => setFilter({ from: e.target.value || null })}
            className="min-w-0 sm:w-38"
          />
          <Input
            label="Até"
            type="date"
            value={state.to ?? ''}
            onChange={(e) => setFilter({ to: e.target.value || null })}
            className="min-w-0 sm:w-38"
          />
        </div>

        <div className="flex gap-2">
          <Button variant="outline" onClick={thisMonth}>
            <CalendarDays aria-hidden />
            Este mês
          </Button>

          <Button
            variant={open ? 'subtle' : 'outline'}
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
          >
            <SlidersHorizontal aria-hidden />
            Mais filtros
          </Button>
        </div>
      </div>

      {open && (
        <div className="border-border mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4">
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
        <div className="border-border mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
          <span className="text-muted-foreground text-xs">Filtrando por:</span>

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
                <>
                  a partir de <Money cents={state.minCents} />
                </>
              }
              removeLabel="valor mínimo"
              onRemove={() => setFilter({ minCents: null })}
            />
          )}
          {state.maxCents !== null && (
            <Chip
              label={
                <>
                  até <Money cents={state.maxCents} />
                </>
              }
              removeLabel="valor máximo"
              onRemove={() => setFilter({ maxCents: null })}
            />
          )}

          <Button variant="ghost" size="sm" onClick={clear} className="ml-auto">
            Limpar tudo
          </Button>
        </div>
      )}
    </Card>
  );
}
