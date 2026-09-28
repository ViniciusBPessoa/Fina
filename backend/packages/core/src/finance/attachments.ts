/**
 * Comprovantes (UC-056, UC-057).
 *
 * A decisão de segurança que organiza o arquivo: **o anexo nunca é servido por
 * URL estática.** O registro guarda um caminho, e só um endpoint autenticado
 * que confere o workspace do anexo entrega o conteúdo. Servir `./data/uploads`
 * como diretório público faria o comprovante de qualquer pessoa ficar
 * acessível a quem adivinhasse o nome — e o nome é um UUID, o que é obscuridade,
 * não controle de acesso.
 *
 * A whitelist é de tipos, não de extensões: quem renomeia `arquivo.exe` para
 * `arquivo.pdf` muda a extensão e não muda o conteúdo.
 */

import type { Attachment } from '@fina/contracts';
import { uuidv7 } from '@fina/utils';
import type { PrismaClient } from '@fina/db';
import { audit } from '../audit';
import { ConflictError, NotFoundError, ValidationError, requireWorkspace, type Ctx } from '../ctx';
import { withTransaction } from '../transaction';

/**
 * O que um comprovante pode ser: imagem de foto de cupom e PDF de nota.
 *
 * Nada executável, nada de arquivo compactado. O upload vai para um disco que
 * dois serviços leem, e um zip aceito hoje é um vetor esperando um bug de
 * extração amanhã.
 */
export const ALLOWED_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
};

export const MAX_ATTACHMENTS_PER_TRANSACTION = 10;

export function extensionFor(mimeType: string): string {
  const extension = ALLOWED_MIME[mimeType];
  if (!extension) {
    throw new ValidationError(
      'Só aceito imagem (JPG, PNG, WebP, HEIC) e PDF como comprovante.',
      'MIME_NOT_ALLOWED',
    );
  }
  return extension;
}

export interface CreateAttachmentInput {
  transactionId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
}

/** UC-056. */
export async function createAttachment(
  ctx: Ctx,
  input: CreateAttachmentInput,
): Promise<Attachment> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async ({ tx }) => {
    const transaction = await tx.transaction.findFirst({
      where: { id: input.transactionId, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (!transaction) throw new NotFoundError('Lançamento');

    const existing = await tx.attachment.count({
      where: { transactionId: input.transactionId },
    });
    if (existing >= MAX_ATTACHMENTS_PER_TRANSACTION) {
      throw new ConflictError(
        `Um lançamento aceita até ${MAX_ATTACHMENTS_PER_TRANSACTION} comprovantes.`,
        'TOO_MANY_ATTACHMENTS',
      );
    }

    const id = uuidv7();
    const row = await tx.attachment.create({
      data: {
        id,
        workspaceId,
        transactionId: input.transactionId,
        // O nome de origem é RÓTULO. O arquivo no disco tem nome de UUID, e
        // por isso `../../etc/passwd` aqui é só um texto feio na tela.
        fileName: input.fileName.slice(0, 200),
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        storagePath: input.storagePath,
        uploadedById: ctx.actorId,
      },
    });

    await audit(tx, ctx, 'Attachment', id, 'CREATE', null, {
      transactionId: input.transactionId,
      fileName: row.fileName,
      sizeBytes: row.sizeBytes,
    });

    return toDto(row);
  });
}

function toDto(row: {
  id: string;
  transactionId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedById: string;
  createdAt: Date;
}): Attachment {
  return {
    id: row.id,
    transactionId: row.transactionId,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    uploadedById: row.uploadedById,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listAttachments(
  prisma: PrismaClient,
  workspaceId: string,
  transactionId: string,
): Promise<Attachment[]> {
  const rows = await prisma.attachment.findMany({
    where: { workspaceId, transactionId },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map(toDto);
}

/**
 * UC-057. O que o endpoint de download precisa para entregar o arquivo.
 *
 * O `workspaceId` é PARÂMETRO, não resultado: quem chama já teve o vínculo
 * conferido pelo guard, e a consulta filtra por ele. Buscar o anexo pelo id e
 * só depois olhar de que workspace ele é seria confiar na ordem em que o
 * próximo programador vai escrever as linhas.
 */
export async function getAttachmentFile(
  prisma: PrismaClient,
  workspaceId: string,
  attachmentId: string,
): Promise<{ fileName: string; mimeType: string; storagePath: string }> {
  const row = await prisma.attachment.findFirst({
    where: { id: attachmentId, workspaceId },
    select: { fileName: true, mimeType: true, storagePath: true },
  });
  if (!row) throw new NotFoundError('Comprovante');
  return row;
}

/** UC-057. Devolve o caminho para o chamador apagar o arquivo do disco. */
export async function deleteAttachment(
  ctx: Ctx,
  attachmentId: string,
): Promise<{ storagePath: string }> {
  const workspaceId = requireWorkspace(ctx);

  return withTransaction(ctx, async ({ tx }) => {
    const row = await tx.attachment.findFirst({ where: { id: attachmentId, workspaceId } });
    if (!row) throw new NotFoundError('Comprovante');

    await tx.attachment.delete({ where: { id: attachmentId } });
    await audit(tx, ctx, 'Attachment', attachmentId, 'DELETE', row, null);

    return { storagePath: row.storagePath };
  });
}
