'use client';

/**
 * UC-106, UC-044 e UC-045 — enviar extrato e manter as regras.
 *
 * As duas coisas na mesma tela porque é o mesmo momento: quem acaba de revisar
 * uma importação e corrigiu dez categorias na mão é exatamente quem quer criar
 * a regra para não repetir isso no mês que vem.
 */

import { useState } from 'react';
import Link from 'next/link';
import { FileUp, Trash2 } from 'lucide-react';
import { useWorkspace } from '@/providers/workspace-provider';
import { useAccounts } from '@/features/accounts/api';
import { useCategories } from '@/features/categories/api';
import { UploadForm } from '@/features/imports/upload-form';
import {
  useCreateRule,
  useDeleteRule,
  useDiscardImport,
  useImports,
  useRules,
  useTestRule,
} from '@/features/imports/api';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { LoadError } from '@/components/ui/load-error';
import { Select } from '@/components/ui/select';
import { IMPORT_STATUS_LABEL, IMPORT_STATUS_TONE } from '@/features/imports/labels';
import { formatDateTime, plural } from '@/lib/format';

export default function ImportPage() {
  const ws = useWorkspace();
  const accounts = useAccounts(ws.workspaceId);
  const imports = useImports(ws.workspaceId);
  const discard = useDiscardImport(ws.workspaceId);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[1.375rem] leading-8 font-semibold tracking-tight">Importar extrato</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Pare de digitar. Envie o arquivo do banco, confira o que ele trouxe e confirme.
        </p>
      </header>

      <LoadError queries={[accounts, imports]} what="as importações" />

      {ws.canEdit && accounts.data && (
        <UploadForm wsId={ws.workspaceId} accounts={accounts.data.accounts} />
      )}

      <Card className="p-0">
        <div className="p-6 pb-3">
          <CardTitle>Importações recentes</CardTitle>
          <CardDescription className="mt-1">
            Enquanto estiver em revisão, nada foi gravado no extrato.
          </CardDescription>
        </div>

        {imports.data && imports.data.imports.length === 0 ? (
          <div className="px-6 pb-6">
            <EmptyState
              icon={FileUp}
              title="Nenhuma importação ainda"
              description="Exporte o extrato do seu banco em OFX ou CSV e envie aqui."
            />
          </div>
        ) : (
          <ul className="text-sm">
            {imports.data?.imports.map((batch) => (
              <li
                key={batch.id}
                className="border-border flex flex-wrap items-center justify-between gap-3 border-t px-6 py-3"
              >
                <div className="min-w-0">
                  <Link
                    href={`/w/${ws.workspaceId}/importar/${batch.id}`}
                    className="hover:text-primary font-medium"
                  >
                    {batch.fileName}
                  </Link>
                  <p className="text-muted-foreground text-xs">
                    {batch.accountName} · {formatDateTime(batch.createdAt)}
                    {batch.rowsTotal > 0 &&
                      ` · ${plural(batch.rowsTotal, 'lançamento', 'lançamentos')}`}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <Badge tone={IMPORT_STATUS_TONE[batch.status]}>
                    {IMPORT_STATUS_LABEL[batch.status]}
                  </Badge>
                  {ws.canEdit && batch.status !== 'COMMITTED' && (
                    <button
                      type="button"
                      aria-label={`Descartar a importação de ${batch.fileName}`}
                      onClick={() => discard.mutate(batch.id)}
                      className="text-muted-foreground hover:text-expense"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <RulesCard />
    </div>
  );
}

/** UC-044 e UC-045. */
function RulesCard() {
  const ws = useWorkspace();
  const rules = useRules(ws.workspaceId);
  const categories = useCategories(ws.workspaceId);
  const create = useCreateRule(ws.workspaceId);
  const remove = useDeleteRule(ws.workspaceId);
  const test = useTestRule(ws.workspaceId);

  const [pattern, setPattern] = useState('');
  const [categoryId, setCategoryId] = useState('');

  const expenses = (categories.data ?? []).filter((c) => c.type === 'EXPENSE');

  return (
    <Card>
      <CardTitle>Regras de categoria</CardTitle>
      <CardDescription className="mt-1">
        A regra <strong>sugere</strong> a categoria na revisão. Ela nunca grava sozinha.
      </CardDescription>

      {ws.canEdit && (
        <div className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <Input
              label="Quando a descrição contiver"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder="uber"
            />
            <Select
              label="Sugerir a categoria"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">Escolha</option>
              {expenses.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.parentId ? '— ' : ''}
                  {category.name}
                </option>
              ))}
            </Select>
            <div className="flex items-end gap-2">
              <Button
                variant="outline"
                onClick={() => test.mutate(pattern)}
                disabled={pattern.trim().length < 1 || test.isPending}
              >
                Testar
              </Button>
              <Button
                onClick={() => {
                  create.mutate(
                    { pattern, categoryId, priority: 0 },
                    { onSuccess: () => setPattern('') },
                  );
                }}
                disabled={pattern.trim().length < 2 || !categoryId || create.isPending}
              >
                Criar
              </Button>
            </div>
          </div>

          {/* UC-045: o que a regra casaria, contra o histórico REAL. É onde a
              pessoa descobre que "mercado" também pega "mercadolivre". */}
          {test.data && (
            <Alert tone={test.data.matched.length > 0 ? 'info' : 'error'}>
              {test.data.matched.length === 0
                ? `Nenhuma das ${test.data.total} descrições do seu histórico casa com este padrão.`
                : `${plural(test.data.matched.length, 'descrição casa', 'descrições casam')} com este padrão: ${test.data.matched.slice(0, 5).join(' · ')}${
                    test.data.matched.length > 5 ? ' …' : ''
                  }`}
            </Alert>
          )}
        </div>
      )}

      <LoadError queries={[rules]} what="as regras" className="mt-4" />

      {rules.data && rules.data.rules.length > 0 && (
        <ul className="mt-5 space-y-1 text-sm">
          {rules.data.rules.map((rule) => (
            <li
              key={rule.id}
              className="border-border flex items-center justify-between gap-3 border-t py-2 first:border-t-0"
            >
              <span className="min-w-0 truncate">
                <span className="font-medium">{rule.pattern}</span>
                <span className="text-muted-foreground mx-2">→</span>
                {rule.categoryName}
              </span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="text-muted-foreground text-xs">
                  {plural(rule.hits, 'sugestão', 'sugestões')}
                </span>
                {ws.canEdit && (
                  <button
                    type="button"
                    aria-label={`Apagar a regra ${rule.pattern}`}
                    onClick={() => remove.mutate(rule.id)}
                    className="text-muted-foreground hover:text-expense"
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
