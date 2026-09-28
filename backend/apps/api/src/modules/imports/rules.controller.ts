/**
 * UC-044 e UC-045: regras de categorização.
 *
 * A regra SUGERE. Ela preenche a categoria na linha da revisão e a pessoa
 * confirma — nunca grava sozinha. Um padrão mal escrito viraria cinquenta
 * lançamentos errados que ninguém olhou, e o erro só apareceria no relatório
 * do mês seguinte.
 */

import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  testCategoryRuleSchema,
  upsertCategoryRuleSchema,
  type CategoryRuleListResponse,
  type TestCategoryRuleInput,
  type TestCategoryRuleResult,
  type UpsertCategoryRuleInput,
} from '@fina/contracts';
import {
  createRule,
  deleteRule,
  listRules,
  testCategoryRule,
  updateRule,
  type Ctx,
} from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('rules')
@Controller('workspaces/:wsId/rules')
export class RulesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Param('wsId') wsId: string): Promise<CategoryRuleListResponse> {
    return listRules(this.prisma.client, wsId);
  }

  /**
   * UC-045. Declarada antes de `:id` — sem isso, `/test` cairia na rota do
   * recurso e viraria um `PATCH` numa regra chamada "test".
   */
  @Post('test')
  @RequireRole('EDITOR')
  @HttpCode(200)
  @ApiOperation({ summary: 'Roda o padrão contra o histórico, antes de salvar' })
  async test(
    @Param('wsId') wsId: string,
    @Body(zodBody(testCategoryRuleSchema)) body: TestCategoryRuleInput,
  ): Promise<TestCategoryRuleResult> {
    return testCategoryRule(this.prisma.client, wsId, body.pattern);
  }

  @Post()
  @RequireRole('EDITOR')
  @HttpCode(201)
  async create(
    @Body(zodBody(upsertCategoryRuleSchema)) body: UpsertCategoryRuleInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<{ id: string }> {
    return createRule({ ...ctx, prisma: this.prisma.client }, body);
  }

  @Patch(':id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async update(
    @Param('id') id: string,
    @Body(zodBody(upsertCategoryRuleSchema.partial())) body: Partial<UpsertCategoryRuleInput>,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await updateRule({ ...ctx, prisma: this.prisma.client }, id, body);
  }

  @Delete(':id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async remove(@Param('id') id: string, @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>): Promise<void> {
    await deleteRule({ ...ctx, prisma: this.prisma.client }, id);
  }
}
