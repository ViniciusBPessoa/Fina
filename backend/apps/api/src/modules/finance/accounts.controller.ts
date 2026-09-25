/**
 * UC-030 a UC-037.
 *
 * O controller é fino de propósito (§4.5): ele traduz HTTP para caso de uso e
 * nada mais. Nenhuma regra de saldo, de arquivamento ou de reconciliação mora
 * aqui — se morasse, o worker (que na etapa 4 vai criar lançamentos por cron)
 * teria que reimplementá-las.
 */

import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  archiveAccountSchema,
  balanceHistoryQuerySchema,
  createAccountSchema,
  listAccountsQuerySchema,
  reconcileAccountSchema,
  updateAccountSchema,
  type Account,
  type AccountsResponse,
  type BalanceHistory,
  type BalanceHistoryQuery,
  type CreateAccountInput,
  type ListAccountsQuery,
  type ReconcileAccountInput,
  type UpdateAccountInput,
} from '@fina/contracts';
import {
  accountBalanceHistory,
  archiveAccount,
  createAccount,
  deleteAccount,
  getAccount,
  listAccounts,
  reconcileAccount,
  updateAccount,
  type Ctx,
} from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('accounts')
@Controller('workspaces/:wsId/accounts')
export class AccountsController {
  constructor(private readonly prisma: PrismaService) {}

  /** UC-035. Saldo por conta e patrimônio consolidado. */
  @Get()
  @ApiOperation({ summary: 'Minhas contas, com saldo e patrimônio' })
  async list(
    @Param('wsId') wsId: string,
    @Query(zodBody(listAccountsQuerySchema)) query: ListAccountsQuery,
  ): Promise<AccountsResponse> {
    return listAccounts(this.prisma.client, wsId, { includeArchived: query.includeArchived });
  }

  /** UC-030 e UC-031. */
  @Post()
  @RequireRole('EDITOR')
  @HttpCode(201)
  async create(
    @Body(zodBody(createAccountSchema)) body: CreateAccountInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<{ id: string }> {
    return createAccount({ ...ctx, prisma: this.prisma.client }, body);
  }

  @Get(':id')
  async one(@Param('wsId') wsId: string, @Param('id') id: string): Promise<Account> {
    return getAccount(this.prisma.client, wsId, id);
  }

  /** UC-032. */
  @Patch(':id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async update(
    @Param('id') id: string,
    @Body(zodBody(updateAccountSchema)) body: UpdateAccountInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await updateAccount({ ...ctx, prisma: this.prisma.client }, id, body);
  }

  /** UC-034. Responde 409 com a sugestão de arquivar quando há lançamento. */
  @Delete(':id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async remove(@Param('id') id: string, @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>): Promise<void> {
    await deleteAccount({ ...ctx, prisma: this.prisma.client }, id);
  }

  /** UC-033. O mesmo endpoint arquiva e desarquiva. */
  @Post(':id/archive')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async archive(
    @Param('id') id: string,
    @Body(zodBody(archiveAccountSchema)) body: { archived: boolean },
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await archiveAccount({ ...ctx, prisma: this.prisma.client }, id, body.archived);
  }

  /** UC-037. */
  @Post(':id/reconcile')
  @RequireRole('EDITOR')
  @HttpCode(200)
  @ApiOperation({ summary: 'Acertar o saldo com o banco criando um ajuste' })
  async reconcile(
    @Param('id') id: string,
    @Body(zodBody(reconcileAccountSchema)) body: ReconcileAccountInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ) {
    return reconcileAccount({ ...ctx, prisma: this.prisma.client }, id, body);
  }

  /** UC-036. */
  @Get(':id/balance-history')
  async history(
    @Param('wsId') wsId: string,
    @Param('id') id: string,
    @Query(zodBody(balanceHistoryQuerySchema)) query: BalanceHistoryQuery,
    // A anotação explícita evita que o TypeScript tente nomear o tipo inferido
    // de @fina/domain, que aqui só existe como dependência indireta (§4.3).
  ): Promise<BalanceHistory> {
    return accountBalanceHistory(this.prisma.client, wsId, id, query);
  }
}
