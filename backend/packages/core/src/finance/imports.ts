/**
 * Importação de extrato (UC-106 a UC-116).
 *
 * A regra que atravessa o arquivo inteiro: **`ImportRow` não é lançamento.**
 * Enquanto o batch está em `REVIEW` nada existe no extrato, nada entra em
 * saldo, orçamento ou relatório. É essa separação que permite tratar duplicata
 * como AVISO (UC-110) — a linha vem desmarcada e a pessoa remarca, porque duas
 * compras iguais no mesmo dia acontecem e o banco mostra as duas.
 *
 * O commit é da API e não do worker (§9.5): é uma escrita que o usuário está
 * esperando, com o papel dele validado no request. E ela acontece em UMA
 * transação (UC-114) — cinquenta linhas ou nenhuma. Metade gravada seria pior
 * que nada: não haveria como saber quais faltaram.
 */

import type {
  CommitImportResult,
  CreateImportInput,
  ImportDetail,
  ImportFilter,
  ImportListResponse,
  UpdateImportRowsInput,
} from '@fina/contracts';
import {
  LAUNCHED_WINDOW_DAYS,
  MATCH_WINDOW_DAYS,
  importHash,
  matchLaunched,
  matchPlannedOccurrence,
  type MatchCandidate,
} from '@fina/domain';
import {
  ImportCommitted,
  ImportFailed,
  ImportProgress,
  ImportReadyForReview,
  ImportRequested,
} from '@fina/events';
import {
  ParseError,
  parseCsv,
  parseOfx,
  type CsvColumnMapping,
  type ParsedRow,
} from '@fina/parsers';
import type { Prisma, PrismaClient, PrismaTx } from '@fina/db';
import { addDays, uuidv7 } from '@fina/utils';
import { audit } from '../audit';
import { ConflictError, NotFoundError, requireWorkspace, type Ctx } from '../ctx';
import { outbox } from '../outbox';
import { isUniqueViolation, withTransaction } from '../transaction';
import { fromDbDate, toDbDate } from './db-dates';
import { confirmOccurrence, expand } from './planned-occurrences';
import { countRuleHits, ruleSpecs, suggestCategory } from './rules';
import { createTransaction } from './transactions';

/** De quantas em quantas linhas a barra anda (UC-108). */
const PROGRESS_EVERY = 25;

/** Teto de linhas por arquivo. Acima disso é migração, não importação. */
const MAX_ROWS = 5_000;

/** O commit de um lote grande não cabe nos 5 s padrão do Prisma. */
const COMMIT_TIMEOUT_MS = 120_000;

// ------------------------------------------------------------------ upload

/**
 * UC-106. A API grava o arquivo, cria o batch em `QUEUED` e publica.
 *
 * **Nada é parseado no request.** Um OFX de 4.000 linhas travaria o event loop
 * da API por segundos, e o usuário ficaria com o upload pendurado. O worker
 * faz isso, e a tela acompanha pela barra.
 */
export async function createImportBatch(
  ctx: Ctx,
  input: CreateImportInput & { fileName: string; storagePath: string },
): Promise<{ importId: string; status: 'QUEUED' }> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async (txCtx) => {
    const { tx } = txCtx;

    const account = await tx.account.findFirst({
      where: { id: input.accountId, workspaceId, deletedAt: null },
      select: { id: true, type: true, name: true, archivedAt: true },
    });
    if (!account) throw new NotFoundError('Conta');
    if (account.archivedAt) {
      throw new ConflictError(
        `"${account.name}" está arquivada e não recebe importação.`,
        'ACCOUNT_ARCHIVED',
      );
    }

    if (input.source === 'CSV' && !input.columnMapping) {
      throw new ConflictError(
        'CSV precisa do mapeamento de colunas. Escolha as colunas na tela antes de enviar.',
        'CSV_MAPPING_REQUIRED',
      );
    }

    const id = uuidv7();
    await tx.importBatch.create({
      data: {
        id,
        workspaceId,
        accountId: input.accountId,
        source: input.source,
        fileName: input.fileName,
        storagePath: input.storagePath,
        status: 'QUEUED',
        columnMapping: input.columnMapping
          ? (JSON.parse(input.columnMapping) as Prisma.InputJsonValue)
          : undefined,
        requestedById: ctx.actorId,
      },
    });

    await audit(tx, ctx, 'ImportBatch', id, 'CREATE', null, {
      fileName: input.fileName,
      source: input.source,
      accountId: input.accountId,
    });

    await outbox(
      tx,
      ImportRequested,
      {
        importId: id,
        accountId: input.accountId,
        source: input.source,
        fileName: input.fileName,
        requestedById: ctx.actorId,
      },
      txCtx,
    );

    return { importId: id, status: 'QUEUED' as const };
  });
}

// ----------------------------------------------------------------- parse

export interface ProcessResult {
  status: 'REVIEW' | 'FAILED';
  rowsTotal: number;
  rowsNew: number;
  rowsDuplicated: number;
  error?: string;
}

/**
 * O trabalho do worker: ler o arquivo e criar as `ImportRow`s.
 *
 * Recebe o CONTEÚDO, não o caminho: quem lê o disco é o worker, e passar o
 * texto mantém este caso de uso testável sem tocar em arquivo nenhum.
 *
 * Erro de parse leva o batch a `FAILED` com a mensagem e **nenhuma linha
 * criada** (UC-116) — a checagem do parse acontece antes de qualquer escrita.
 */
export async function processImportBatch(
  ctx: Ctx,
  importId: string,
  content: string,
  onProgress?: (processed: number, total: number) => Promise<void>,
): Promise<ProcessResult> {
  const batch = await ctx.prisma.importBatch.findUnique({
    where: { id: importId },
    select: {
      id: true,
      workspaceId: true,
      accountId: true,
      source: true,
      fileName: true,
      status: true,
      columnMapping: true,
      requestedById: true,
    },
  });
  if (!batch) throw new NotFoundError('Importação');

  // Já processado: o evento chegou de novo (at-least-once) e reprocessar
  // duplicaria as linhas da revisão.
  if (batch.status !== 'QUEUED' && batch.status !== 'PARSING') {
    return {
      status: batch.status === 'FAILED' ? 'FAILED' : 'REVIEW',
      rowsTotal: 0,
      rowsNew: 0,
      rowsDuplicated: 0,
    };
  }

  const scoped: Ctx = { ...ctx, workspaceId: batch.workspaceId };

  await ctx.prisma.importBatch.update({ where: { id: importId }, data: { status: 'PARSING' } });
  await publishProgress(scoped, importId, 'PARSING', 0, 0);

  let parsed: { rows: ParsedRow[]; warnings: string[] };
  try {
    parsed =
      batch.source === 'OFX'
        ? parseOfx(content)
        : parseCsv(content, (batch.columnMapping ?? {}) as unknown as CsvColumnMapping);

    if (parsed.rows.length > MAX_ROWS) {
      throw new ParseError(
        `O arquivo tem ${parsed.rows.length} lançamentos, acima do limite de ${MAX_ROWS}. Divida por período.`,
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Não foi possível ler o arquivo';
    await failBatch(scoped, batch, message);
    return { status: 'FAILED', rowsTotal: 0, rowsNew: 0, rowsDuplicated: 0, error: message };
  }

  const summary = await buildRows(scoped, batch, parsed, onProgress);

  await withTransaction(scoped, async (txCtx) => {
    await txCtx.tx.importBatch.update({
      where: { id: importId },
      data: {
        status: 'REVIEW',
        rowsTotal: summary.rowsTotal,
        rowsNew: summary.rowsNew,
        rowsDuplicated: summary.rowsDuplicated,
        error: parsed.warnings.length > 0 ? parsed.warnings.slice(0, 20).join('\n') : null,
      },
    });

    await outbox(
      txCtx.tx,
      ImportReadyForReview,
      {
        importId,
        fileName: batch.fileName,
        rowsTotal: summary.rowsTotal,
        rowsNew: summary.rowsNew,
        rowsDuplicated: summary.rowsDuplicated,
        requestedById: batch.requestedById,
      },
      txCtx,
    );
  });

  return { status: 'REVIEW', ...summary };
}

async function failBatch(
  ctx: Ctx,
  batch: { id: string; fileName: string; requestedById: string },
  message: string,
): Promise<void> {
  await withTransaction(ctx, async (txCtx) => {
    await txCtx.tx.importBatch.update({
      where: { id: batch.id },
      data: { status: 'FAILED', error: message, finishedAt: new Date() },
    });

    await outbox(
      txCtx.tx,
      ImportFailed,
      {
        importId: batch.id,
        fileName: batch.fileName,
        error: message,
        requestedById: batch.requestedById,
      },
      txCtx,
    );
  });
}

async function publishProgress(
  ctx: Ctx,
  importId: string,
  status: 'PARSING' | 'REVIEW',
  processed: number,
  total: number,
): Promise<void> {
  await withTransaction(ctx, async (txCtx) => {
    await outbox(txCtx.tx, ImportProgress, { importId, status, processed, total }, txCtx);
  });
}

/**
 * Cada linha do arquivo vira uma `ImportRow`, já com as três marcações que a
 * revisão precisa: categoria sugerida, possível duplicata e ocorrência
 * prevista compatível.
 */
async function buildRows(
  ctx: Ctx,
  batch: { id: string; workspaceId: string; accountId: string },
  parsed: { rows: ParsedRow[] },
  onProgress?: (processed: number, total: number) => Promise<void>,
): Promise<{ rowsTotal: number; rowsNew: number; rowsDuplicated: number }> {
  const { prisma } = ctx;
  const total = parsed.rows.length;

  const hashes = parsed.rows.map((row) =>
    importHash({
      accountId: batch.accountId,
      date: row.date,
      amountCents: row.amountCents,
      description: row.description,
      externalId: row.externalId,
    }),
  );

  // As consultas de contexto, feitas UMA vez para o arquivo inteiro —
  // não uma por linha. Um extrato de 400 linhas faria 1.200 idas ao banco.
  const [existing, recognized, rules, candidates] = await Promise.all([
    prisma.transaction.findMany({
      where: { workspaceId: batch.workspaceId, importHash: { in: hashes } },
      select: { id: true, importHash: true, deletedAt: true },
    }),
    recognizedRows(prisma, batch),
    ruleSpecs(prisma, batch.workspaceId),
    plannedCandidates(prisma, batch.workspaceId, parsed.rows),
  ]);

  /** Por hash: a transação viva, se houver; senão a apagada, se houver. */
  const byHash = new Map<string, { id: string; deleted: boolean }>();
  for (const row of existing) {
    if (!row.importHash) continue;
    const current = byHash.get(row.importHash);
    const deleted = row.deletedAt !== null;
    if (!current || (current.deleted && !deleted)) {
      byHash.set(row.importHash, { id: row.id, deleted });
    }
  }

  // A linha que uma importação anterior já reconheceu como lançada à mão. O
  // lançamento vivo com o hash, se houver, continua valendo primeiro.
  for (const row of recognized) {
    const current = byHash.get(row.importHash);
    if (!current || current.deleted) {
      byHash.set(row.importHash, { id: row.duplicateOf, deleted: false });
    }
  }

  // UC-110: o que sobrou sem par pode ter sido lançado de outro jeito.
  const unmatched = parsed.rows.flatMap((row, index) => {
    const match = byHash.get(hashes[index]!);
    return match && !match.deleted ? [] : [{ row, index }];
  });
  const launched = await launchedByHand(
    prisma,
    batch,
    unmatched.map(({ row }) => row),
    new Set(recognized.map((row) => row.duplicateOf)),
  );
  const byHand = new Map(
    [
      ...matchLaunched(
        unmatched.map(({ row }) => row),
        launched,
      ),
    ].map(([position, id]) => [unmatched[position]!.index, id]),
  );

  const hits = new Map<string, number>();
  let rowsNew = 0;
  let rowsDuplicated = 0;

  for (let index = 0; index < total; index += 1) {
    const row = parsed.rows[index]!;
    const hash = hashes[index]!;
    const match = byHash.get(hash);

    // UC-110 e UC-111: duplicata VIVA desmarca a linha; hash de transação
    // APAGADA só avisa, e a linha continua marcada — foi apagada de propósito
    // e reimportá-la é justamente o que a pessoa quer.
    const duplicate = match && !match.deleted ? match.id : (byHand.get(index) ?? null);
    const wasDeletedBefore = duplicate === null && (match?.deleted ?? false);

    const suggestion = suggestCategory(row.description, rules);
    if (suggestion) hits.set(suggestion.ruleId, (hits.get(suggestion.ruleId) ?? 0) + 1);

    const planned = matchPlannedOccurrence(
      {
        date: row.date,
        amountCents: row.amountCents,
        type: row.type,
        accountId: batch.accountId,
      },
      candidates,
    );

    await prisma.importRow.create({
      data: {
        id: uuidv7(),
        importBatchId: batch.id,
        date: toDbDate(row.date),
        amountCents: row.amountCents,
        type: row.type,
        description: row.description,
        externalId: row.externalId ?? null,
        importHash: hash,
        suggestedCategoryId: suggestion?.categoryId ?? null,
        suggestedPlannedItemId: planned?.plannedItemId ?? null,
        suggestedPlannedDate: planned ? toDbDate(planned.occurrenceDate) : null,
        duplicateOf: duplicate,
        wasDeletedBefore,
        selected: duplicate === null,
      },
    });

    if (duplicate) rowsDuplicated += 1;
    else rowsNew += 1;

    if ((index + 1) % PROGRESS_EVERY === 0 || index + 1 === total) {
      await onProgress?.(index + 1, total);
    }
  }

  if (hits.size > 0) {
    await withTransaction(ctx, async ({ tx }) => countRuleHits(tx, hits));
  }

  return { rowsTotal: total, rowsNew, rowsDuplicated };
}

/**
 * As linhas DESTA conta que uma importação confirmada reconheceu como um
 * lançamento que já existia.
 *
 * Servem para reimportar o mesmo arquivo, e também para uma transferência: ela é
 * um lançamento só e aparece no extrato das duas contas, então o `importHash`
 * dela guarda no máximo um dos lados.
 */
async function recognizedRows(
  prisma: PrismaClient,
  batch: { workspaceId: string; accountId: string },
): Promise<Array<{ importHash: string; duplicateOf: string }>> {
  const rows = await prisma.importRow.findMany({
    where: {
      selected: false,
      duplicateOf: { not: null },
      importBatch: {
        workspaceId: batch.workspaceId,
        accountId: batch.accountId,
        status: 'COMMITTED',
      },
    },
    select: { importHash: true, duplicateOf: true },
  });

  const alive = await prisma.transaction.findMany({
    where: { id: { in: rows.map((row) => row.duplicateOf!) }, deletedAt: null },
    select: { id: true },
  });
  const ids = new Set(alive.map((row) => row.id));
  return rows.flatMap(({ importHash, duplicateOf }) =>
    duplicateOf && ids.has(duplicateOf) ? [{ importHash, duplicateOf }] : [],
  );
}

/**
 * Os lançamentos do período que nenhum extrato desta conta explicou ainda: os
 * digitados, os colados de uma notificação e os confirmados de um previsto.
 *
 * Transferência entra pelos dois lados, com a direção vista desta conta: "guardei
 * 200" sai da corrente e entra na poupança, e o banco mostra cada ponta no seu
 * extrato. O que veio de uma importação desta conta fica de fora: ali uma linha
 * igual é outra compra.
 */
async function launchedByHand(
  prisma: PrismaClient,
  batch: { workspaceId: string; accountId: string },
  rows: readonly ParsedRow[],
  recognized: ReadonlySet<string>,
) {
  if (rows.length === 0) return [];
  const dates = rows.map((row) => row.date).sort();

  const transactions = await prisma.transaction.findMany({
    where: {
      workspaceId: batch.workspaceId,
      deletedAt: null,
      isAdjustment: false,
      date: {
        gte: toDbDate(addDays(dates[0]!, -LAUNCHED_WINDOW_DAYS)),
        lte: toDbDate(addDays(dates[dates.length - 1]!, LAUNCHED_WINDOW_DAYS)),
      },
      OR: [
        { accountId: batch.accountId, importHash: null },
        // Com hash, só a transferência reconhecida pelo extrato da OUTRA conta.
        {
          type: 'TRANSFER',
          importBatchId: null,
          OR: [{ accountId: batch.accountId }, { toAccountId: batch.accountId }],
        },
      ],
    },
    select: {
      id: true,
      date: true,
      amountCents: true,
      type: true,
      description: true,
      accountId: true,
    },
  });

  return transactions
    .filter((transaction) => !recognized.has(transaction.id))
    .map((transaction) => ({
      id: transaction.id,
      date: fromDbDate(transaction.date),
      amountCents: transaction.amountCents,
      description: transaction.description,
      type:
        transaction.type === 'TRANSFER'
          ? transaction.accountId === batch.accountId
            ? ('EXPENSE' as const)
            : ('INCOME' as const)
          : transaction.type,
    }));
}

/**
 * As ocorrências previstas que poderiam casar com alguma linha (UC-112).
 *
 * A janela é a do arquivo mais a tolerância de data, e não "os próximos 30
 * dias": um extrato de fevereiro importado em maio precisa casar com as
 * ocorrências de fevereiro.
 */
async function plannedCandidates(
  prisma: PrismaClient,
  workspaceId: string,
  rows: readonly ParsedRow[],
): Promise<MatchCandidate[]> {
  if (rows.length === 0) return [];

  const dates = rows.map((r) => r.date).sort();
  const from = addDays(dates[0]!, -MATCH_WINDOW_DAYS);
  const to = addDays(dates[dates.length - 1]!, MATCH_WINDOW_DAYS);

  const expansion = await expand(prisma, workspaceId, from, to);
  const byItem = new Map(expansion.items.map((i) => [i.id, i]));

  const candidates: MatchCandidate[] = [];
  for (const [itemId, occurrences] of expansion.byItem) {
    const item = byItem.get(itemId);
    if (!item) continue;

    for (const occurrence of occurrences) {
      // Só `PENDING`: a já realizada virou transação e a `SKIPPED` não vai
      // acontecer. Sugerir qualquer uma das duas criaria uma confirmação
      // duplicada ou ressuscitaria algo que a pessoa descartou.
      if (occurrence.status !== 'PENDING') continue;

      candidates.push({
        plannedItemId: itemId,
        occurrenceDate: occurrence.occurrenceDate,
        date: occurrence.date,
        amountCents: occurrence.amountCents,
        type: item.type,
        accountId: item.accountId,
      });
    }
  }

  return candidates;
}

// ---------------------------------------------------------------- leitura

const batchSelect = {
  id: true,
  accountId: true,
  source: true,
  fileName: true,
  status: true,
  rowsTotal: true,
  rowsNew: true,
  rowsDuplicated: true,
  error: true,
  requestedById: true,
  createdAt: true,
  finishedAt: true,
  account: { select: { name: true } },
} as const;

export async function listImports(
  prisma: PrismaClient,
  workspaceId: string,
  filter: ImportFilter,
): Promise<ImportListResponse> {
  const rows = await prisma.importBatch.findMany({
    where: { workspaceId, ...(filter.status ? { status: filter.status } : {}) },
    orderBy: { createdAt: 'desc' },
    take: filter.limit,
    select: batchSelect,
  });

  return {
    imports: rows.map((row) => ({
      id: row.id,
      accountId: row.accountId,
      accountName: row.account.name,
      source: row.source,
      fileName: row.fileName,
      status: row.status,
      rowsTotal: row.rowsTotal,
      rowsNew: row.rowsNew,
      rowsDuplicated: row.rowsDuplicated,
      error: row.error,
      requestedById: row.requestedById,
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
    })),
  };
}

export async function getImport(
  prisma: PrismaClient,
  workspaceId: string,
  importId: string,
): Promise<ImportDetail> {
  const batch = await prisma.importBatch.findFirst({
    where: { id: importId, workspaceId },
    select: batchSelect,
  });
  if (!batch) throw new NotFoundError('Importação');

  const rows = await prisma.importRow.findMany({
    where: { importBatchId: importId },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      date: true,
      amountCents: true,
      type: true,
      description: true,
      externalId: true,
      suggestedCategoryId: true,
      suggestedPlannedItemId: true,
      suggestedPlannedDate: true,
      duplicateOf: true,
      wasDeletedBefore: true,
      selected: true,
      transactionId: true,
      suggestedCategory: { select: { name: true } },
      suggestedPlannedItem: { select: { name: true } },
    },
  });

  const duplicates = await prisma.transaction.findMany({
    where: { workspaceId, id: { in: rows.flatMap((row) => row.duplicateOf ?? []) } },
    select: { id: true, description: true, date: true },
  });
  const duplicateById = new Map(
    duplicates.map(({ id, description, date }) => [id, { description, date: fromDbDate(date) }]),
  );

  return {
    id: batch.id,
    accountId: batch.accountId,
    accountName: batch.account.name,
    source: batch.source,
    fileName: batch.fileName,
    status: batch.status,
    rowsTotal: batch.rowsTotal,
    rowsNew: batch.rowsNew,
    rowsDuplicated: batch.rowsDuplicated,
    // Em `FAILED` o campo carrega o erro; em `REVIEW`, os avisos do parser.
    // São coisas diferentes e por isso saem em campos diferentes no DTO.
    error: batch.status === 'FAILED' ? batch.error : null,
    warnings: batch.status === 'FAILED' ? [] : (batch.error?.split('\n').filter(Boolean) ?? []),
    requestedById: batch.requestedById,
    createdAt: batch.createdAt.toISOString(),
    finishedAt: batch.finishedAt?.toISOString() ?? null,
    rows: rows.map((row) => ({
      id: row.id,
      date: fromDbDate(row.date),
      amountCents: row.amountCents,
      type: row.type,
      description: row.description,
      externalId: row.externalId,
      suggestedCategoryId: row.suggestedCategoryId,
      suggestedCategoryName: row.suggestedCategory?.name ?? null,
      suggestedPlannedItemId: row.suggestedPlannedItemId,
      suggestedPlannedItemName: row.suggestedPlannedItem?.name ?? null,
      suggestedPlannedDate: row.suggestedPlannedDate ? fromDbDate(row.suggestedPlannedDate) : null,
      duplicateOf: row.duplicateOf,
      duplicate: (row.duplicateOf && duplicateById.get(row.duplicateOf)) || null,
      wasDeletedBefore: row.wasDeletedBefore,
      selected: row.selected,
      transactionId: row.transactionId,
    })),
  };
}

// ---------------------------------------------------------------- revisão

/** UC-113. */
export async function updateImportRows(
  ctx: Ctx,
  importId: string,
  input: UpdateImportRowsInput,
): Promise<{ affected: number }> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async ({ tx }) => {
    const batch = await tx.importBatch.findFirst({
      where: { id: importId, workspaceId },
      select: { status: true },
    });
    if (!batch) throw new NotFoundError('Importação');
    if (batch.status !== 'REVIEW') {
      throw new ConflictError(
        'Esta importação não está em revisão. Só é possível ajustar antes de confirmar.',
        'IMPORT_NOT_IN_REVIEW',
      );
    }

    let affected = 0;
    for (const change of input.rows) {
      const updated = await tx.importRow.updateMany({
        where: { id: change.id, importBatchId: importId },
        data: {
          ...(change.selected !== undefined ? { selected: change.selected } : {}),
          ...(change.categoryId !== undefined
            ? { suggestedCategoryId: change.categoryId ?? null }
            : {}),
          ...(change.description !== undefined ? { description: change.description } : {}),
          // `null` explícito recusa a sugestão de casar com o previsto; a
          // linha vira uma transação comum no commit (UC-112).
          ...(change.plannedItemId !== undefined
            ? {
                suggestedPlannedItemId: change.plannedItemId ?? null,
                ...(change.plannedItemId === null ? { suggestedPlannedDate: null } : {}),
              }
            : {}),
        },
      });
      affected += updated.count;
    }

    return { affected };
  });
}

/**
 * UC-114. As linhas selecionadas viram transações, numa transação só.
 *
 * Cada linha passa pelo caminho padrão de escrita — `createTransaction` ou
 * `confirmOccurrence` —, com auditoria e outbox. Um `createMany` seria mais
 * rápido e pularia a resolução de fatura de cartão, a validação de conta e o
 * evento; o extrato importado ficaria com regras diferentes do digitado.
 */
export async function commitImport(ctx: Ctx, importId: string): Promise<CommitImportResult> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(
    ctx,
    async (txCtx) => {
      const { tx } = txCtx;

      const batch = await tx.importBatch.findFirst({
        where: { id: importId, workspaceId },
        select: { id: true, accountId: true, status: true, fileName: true },
      });
      if (!batch) throw new NotFoundError('Importação');
      if (batch.status !== 'REVIEW') {
        throw new ConflictError(
          batch.status === 'COMMITTED'
            ? 'Esta importação já foi confirmada.'
            : 'Esta importação não está pronta para ser confirmada.',
          'IMPORT_NOT_IN_REVIEW',
        );
      }

      const rows = await tx.importRow.findMany({
        where: { importBatchId: importId, selected: true, transactionId: null },
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
      });

      let created = 0;
      let skipped = 0;
      let confirmedOccurrences = 0;

      for (const [index, row] of rows.entries()) {
        const date = fromDbDate(row.date);

        // SAVEPOINT por linha, e não é um detalhe de desempenho: no Postgres,
        // UM erro dentro da transação aborta a transação INTEIRA, e todo
        // comando seguinte falha com `25P02` ("current transaction is
        // aborted"). Sem o savepoint, o `catch` do unique de `externalId`
        // logo abaixo seria inútil — ele engoliria o erro e a próxima linha
        // estouraria de qualquer jeito, com uma mensagem que não tem nada a
        // ver com a causa.
        //
        // Com ele, a linha recusada volta sozinha e o lote segue. O "tudo ou
        // nada" do UC-114 continua valendo para o que FALHA de verdade: só a
        // duplicata conhecida é revertida individualmente.
        const savepoint = `import_row_${index}`;
        await tx.$executeRawUnsafe(`SAVEPOINT ${savepoint}`);

        try {
          if (row.suggestedPlannedItemId && row.suggestedPlannedDate) {
            // UC-112: a linha realiza uma ocorrência prevista. Vai por
            // `confirmOccurrence` e não por uma transação solta — é o que
            // preenche `plannedDate` e faz a ocorrência sair da previsão.
            const transaction = await confirmOccurrence(txCtx, {
              plannedItemId: row.suggestedPlannedItemId,
              date: fromDbDate(row.suggestedPlannedDate),
              amountCents: row.amountCents,
              paidDate: date,
              accountId: batch.accountId,
            });

            await tx.importRow.update({
              where: { id: row.id },
              data: { transactionId: transaction.id },
            });
            await tx.transaction.update({
              where: { id: transaction.id },
              data: {
                importBatchId: importId,
                importHash: row.importHash,
                externalId: row.externalId,
              },
            });

            await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepoint}`);
            confirmedOccurrences += 1;
            created += 1;
            continue;
          }

          const transaction = await createTransaction(txCtx, {
            type: row.type === 'TRANSFER' ? 'EXPENSE' : row.type,
            status: 'CLEARED',
            date,
            amountCents: row.amountCents,
            description: row.description,
            notes: null,
            accountId: batch.accountId,
            toAccountId: null,
            categoryId: row.suggestedCategoryId,
            tagIds: [],
          });

          await tx.transaction.update({
            where: { id: transaction.id },
            data: {
              importBatchId: importId,
              importHash: row.importHash,
              externalId: row.externalId,
            },
          });
          await tx.importRow.update({
            where: { id: row.id },
            data: { transactionId: transaction.id },
          });

          await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepoint}`);
          created += 1;
        } catch (error) {
          // O unique parcial de `externalId` é a unicidade FORTE (§8.4): a
          // mesma linha do mesmo banco não entra duas vezes, e isso não é
          // motivo para derrubar o lote inteiro.
          if (isUniqueViolation(error)) {
            await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${savepoint}`);
            skipped += 1;
            continue;
          }
          throw error;
        }
      }

      await stampRecognized(tx, importId);

      await tx.importBatch.update({
        where: { id: importId },
        data: { status: 'COMMITTED', finishedAt: new Date() },
      });

      await audit(tx, ctx, 'ImportBatch', importId, 'BULK', null, {
        created,
        skipped,
        confirmedOccurrences,
      });

      await outbox(tx, ImportCommitted, { importId, created, skipped }, txCtx);

      return { created, skipped, confirmedOccurrences };
    },
    { timeout: COMMIT_TIMEOUT_MS },
  );
}

/**
 * O lançamento feito à mão que ficou desmarcado na revisão passa a ter o hash da
 * linha dele. A próxima importação o reconhece pelo caminho de sempre, mesmo que a
 * data ou a descrição mudem depois.
 *
 * Só o hash. `importBatchId` continua vazio, porque o lançamento não nasceu desta
 * importação.
 */
async function stampRecognized(tx: PrismaTx, importId: string): Promise<void> {
  const rows = await tx.importRow.findMany({
    where: { importBatchId: importId, selected: false, duplicateOf: { not: null } },
    select: { importHash: true, duplicateOf: true },
  });
  for (const row of rows) {
    await tx.transaction.updateMany({
      where: { id: row.duplicateOf!, importHash: null, deletedAt: null },
      data: { importHash: row.importHash },
    });
  }
}

/** UC-115. O arquivo em disco é removido depois, pelo cron de limpeza. */
export async function discardImport(ctx: Ctx, importId: string): Promise<void> {
  const workspaceId = requireWorkspace(ctx);

  await withTransaction(ctx, async ({ tx }) => {
    const batch = await tx.importBatch.findFirst({
      where: { id: importId, workspaceId },
      select: { id: true, status: true, fileName: true },
    });
    if (!batch) throw new NotFoundError('Importação');
    if (batch.status === 'COMMITTED') {
      throw new ConflictError(
        'Esta importação já virou lançamentos. Apague os lançamentos, se for o caso.',
        'IMPORT_ALREADY_COMMITTED',
      );
    }

    // As linhas caem com o batch por `onDelete: Cascade`.
    await tx.importBatch.delete({ where: { id: importId } });
    await audit(tx, ctx, 'ImportBatch', importId, 'DELETE', batch, null);
  });
}

/**
 * UC-136. Os arquivos de importação que passaram da janela de retenção.
 *
 * Devolve os caminhos para quem chama apagar do disco, e SÓ DEPOIS limpa o
 * `storagePath` do registro. Na ordem inversa, uma falha no meio deixaria o
 * banco dizendo que não há arquivo enquanto o arquivo continua ocupando disco
 * — e ninguém mais teria como achá-lo.
 *
 * O `ImportBatch` permanece: ele é o histórico de que a importação aconteceu,
 * e os lançamentos criados apontam para ele. Só o arquivo bruto sai.
 */
export async function expireImportFiles(
  prisma: PrismaClient,
  olderThanDays = 30,
): Promise<Array<{ id: string; storagePath: string }>> {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);

  return prisma.importBatch.findMany({
    where: { createdAt: { lt: cutoff }, storagePath: { not: '' } },
    select: { id: true, storagePath: true },
  });
}

/** Marca como sem arquivo, depois que ele saiu do disco. */
export async function forgetImportFiles(
  prisma: PrismaClient,
  ids: readonly string[],
): Promise<number> {
  if (ids.length === 0) return 0;
  const { count } = await prisma.importBatch.updateMany({
    where: { id: { in: [...ids] } },
    data: { storagePath: '' },
  });
  return count;
}

/** O caminho do arquivo no disco, para o worker ler e o cron apagar. */
export async function importStoragePath(
  db: PrismaClient | PrismaTx,
  importId: string,
): Promise<{ storagePath: string; workspaceId: string } | null> {
  return db.importBatch.findUnique({
    where: { id: importId },
    select: { storagePath: true, workspaceId: true },
  });
}
