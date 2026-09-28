/**
 * UC-056 e UC-057 — comprovantes.
 *
 * O download é um endpoint autenticado que confere o workspace do anexo, e
 * **nunca** um arquivo servido estaticamente. Publicar `./data/uploads` como
 * diretório estático faria o comprovante de qualquer pessoa ficar acessível a
 * quem adivinhasse o nome — e o nome ser um UUID é obscuridade, não controle
 * de acesso.
 *
 * A rota vive sob `/workspaces/:wsId/` pelo mesmo motivo das faturas: é o
 * `:wsId` que o `WorkspaceMemberGuard` sabe checar.
 */

import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Attachment, AttachmentListResponse } from '@fina/contracts';
import {
  ValidationError,
  createAttachment,
  deleteAttachment,
  extensionFor,
  getAttachmentFile,
  listAttachments,
  type Ctx,
} from '@fina/core';
import { RequireRole } from '../../common/auth.guard';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { UploadsService } from '../../common/uploads.service';

interface UploadedReceipt {
  buffer: Buffer;
  size: number;
  originalname: string;
  mimetype: string;
}

@ApiTags('attachments')
@Controller('workspaces/:wsId')
export class AttachmentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService,
  ) {}

  @Get('transactions/:id/attachments')
  async list(
    @Param('wsId') wsId: string,
    @Param('id') id: string,
  ): Promise<AttachmentListResponse> {
    return { attachments: await listAttachments(this.prisma.client, wsId, id) };
  }

  /** UC-056. */
  @Post('transactions/:id/attachments')
  @RequireRole('EDITOR')
  @HttpCode(201)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Anexa um comprovante ao lançamento' })
  async upload(
    @Param('id') transactionId: string,
    @UploadedFile() file: UploadedReceipt | undefined,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<Attachment> {
    if (!file) throw new ValidationError('Envie o arquivo do comprovante', 'FILE_REQUIRED');
    if (file.size > this.uploads.maxBytes) {
      throw new ValidationError(
        `O comprovante passa do limite de ${Math.round(this.uploads.maxBytes / 1024 / 1024)} MB`,
        'FILE_TOO_LARGE',
      );
    }

    // A extensão vem da WHITELIST de tipos, nunca do nome enviado: quem
    // renomeia `.exe` para `.pdf` muda a extensão e não muda o conteúdo.
    const extension = extensionFor(file.mimetype);
    const storagePath = await this.uploads.save(file.buffer, extension, 'attachments');

    return createAttachment(
      { ...ctx, prisma: this.prisma.client },
      {
        transactionId,
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        storagePath,
      },
    );
  }

  /** UC-057. */
  @Get('attachments/:id')
  @ApiOperation({ summary: 'Baixa o comprovante — só com sessão e só do próprio espaço' })
  async download(
    @Param('wsId') wsId: string,
    @Param('id') id: string,
    @Res() response: Response,
  ): Promise<void> {
    const file = await getAttachmentFile(this.prisma.client, wsId, id);
    const content = await this.uploads.read(file.storagePath);

    response.setHeader('content-type', file.mimeType);
    // `attachment` e não `inline`: um SVG ou PDF aberto no contexto da própria
    // origem pode executar script. Forçar o download tira o arquivo do
    // contexto da aplicação.
    response.setHeader(
      'content-disposition',
      `attachment; filename="${encodeURIComponent(file.fileName)}"`,
    );
    response.setHeader('x-content-type-options', 'nosniff');
    response.send(content);
  }

  @Delete('attachments/:id')
  @RequireRole('EDITOR')
  @HttpCode(204)
  async remove(@Param('id') id: string, @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>): Promise<void> {
    const { storagePath } = await deleteAttachment({ ...ctx, prisma: this.prisma.client }, id);
    // O arquivo sai do disco DEPOIS do commit: apagá-lo antes deixaria um
    // registro apontando para o nada se a transação falhasse.
    await this.uploads.remove(storagePath);
  }
}
