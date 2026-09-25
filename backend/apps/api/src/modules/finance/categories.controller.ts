/**
 * UC-038 a UC-043: categorias e etiquetas.
 *
 * Os dois recursos ficam no mesmo arquivo porque são a mesma tela na prática —
 * a classificação do workspace — e mudam juntos.
 */

import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createCategorySchema,
  createTagSchema,
  updateCategorySchema,
  updateTagSchema,
  type Category,
  type CategoryTree,
  type CreateCategoryInput,
  type CreateTagInput,
  type Tag,
  type UpdateCategoryInput,
  type UpdateTagInput,
} from '@fina/contracts';
import {
  categoryTree,
  createCategory,
  createTag,
  deleteCategory,
  deleteTag,
  listCategories,
  listTags,
  updateCategory,
  updateTag,
  type Ctx,
} from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('categories')
@Controller('workspaces/:wsId/categories')
export class CategoriesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Param('wsId') wsId: string): Promise<Category[]> {
    return listCategories(this.prisma.client, wsId);
  }

  /**
   * UC-038. Declarada ANTES de qualquer rota com parâmetro: no Nest a primeira
   * rota que casa vence, e `/tree` seria engolida por um `/:id` declarado
   * acima dela.
   */
  @Get('tree')
  @ApiOperation({ summary: 'Árvore de dois níveis, separada por receita e despesa' })
  async tree(@Param('wsId') wsId: string): Promise<CategoryTree> {
    return categoryTree(this.prisma.client, wsId);
  }

  /** UC-039. */
  @Post()
  @RequireRole('EDITOR')
  @HttpCode(201)
  async create(
    @Param('wsId') wsId: string,
    @Body(zodBody(createCategorySchema)) body: CreateCategoryInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<{ id: string }> {
    return createCategory({ ...ctx, prisma: this.prisma.client }, wsId, body);
  }

  /** UC-040. */
  @Patch(':id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async update(
    @Param('wsId') wsId: string,
    @Param('id') id: string,
    @Body(zodBody(updateCategorySchema)) body: UpdateCategoryInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await updateCategory({ ...ctx, prisma: this.prisma.client }, wsId, id, body);
  }

  /** UC-041 e UC-042. Sem `moveTo`, categoria em uso responde 409 com a contagem. */
  @Delete(':id')
  @RequireRole('EDITOR')
  async remove(
    @Param('wsId') wsId: string,
    @Param('id') id: string,
    @Query('moveTo') moveTo: string | undefined,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<{ moved: number }> {
    return deleteCategory({ ...ctx, prisma: this.prisma.client }, wsId, id, moveTo);
  }
}

@ApiTags('tags')
@Controller('workspaces/:wsId/tags')
export class TagsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Param('wsId') wsId: string): Promise<Tag[]> {
    return listTags(this.prisma.client, wsId);
  }

  /** UC-043. */
  @Post()
  @RequireRole('EDITOR')
  @HttpCode(201)
  async create(
    @Param('wsId') wsId: string,
    @Body(zodBody(createTagSchema)) body: CreateTagInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<{ id: string }> {
    return createTag({ ...ctx, prisma: this.prisma.client }, wsId, body);
  }

  @Patch(':id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async update(
    @Param('wsId') wsId: string,
    @Param('id') id: string,
    @Body(zodBody(updateTagSchema)) body: UpdateTagInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await updateTag({ ...ctx, prisma: this.prisma.client }, wsId, id, body);
  }

  @Delete(':id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async remove(
    @Param('wsId') wsId: string,
    @Param('id') id: string,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await deleteTag({ ...ctx, prisma: this.prisma.client }, wsId, id);
  }
}
