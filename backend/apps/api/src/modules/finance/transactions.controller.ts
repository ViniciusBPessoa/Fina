/**
 * UC-046 a UC-055 e UC-058.
 *
 * Os `POST` de criação passam pelo `IdempotencyInterceptor` (§10.1): o front
 * manda `Idempotency-Key` e um retry de rede devolve a resposta original em vez
 * de criar um segundo lançamento (UC-059).
 */

import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  bulkTransactionSchema,
  createTransactionSchema,
  transactionFilterSchema,
  updateTransactionSchema,
  type AuditEntry,
  type BulkResult,
  type BulkTransactionInput,
  type CreateTransactionInput,
  type Transaction,
  type TransactionFilter,
  type UpdateTransactionInput,
} from '@fina/contracts';
import {
  bulkTransactions,
  createTransaction,
  deleteTransaction,
  duplicateTransaction,
  getTransaction,
  listTransactions,
  restoreTransaction,
  transactionHistory,
  updateTransaction,
  type Ctx,
  type TransactionList,
} from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('transactions')
@Controller('workspaces/:wsId/transactions')
export class TransactionsController {
  constructor(private readonly prisma: PrismaService) {}

  /** UC-055. Os filtros vêm da URL e voltam para ela na tela. */
  @Get()
  @ApiOperation({ summary: 'Lançamentos filtrados, com os totais do recorte' })
  async list(
    @Param('wsId') wsId: string,
    @Query(zodBody(transactionFilterSchema)) filter: TransactionFilter,
  ): Promise<TransactionList> {
    return listTransactions(this.prisma.client, wsId, filter);
  }

  /** UC-046, UC-047, UC-048. */
  @Post()
  @RequireRole('EDITOR')
  @HttpCode(201)
  async create(
    @Body(zodBody(createTransactionSchema)) body: CreateTransactionInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<Transaction> {
    return createTransaction({ ...ctx, prisma: this.prisma.client }, body);
  }

  /**
   * UC-054. Declarada antes das rotas com `:id` — sem isso, `/bulk` cairia em
   * `POST /:id/...` e o lote viraria uma requisição a um lançamento inexistente.
   */
  @Post('bulk')
  @RequireRole('EDITOR')
  @HttpCode(200)
  async bulk(
    @Body(zodBody(bulkTransactionSchema)) body: BulkTransactionInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<BulkResult> {
    return bulkTransactions({ ...ctx, prisma: this.prisma.client }, body);
  }

  @Get(':id')
  async one(@Param('wsId') wsId: string, @Param('id') id: string): Promise<Transaction> {
    return getTransaction(this.prisma.client, wsId, id);
  }

  /** UC-058. */
  @Get(':id/history')
  @ApiOperation({ summary: 'Quem mudou o quê neste lançamento' })
  async history(@Param('wsId') wsId: string, @Param('id') id: string): Promise<AuditEntry[]> {
    return transactionHistory(this.prisma.client, wsId, id);
  }

  /** UC-049 e UC-050. */
  @Patch(':id')
  @RequireRole('EDITOR')
  async update(
    @Param('id') id: string,
    @Body(zodBody(updateTransactionSchema)) body: UpdateTransactionInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<Transaction> {
    return updateTransaction({ ...ctx, prisma: this.prisma.client }, id, body);
  }

  /** UC-051. */
  @Delete(':id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async remove(@Param('id') id: string, @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>): Promise<void> {
    await deleteTransaction({ ...ctx, prisma: this.prisma.client }, id);
  }

  /** UC-052. */
  @Post(':id/restore')
  @RequireRole('EDITOR')
  @HttpCode(200)
  async restore(
    @Param('id') id: string,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<Transaction> {
    return restoreTransaction({ ...ctx, prisma: this.prisma.client }, id);
  }

  /** UC-053. */
  @Post(':id/duplicate')
  @RequireRole('EDITOR')
  @HttpCode(201)
  async duplicate(
    @Param('id') id: string,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<Transaction> {
    return duplicateTransaction({ ...ctx, prisma: this.prisma.client }, id);
  }
}
