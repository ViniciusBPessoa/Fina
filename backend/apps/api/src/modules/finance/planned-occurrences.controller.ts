/**
 * UC-081, UC-082, UC-088, UC-142 e UC-143 (§10).
 *
 * As ocorrências não têm rota de CRUD porque não existem como registro: são
 * calculadas na leitura a partir do item e das exceções. As escritas aqui são a
 * confirmação, que produz uma transação, e o vínculo, que aponta uma existente.
 */

import { Body, Controller, Delete, Get, HttpCode, Post, Query, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  confirmOccurrenceSchema,
  linkOccurrenceSchema,
  occurrencesQuerySchema,
  plannedVsActualQuerySchema,
  type ConfirmOccurrenceInput,
  type LinkOccurrenceInput,
  type OccurrencesQuery,
  type OccurrencesResponse,
  type OverdueOccurrencesResponse,
  type PlannedVsActual,
  type PlannedVsActualQuery,
  type Transaction,
} from '@fina/contracts';
import {
  confirmOccurrence,
  linkOccurrence,
  listOccurrences,
  listOverdueOutflows,
  plannedVsActual,
  unlinkOccurrence,
  type Ctx,
} from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('planned-occurrences')
@Controller('workspaces/:wsId')
export class PlannedOccurrencesController {
  constructor(private readonly prisma: PrismaService) {}

  /** UC-081 — expandidas na leitura, com situação e valor. */
  @Get('planned-occurrences')
  @ApiOperation({ summary: 'As ocorrências previstas do período' })
  async list(
    @Param('wsId') wsId: string,
    @Query(zodBody(occurrencesQuerySchema)) query: OccurrencesQuery,
  ): Promise<OccurrencesResponse> {
    return listOccurrences(this.prisma.client, wsId, query);
  }

  /** UC-143 — o que venceu sem confirmação, e o que pode já ter sido pago. */
  @Get('planned-occurrences/overdue')
  @ApiOperation({ summary: 'As saídas previstas atrasadas, com lançamentos parecidos' })
  async overdue(@Param('wsId') wsId: string): Promise<OverdueOccurrencesResponse> {
    return listOverdueOutflows(this.prisma.client, wsId);
  }

  /**
   * UC-082. Confirmar de novo responde 409 pela unique parcial — e é a mesma
   * proteção que torna o cron do UC-086 seguro em reexecução.
   */
  @Post('planned-occurrences/confirm')
  @RequireRole('EDITOR')
  @HttpCode(201)
  async confirm(
    @Body(zodBody(confirmOccurrenceSchema)) body: ConfirmOccurrenceInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<Transaction> {
    return confirmOccurrence({ ...ctx, prisma: this.prisma.client }, body);
  }

  /**
   * UC-142 — "já lancei". 200, e não 201: nada é criado, o lançamento que já
   * existe passa a ser aquela ocorrência.
   */
  @Post('planned-occurrences/link')
  @RequireRole('EDITOR')
  @HttpCode(200)
  @ApiOperation({ summary: 'Vincula um lançamento existente a uma ocorrência prevista' })
  async link(
    @Body(zodBody(linkOccurrenceSchema)) body: LinkOccurrenceInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<Transaction> {
    return linkOccurrence({ ...ctx, prisma: this.prisma.client }, body);
  }

  /** UC-142 — desfaz o vínculo. O lançamento fica; a ocorrência volta a pendente. */
  @Delete('planned-occurrences/link/:transactionId')
  @RequireRole('EDITOR')
  @ApiOperation({ summary: 'Desfaz o vínculo entre o lançamento e a ocorrência' })
  async unlink(
    @Param('transactionId') transactionId: string,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<Transaction> {
    return unlinkOccurrence({ ...ctx, prisma: this.prisma.client }, transactionId);
  }

  /** UC-088 — respeita o `monthStartDay` de quem pergunta (UC-011). */
  @Get('forecast/planned-vs-actual')
  @ApiOperation({ summary: 'Previsto × realizado do mês' })
  async plannedVsActual(
    @Query(zodBody(plannedVsActualQuerySchema)) query: PlannedVsActualQuery,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<PlannedVsActual> {
    return plannedVsActual({ ...ctx, prisma: this.prisma.client }, query.month);
  }
}
