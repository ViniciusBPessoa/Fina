/**
 * UC-096 a UC-098 (§10): orçamentos.
 *
 * `PUT` em lote e não `POST` por linha: a tela é uma grade, e quem ajusta
 * cinco categorias salva uma vez. Cinco requisições dariam cinco transações e
 * cinco chances de metade gravar.
 */

import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  budgetsQuerySchema,
  copyBudgetsSchema,
  upsertBudgetsSchema,
  type BudgetsQuery,
  type BudgetsResponse,
  type CopyBudgetsInput,
  type CopyBudgetsResult,
  type UpsertBudgetsInput,
} from '@fina/contracts';
import { copyBudgets, listBudgets, upsertBudgets, type Ctx } from '@fina/core';
import type { RequestUser } from '../../common/auth.guard';
import { RequireRole } from '../../common/auth.guard';
import { CurrentUser, UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('budgets')
@Controller('workspaces/:wsId/budgets')
export class BudgetsController {
  constructor(private readonly prisma: PrismaService) {}

  /** O `monthStartDay` usado é o de QUEM está olhando (UC-098). */
  @Get()
  async list(
    @Param('wsId') wsId: string,
    @CurrentUser() user: RequestUser,
    @Query(zodBody(budgetsQuerySchema)) query: BudgetsQuery,
  ): Promise<BudgetsResponse> {
    return listBudgets(this.prisma.client, wsId, user.id, query.month);
  }

  /** UC-096. Limite zero remove o orçamento daquela categoria no mês. */
  @Put()
  @RequireRole('EDITOR')
  @HttpCode(204)
  async upsert(
    @Body(zodBody(upsertBudgetsSchema)) body: UpsertBudgetsInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await upsertBudgets({ ...ctx, prisma: this.prisma.client }, body);
  }

  /** UC-097. */
  @Post('copy')
  @RequireRole('EDITOR')
  @ApiOperation({ summary: 'Copia os limites de um mês para outro, sem sobrescrever' })
  async copy(
    @Body(zodBody(copyBudgetsSchema)) body: CopyBudgetsInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<CopyBudgetsResult> {
    return copyBudgets({ ...ctx, prisma: this.prisma.client }, body);
  }
}
