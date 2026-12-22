'use client';

/**
 * UC-038 a UC-043 — a classificação do espaço.
 *
 * Categorias e etiquetas na mesma tela porque respondem à mesma pergunta por
 * ângulos diferentes: a categoria é a prateleira onde o gasto mora (uma só), a
 * etiqueta é o marcador que atravessa prateleiras ("viagem Bahia").
 *
 * Apagar categoria em uso não tem botão de "confirmar e perder": a API recusa
 * e a tela pergunta para onde vão os registros (UC-042).
 */

import { useState } from 'react';
import { Pencil, Plus, Tag as TagIcon, Trash2 } from 'lucide-react';
import type { Category, CategoryNature, CategoryType, Tag } from '@fina/contracts';
import { useWorkspace } from '@/providers/workspace-provider';
import { ApiError } from '@/lib/api-client';
import { NATURE_LABEL } from '@/lib/format';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { LoadError } from '@/components/ui/load-error';
import { PageHeader } from '@/components/ui/page-header';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Sheet } from '@/components/ui/sheet';
import {
  useCategories,
  useCategoryTree,
  useCreateCategory,
  useCreateTag,
  useDeleteCategory,
  useDeleteTag,
  useTags,
  useUpdateCategory,
  useUpdateTag,
} from '@/features/categories/api';

export default function CategoriesPage() {
  const ws = useWorkspace();
  const tree = useCategoryTree(ws.workspaceId);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState<{ category: Category | null; type: CategoryType } | null>(
    null,
  );
  const [deleting, setDeleting] = useState<Category | null>(null);

  const report = (err: unknown) =>
    setError(err instanceof ApiError ? err.message : 'Algo deu errado.');

  return (
    <div className="space-y-6">
      <PageHeader title="Categorias" description="Como os seus lançamentos são classificados." />

      {error && <Alert tone="error">{error}</Alert>}
      <LoadError queries={[tree]} what="as categorias" />

      <div className="grid gap-4 lg:grid-cols-2">
        {(['EXPENSE', 'INCOME'] as const).map((type) => (
          <Card key={type} className="min-w-0 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <CardTitle>{type === 'EXPENSE' ? 'Despesas' : 'Receitas'}</CardTitle>
                <CardDescription className="mt-0.5 text-xs">
                  {type === 'EXPENSE'
                    ? 'A natureza e a essencialidade alimentam o relatório de gastos fixos e supérfluos.'
                    : 'De onde o dinheiro vem.'}
                </CardDescription>
              </div>
              {ws.canEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditing({ category: null, type })}
                >
                  <Plus className="size-4" />
                  Nova
                </Button>
              )}
            </div>

            {tree.isPending && <p className="text-muted-foreground text-sm">Carregando…</p>}

            <ul className="divide-border divide-y">
              {(type === 'EXPENSE' ? tree.data?.expense : tree.data?.income)?.map((parent) => (
                <li key={parent.id} className="py-2">
                  <CategoryRow
                    category={parent}
                    canEdit={ws.canEdit}
                    onEdit={() => setEditing({ category: parent, type })}
                    onDelete={() => setDeleting(parent)}
                  />

                  {parent.children.length > 0 && (
                    <ul className="border-border mt-1 ml-4 border-l pl-3">
                      {parent.children.map((child) => (
                        <li key={child.id} className="py-1">
                          <CategoryRow
                            category={child}
                            canEdit={ws.canEdit}
                            onEdit={() => setEditing({ category: child, type })}
                            onDelete={() => setDeleting(child)}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>

      <TagsCard onError={report} />

      {editing && (
        <CategorySheet
          key={editing.category?.id ?? `nova-${editing.type}`}
          wsId={ws.workspaceId}
          type={editing.type}
          category={editing.category}
          onClose={() => setEditing(null)}
        />
      )}

      {deleting && (
        <DeleteCategoryDialog
          wsId={ws.workspaceId}
          category={deleting}
          onClose={() => setDeleting(null)}
          onError={report}
        />
      )}
    </div>
  );
}

function CategoryRow({
  category,
  canEdit,
  onEdit,
  onDelete,
}: {
  category: Category;
  canEdit: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="group flex items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="flex min-w-0 items-center gap-2">
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ background: category.color ?? 'var(--color-muted-foreground)' }}
          />
          <span className="min-w-0 text-sm break-words">{category.name}</span>
        </span>

        {category.nature && <Badge tone="muted">{NATURE_LABEL[category.nature]}</Badge>}
        {category.essential && <Badge tone="muted">essencial</Badge>}
        {category.isSystem && <Badge tone="muted">sistema</Badge>}
      </div>

      {canEdit && !category.isSystem && (
        // Só some onde existe ponteiro para trazer de volta. No toque não há
        // hover: os botões ficavam invisíveis para sempre.
        <div className="pointer-fine:opacity-0 flex shrink-0 gap-1 transition group-hover:opacity-100 focus-within:opacity-100">
          <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Editar ${category.name}`}>
            <Pencil className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={onDelete}
            aria-label={`Apagar ${category.name}`}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}

function CategorySheet({
  wsId,
  type,
  category,
  onClose,
}: {
  wsId: string;
  type: CategoryType;
  category: Category | null;
  onClose: () => void;
}) {
  const create = useCreateCategory(wsId);
  const update = useUpdateCategory(wsId);
  const tree = useCategoryTree(wsId);

  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(category?.name ?? '');
  const [parentId, setParentId] = useState(category?.parentId ?? '');
  const [nature, setNature] = useState<CategoryNature>(category?.nature ?? 'VARIABLE');
  const [essential, setEssential] = useState(category?.essential ?? false);
  const [color, setColor] = useState(category?.color ?? '#7c8aa5');

  const roots = (type === 'EXPENSE' ? tree.data?.expense : tree.data?.income) ?? [];
  // A árvore tem dois níveis: uma categoria com filhas não pode virar filha
  const canHaveParent = !roots.find((r) => r.id === category?.id)?.children.length;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const payload = {
      name,
      parentId: parentId || null,
      nature: type === 'EXPENSE' ? nature : null,
      essential: type === 'EXPENSE' ? essential : false,
      color,
    };

    try {
      if (category) {
        await update.mutateAsync({ id: category.id, input: payload });
      } else {
        await create.mutateAsync({ ...payload, type, sortOrder: 0 });
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar.');
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={category ? 'Editar categoria' : 'Nova categoria'}
      description={type === 'EXPENSE' ? 'Despesa' : 'Receita'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="category-form" disabled={!name}>
            Salvar
          </Button>
        </div>
      }
    >
      <form id="category-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}

        <Input label="Nome" value={name} onChange={(e) => setName(e.target.value)} />

        {canHaveParent && (
          <Select
            label="Dentro de"
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            hint="A árvore tem dois níveis: mãe e filha."
          >
            <option value="">Nenhuma (categoria principal)</option>
            {roots
              .filter((r) => r.id !== category?.id)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
          </Select>
        )}

        {type === 'EXPENSE' && (
          <>
            <Select
              label="Natureza"
              value={nature}
              onChange={(e) => setNature(e.target.value as CategoryNature)}
            >
              <option value="FIXED">Fixa — mesmo valor todo mês</option>
              <option value="VARIABLE">Variável — muda de mês para mês</option>
              <option value="OCCASIONAL">Eventual — não acontece todo mês</option>
            </Select>

            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={essential}
                onChange={(e) => setEssential(e.target.checked)}
              />
              <span>
                É um gasto essencial
                <span className="text-muted-foreground block text-xs">
                  O que você não conseguiria cortar em um mês apertado.
                </span>
              </span>
            </label>

            <Alert tone="info">
              Mudar natureza ou essencialidade vale para trás: os relatórios usam a classificação
              atual, inclusive nos meses já fechados.
            </Alert>
          </>
        )}

        <div className="space-y-1.5">
          <label htmlFor="category-color" className="text-sm font-medium">
            Cor
          </label>
          <input
            id="category-color"
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="border-input bg-card h-10 w-20 cursor-pointer rounded-md border"
          />
        </div>
      </form>
    </Sheet>
  );
}

/** UC-042. O 409 da API vira a pergunta "para onde vão esses registros?". */
function DeleteCategoryDialog({
  wsId,
  category,
  onClose,
  onError,
}: {
  wsId: string;
  category: Category;
  onClose: () => void;
  onError: (err: unknown) => void;
}) {
  const remove = useDeleteCategory(wsId);
  const all = useCategories(wsId);

  const [inUse, setInUse] = useState<string | null>(null);
  const [moveTo, setMoveTo] = useState('');

  const options = (all.data ?? []).filter(
    (c) => c.type === category.type && c.id !== category.id && !c.parentId,
  );

  async function attempt(target?: string) {
    try {
      await remove.mutateAsync({ id: category.id, moveTo: target });
      onClose();
    } catch (err) {
      // 409 com contagem: a categoria está em uso e precisa de destino
      if (err instanceof ApiError && err.status === 409 && err.body.error === 'CATEGORY_IN_USE') {
        setInUse(err.message);
        return;
      }
      onError(err);
      onClose();
    }
  }

  if (inUse) {
    return (
      <Dialog
        open
        onClose={onClose}
        title="Para onde vão esses registros?"
        footer={
          <>
            <Button variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button disabled={!moveTo || remove.isPending} onClick={() => void attempt(moveTo)}>
              Mover e apagar
            </Button>
          </>
        }
      >
        <p className="text-muted-foreground">{inUse}</p>
        <Select label="Mover para" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
          <option value="">Escolha uma categoria</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Dialog>
    );
  }

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      title="Apagar categoria"
      message={
        <p>
          Apagar <strong>{category.name}</strong>? Se houver lançamentos usando ela, você vai
          escolher para onde eles vão.
        </p>
      }
      confirmLabel="Apagar"
      pending={remove.isPending}
      onConfirm={() => void attempt()}
    />
  );
}

/** UC-043. */
function TagsCard({ onError }: { onError: (err: unknown) => void }) {
  const ws = useWorkspace();
  const tags = useTags(ws.workspaceId);
  const create = useCreateTag(ws.workspaceId);
  const update = useUpdateTag(ws.workspaceId);
  const remove = useDeleteTag(ws.workspaceId);

  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Tag | null>(null);
  const [deleting, setDeleting] = useState<Tag | null>(null);

  return (
    <Card className="space-y-4">
      <div>
        <CardTitle>Etiquetas</CardTitle>
        <CardDescription className="mt-0.5 text-xs">
          Para cortes que não cabem na categoria: uma viagem, uma reforma, um projeto.
        </CardDescription>
      </div>

      {ws.canEdit && (
        <form
          className="flex gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!name.trim()) return;
            try {
              await create.mutateAsync({ name });
              setName('');
            } catch (err) {
              onError(err);
            }
          }}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="viagem Bahia"
            className="max-w-xs"
            aria-label="Nome da etiqueta"
          />
          <Button type="submit" variant="outline" disabled={!name.trim() || create.isPending}>
            <Plus className="size-4" />
            Criar
          </Button>
        </form>
      )}

      <LoadError queries={[tags]} what="as etiquetas" />

      {tags.data?.length === 0 && (
        <p className="text-muted-foreground text-sm">Nenhuma etiqueta ainda.</p>
      )}

      <ul className="flex flex-wrap gap-2">
        {tags.data?.map((tag) => (
          <li key={tag.id}>
            <Badge className="gap-2">
              <TagIcon className="size-3" />
              {tag.name}
              <span className="text-muted-foreground">{tag.usageCount}</span>
              {ws.canEdit && (
                <>
                  <button
                    type="button"
                    className="hover:text-foreground text-muted-foreground"
                    onClick={() => setEditing(tag)}
                    aria-label={`Renomear ${tag.name}`}
                  >
                    <Pencil className="size-3" />
                  </button>
                  <button
                    type="button"
                    className="hover:text-expense text-muted-foreground"
                    onClick={() => setDeleting(tag)}
                    aria-label={`Apagar ${tag.name}`}
                  >
                    <Trash2 className="size-3" />
                  </button>
                </>
              )}
            </Badge>
          </li>
        ))}
      </ul>

      {editing && (
        <RenameTagDialog
          tag={editing}
          onClose={() => setEditing(null)}
          onSave={async (novo) => {
            try {
              await update.mutateAsync({ id: editing.id, input: { name: novo } });
              setEditing(null);
            } catch (err) {
              onError(err);
            }
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Apagar etiqueta"
        message={
          <p>
            A etiqueta <strong>{deleting?.name}</strong> sai dos {deleting?.usageCount ?? 0}{' '}
            lançamentos que a usam. Os lançamentos continuam onde estão.
          </p>
        }
        confirmLabel="Apagar"
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove.mutateAsync(deleting.id);
          } catch (err) {
            onError(err);
          }
          setDeleting(null);
        }}
      />
    </Card>
  );
}

function RenameTagDialog({
  tag,
  onClose,
  onSave,
}: {
  tag: Tag;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(tag.name);

  return (
    <Dialog
      open
      onClose={onClose}
      title="Renomear etiqueta"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={!name.trim()} onClick={() => onSave(name)}>
            Salvar
          </Button>
        </>
      }
    >
      <Input label="Nome" value={name} onChange={(e) => setName(e.target.value)} />
    </Dialog>
  );
}
