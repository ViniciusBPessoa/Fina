'use client';

/**
 * UC-106, UC-044 e UC-045 — enviar extrato e manter as regras.
 *
 * As duas coisas na mesma tela porque é o mesmo momento: quem acaba de revisar
 * uma importação e corrigiu dez categorias na mão é exatamente quem quer criar
 * a regra para não repetir isso no mês que vem.
 */

import { useState } from 'react';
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
import { Card, CardDescription } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Input } from '@/components/ui/input';
import { LoadError } from '@/components/ui/load-error';
import { Select } from '@/components/ui/select';
import { IMPORT_STATUS_LABEL, IMPORT_STATUS_TONE } from '@/features/imports/labels';
import { formatDateTime, plural } from '@/lib/format';
import { TextAction } from '@/components/ui/text-action';
import { SectionTitle } from '@/components/ui/section-title';
import { Page } from '@/components/ui/page';

export default function ImportPage() {
  const ws = useWorkspace();
  const accounts = useAccounts(ws.workspaceId);
  const imports = useImports(ws.workspaceId);
  const discard = useDiscardImport(ws.workspaceId);

  return (
    <Page className="space-y-12">
      <PageHeader
        title="Importar extrato"
        description="Envie o arquivo do banco, confira o que ele trouxe e confirme."
      />

      <LoadError queries={[accounts, imports]} what="as importações" />

      {ws.canEdit && accounts.data && (
        <UploadForm wsId={ws.workspaceId} accounts={accounts.data.accounts} />
      )}

      <Card>
        <SectionTitle>Importações recentes</SectionTitle>
        <CardDescription className="mt-1 mb-3">
          Enquanto estiver em revisão, nada foi gravado no extrato.
        </CardDescription>

        {imports.data?.imports.length === 0 && (
          <p className="text-muted-foreground">
            Nenhuma ainda. Exporte o extrato do seu banco em OFX ou CSV e envie aqui.
          </p>
        )}
        <ul>
          {imports.data?.imports.map((batch) => (
            <li key={batch.id} className="flex items-baseline justify-between gap-x-6 py-1.5">
              <div className="min-w-0">
                <TextAction
                  href={`/w/${ws.workspaceId}/importar/${batch.id}`}
                  className="max-w-full break-all"
                >
                  {batch.fileName}
                </TextAction>
                <p className="text-muted-foreground text-sm">
                  {batch.accountName}, {formatDateTime(batch.createdAt)}
                  {batch.rowsTotal > 0 &&
                    `, ${plural(batch.rowsTotal, 'lançamento', 'lançamentos')}`}
                </p>
              </div>

              <div className="flex shrink-0 flex-col items-end">
                <Badge tone={IMPORT_STATUS_TONE[batch.status]} className="text-sm">
                  {IMPORT_STATUS_LABEL[batch.status]}
                </Badge>
                {ws.canEdit && batch.status !== 'COMMITTED' && (
                  <TextAction
                    aria-label={`Descartar a importação de ${batch.fileName}`}
                    onClick={() => discard.mutate(batch.id)}
                    tone="danger"
                    size="sm"
                  >
                    Descartar
                  </TextAction>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <RulesCard />
    </Page>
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
      <SectionTitle>Regras de categoria</SectionTitle>
      <CardDescription className="mt-1">
        A regra <strong>sugere</strong> a categoria na revisão. Ela nunca grava sozinha.
      </CardDescription>

      {ws.canEdit && (
        <div className="mt-4 space-y-3">
          <div className="grid gap-x-7 gap-y-5 sm:grid-cols-[1fr_1fr_auto]">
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
            <div className="flex items-end gap-4">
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
                : `${plural(test.data.matched.length, 'descrição casa', 'descrições casam')} com este padrão: ${test.data.matched.slice(0, 5).join('; ')}${
                    test.data.matched.length > 5 ? ' …' : ''
                  }`}
            </Alert>
          )}
        </div>
      )}

      <LoadError queries={[rules]} what="as regras" className="mt-4" />

      {rules.data && rules.data.rules.length > 0 && (
        <ul className="mt-6">
          {rules.data.rules.map((rule) => (
            <li key={rule.id} className="flex items-baseline justify-between gap-x-6">
              <span className="min-w-0 break-words">
                “{rule.pattern}” é {rule.categoryName}{' '}
                <span className="text-muted-foreground text-sm">
                  {plural(rule.hits, 'sugestão', 'sugestões')}
                </span>
              </span>
              {ws.canEdit && (
                <TextAction
                  aria-label={`Apagar a regra ${rule.pattern}`}
                  onClick={() => remove.mutate(rule.id)}
                  tone="danger"
                  size="sm"
                  className="shrink-0"
                >
                  Apagar
                </TextAction>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
