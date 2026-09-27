/**
 * UC-081, UC-082 e UC-088 (§10).
 *
 * As ocorrências não têm rota de CRUD porque não existem como registro: são
 * calculadas na leitura a partir do item e das exceções. A única escrita aqui é
 * a confirmação, que produz uma transação.
 */

import { Body, Controller, Get, HttpCode, Post, Query, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  confirmOccurrenceSchema,
  occurrencesQuerySchema,
  plannedVsActualQuerySchema,
  type ConfirmOccurrenceInput,
  type OccurrencesQuery,
  type OccurrencesResponse,
  type PlannedVsActual,
  type PlannedVsActualQuery,
  type Transaction,
} from '@fina/contracts';
import { confirmOccurrence, listOccurrences, plannedVsActual, type Ctx } from '@fina/core';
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
