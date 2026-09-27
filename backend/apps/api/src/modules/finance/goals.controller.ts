/**
 * UC-100 a UC-103 (§10): metas e aportes.
 *
 * A projeção é `GET`, não um campo da meta: ela custa uma varredura dos
 * aportes e ninguém precisa dela para listar. Quem abre a meta pede.
 */

import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  addGoalContributionSchema,
  createGoalSchema,
  listGoalsQuerySchema,
  updateGoalSchema,
  type AddGoalContributionInput,
  type CreateGoalInput,
  type Goal,
  type GoalContributionResult,
  type GoalProjection,
  type GoalsResponse,
  type ListGoalsQuery,
  type UpdateGoalInput,
} from '@fina/contracts';
import {
  addGoalContribution,
  createGoal,
  deleteGoal,
  deleteGoalContribution,
  getGoal,
  goalProjection,
  listGoals,
  updateGoal,
  type Ctx,
} from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('goals')
@Controller('workspaces/:wsId/goals')
export class GoalsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(
    @Param('wsId') wsId: string,
    @Query(zodBody(listGoalsQuerySchema)) query: ListGoalsQuery,
  ): Promise<GoalsResponse> {
    return listGoals(this.prisma.client, wsId, query);
  }

  /** UC-100. */
  @Post()
  @RequireRole('EDITOR')
  @HttpCode(201)
  async create(
    @Body(zodBody(createGoalSchema)) body: CreateGoalInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<Goal> {
    return createGoal({ ...ctx, prisma: this.prisma.client }, body);
  }

  @Get(':id')
  async get(@Param('wsId') wsId: string, @Param('id') id: string): Promise<Goal> {
    return getGoal(this.prisma.client, wsId, id);
  }

  /** UC-102. */
  @Get(':id/projection')
  @ApiOperation({ summary: 'Ritmo, data estimada e aporte necessário' })
  async projection(@Param('wsId') wsId: string, @Param('id') id: string): Promise<GoalProjection> {
    return goalProjection(this.prisma.client, wsId, id);
  }

  @Patch(':id')
  @RequireRole('EDITOR')
  async update(
    @Param('id') id: string,
    @Body(zodBody(updateGoalSchema)) body: UpdateGoalInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<Goal> {
    return updateGoal({ ...ctx, prisma: this.prisma.client }, id, body);
  }

  @Delete(':id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async remove(@Param('id') id: string, @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>): Promise<void> {
    await deleteGoal({ ...ctx, prisma: this.prisma.client }, id);
  }

  /** UC-101 e UC-103: o aporte que fecha a meta devolve `completedNow`. */
  @Post(':id/contributions')
  @RequireRole('EDITOR')
  @HttpCode(201)
  async contribute(
    @Param('id') id: string,
    @Body(zodBody(addGoalContributionSchema)) body: AddGoalContributionInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<GoalContributionResult> {
    return addGoalContribution({ ...ctx, prisma: this.prisma.client }, id, body);
  }

  @Delete(':id/contributions/:contributionId')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async removeContribution(
    @Param('id') id: string,
    @Param('contributionId') contributionId: string,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await deleteGoalContribution({ ...ctx, prisma: this.prisma.client }, id, contributionId);
  }
}
