/**
 * UC-106 a UC-116: importação de extrato.
 *
 * O `POST` responde **202, não 201**: o recurso não está pronto. O arquivo foi
 * aceito e enfileirado, e a tela acompanha pela barra do SSE. Um 201 com o
 * corpo da importação obrigaria a API a parsear o arquivo dentro do request —
 * um OFX de 4.000 linhas travaria o event loop por segundos.
 *
 * O commit, ao contrário, é síncrono e é da API (§9.5): é uma escrita que o
 * usuário está esperando a resposta, com o papel dele validado no request.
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
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createImportSchema,
  importFilterSchema,
  updateImportRowsSchema,
  type CommitImportResult,
  type CreateImportInput,
  type CreateImportResult,
  type ImportDetail,
  type ImportFilter,
  type ImportListResponse,
  type UpdateImportRowsInput,
} from '@fina/contracts';
import {
  ValidationError,
  commitImport,
  createImportBatch,
  discardImport,
  getImport,
  listImports,
  updateImportRows,
  type Ctx,
} from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { UploadsService } from '../../common/uploads.service';
import { zodBody } from '../../common/zod-validation.pipe';

/** O que aceitamos: extrato bancário e nada mais. */
const EXTENSIONS: Record<string, string> = { OFX: 'ofx', CSV: 'csv' };

/**
 * O que o `FileInterceptor` entrega, declarado aqui.
 *
 * `Express.Multer.File` depende de uma augmentação global de `@types/multer`
 * que nem sempre é carregada — e quando não é, o erro aparece como
 * "Namespace 'Express' has no exported member 'Multer'", longe da causa.
 * Quatro campos é tudo que este controller usa.
 */
interface UploadedStatement {
  buffer: Buffer;
  size: number;
  originalname: string;
  mimetype: string;
}

@ApiTags('imports')
@Controller('workspaces/:wsId/imports')
export class ImportsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
  ) {}

  @Get()
  async list(
    @Param('wsId') wsId: string,
    @Query(zodBody(importFilterSchema)) filter: ImportFilter,
  ): Promise<ImportListResponse> {
    return listImports(this.prisma.client, wsId, filter);
  }

  /** UC-106. */
  @Post()
  @RequireRole('EDITOR')
  @HttpCode(202)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Envia o extrato; o worker lê e a revisão fica pronta depois' })
  async create(
    @UploadedFile() file: UploadedStatement | undefined,
    @Body(zodBody(createImportSchema)) body: CreateImportInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<CreateImportResult> {
    if (!file) throw new ValidationError('Envie o arquivo do extrato', 'FILE_REQUIRED');
    if (file.size === 0) throw new ValidationError('O arquivo está vazio', 'FILE_EMPTY');
    if (file.size > this.uploads.maxBytes) {
      throw new ValidationError(
        `O arquivo passa do limite de ${Math.round(this.uploads.maxBytes / 1024 / 1024)} MB`,
        'FILE_TOO_LARGE',
      );
    }

    const storagePath = await this.uploads.save(file.buffer, EXTENSIONS[body.source] ?? 'txt');

    return createImportBatch(
      { ...ctx, prisma: this.prisma.client },
      {
        ...body,
        // O nome de origem é rótulo, não caminho: o arquivo no disco tem nome
        // de UUID. Só o que a pessoa vai reconhecer na lista fica guardado.
        fileName: file.originalname.slice(0, 200),
        storagePath,
      },
    );
  }

  /** UC-109. */
  @Get(':id')
  async one(@Param('wsId') wsId: string, @Param('id') id: string): Promise<ImportDetail> {
    return getImport(this.prisma.client, wsId, id);
  }

  /** UC-113. */
  @Patch(':id/rows')
  @RequireRole('EDITOR')
  async updateRows(
    @Param('id') id: string,
    @Body(zodBody(updateImportRowsSchema)) body: UpdateImportRowsInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<{ affected: number }> {
    return updateImportRows({ ...ctx, prisma: this.prisma.client }, id, body);
  }

  /** UC-114. Tudo numa transação: cinquenta linhas ou nenhuma. */
  @Post(':id/commit')
  @RequireRole('EDITOR')
  @HttpCode(200)
  async commit(
    @Param('id') id: string,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<CommitImportResult> {
    return commitImport({ ...ctx, prisma: this.prisma.client }, id);
  }

  /** UC-115. */
  @Delete(':id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async discard(@Param('id') id: string, @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>): Promise<void> {
    await discardImport({ ...ctx, prisma: this.prisma.client }, id);
  }
}
