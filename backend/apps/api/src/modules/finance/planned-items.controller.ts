/**
 * UC-074 a UC-080, UC-083 a UC-085 (§10).
 *
 * As quatro ações da grade — ajustar valor, adiar, marcar "não vai acontecer" e
 * limpar a célula — entram todas pelo mesmo `PUT .../overrides`, porque no banco
 * são a mesma coisa: uma exceção numa data.
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createPlannedItemSchema,
  listPlannedItemsQuerySchema,
  pausePlannedItemSchema,
  updatePlannedItemSchema,
  upsertOverridesSchema,
  type CreatePlannedItemInput,
  type ListPlannedItemsQuery,
  type PausePlannedItemInput,
  type PlannedItem,
  type PlannedItemsResponse,
  type UpdatePlannedItemInput,
  type UpsertOverridesInput,
} from '@fina/contracts';
import {
  createPlannedItem,
  deletePlannedItem,
  getPlannedItem,
  listPlannedItems,
  pausePlannedItem,
  updatePlannedItem,
  upsertOverrides,
  type Ctx,
  type OverrideResult,
} from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('planned-items')
@Controller('workspaces/:wsId/planned-items')
export class PlannedItemsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'Os lançamentos previstos do espaço' })
  async list(
    @Param('wsId') wsId: string,
    @Query(zodBody(listPlannedItemsQuerySchema)) query: ListPlannedItemsQuery,
  ): Promise<PlannedItemsResponse> {
    return listPlannedItems(this.prisma.client, wsId, query);
  }

  /** UC-074, UC-075, UC-076, UC-077. */
  @Post()
  @RequireRole('EDITOR')
  @HttpCode(201)
  async create(
    @Body(zodBody(createPlannedItemSchema)) body: CreatePlannedItemInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<PlannedItem> {
    return createPlannedItem({ ...ctx, prisma: this.prisma.client }, body);
  }

  @Get(':id')
  async get(@Param('wsId') wsId: string, @Param('id') id: string): Promise<PlannedItem> {
    return getPlannedItem(this.prisma.client, wsId, id);
  }

  /** UC-079 — vale para as ocorrências futuras. */
  @Patch(':id')
  @RequireRole('EDITOR')
  async update(
    @Param('id') id: string,
    @Body(zodBody(updatePlannedItemSchema)) body: UpdatePlannedItemInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<PlannedItem> {
    return updatePlannedItem({ ...ctx, prisma: this.prisma.client }, id, body);
  }

  /** UC-079 — pausar tira da previsão sem apagar o histórico. */
  @Post(':id/pause')
  @RequireRole('EDITOR')
  @HttpCode(200)
  async pause(
    @Param('id') id: string,
    @Body(zodBody(pausePlannedItemSchema)) body: PausePlannedItemInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<PlannedItem> {
    return pausePlannedItem({ ...ctx, prisma: this.prisma.client }, id, body.active);
  }

  /** UC-078, UC-083, UC-084, UC-085. */
  @Put(':id/overrides')
  @RequireRole('EDITOR')
  @HttpCode(200)
  async overrides(
    @Param('id') id: string,
    @Body(zodBody(upsertOverridesSchema)) body: UpsertOverridesInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<OverrideResult> {
    return upsertOverrides({ ...ctx, prisma: this.prisma.client }, id, body);
  }

  /** UC-080 — soft delete; as transações que ele gerou permanecem. */
  @Delete(':id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async remove(@Param('id') id: string, @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>): Promise<void> {
    return deletePlannedItem({ ...ctx, prisma: this.prisma.client }, id);
  }
}
