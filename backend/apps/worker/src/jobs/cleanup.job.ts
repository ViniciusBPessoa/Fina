/**
 * UC-136 Limpar o que venceu. Diário, 03:00 (§9.7).
 *
 * O que este job apaga é tudo que já não serve para nada: sessão expirada não
 * autentica, chave de idempotência velha não protege retry nenhum, arquivo de
 * importação de dois meses atrás já virou lançamento, e workspace apagado há
 * mais de 30 dias passou da janela de arrependimento (UC-026).
 *
 * A ordem da limpeza de arquivos importa: o arquivo sai do DISCO primeiro e o
 * registro é atualizado depois. Na ordem inversa, uma falha no meio deixaria o
 * banco dizendo que não há arquivo enquanto ele continua ocupando disco — e
 * ninguém mais teria como achá-lo.
 */

import { unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  expireImportFiles,
  forgetImportFiles,
  purgeDeletedWorkspaces,
  purgeExpiredIdempotencyKeys,
  purgeExpiredResetTokens,
  purgeExpiredSessions,
  resolveStorageRoot,
  withJobLock,
} from '@fina/core';
import { PrismaService } from '../common/prisma.service';
import { loadEnv } from '../config/env';
import { JobRunRecorder } from './job-run.recorder';

const JOB_NAME = 'cleanup';

/** Quanto tempo o arquivo bruto do extrato fica guardado (§9.7). */
const IMPORT_FILE_DAYS = 30;

@Injectable()
export class CleanupJob {
  private readonly logger = new Logger('cleanup');
  private readonly uploadRoot = resolveStorageRoot(loadEnv().UPLOAD_DIR);

  constructor(
    private readonly prisma: PrismaService,
    private readonly runs: JobRunRecorder,
  ) {}

  /**
   * 03:00 no fuso da aplicação. O `withJobLock` garante que, com duas réplicas
   * do worker, só uma roda — quem não pegou o lock simplesmente não executa,
   * e isso não é erro (§9.7).
   */
  @Cron('0 3 * * *')
  async run(): Promise<void> {
    const { ran } = await withJobLock(this.prisma.client, JOB_NAME, async () =>
      this.runs.around(JOB_NAME, async () => this.clean()),
    );

    if (!ran) this.logger.debug('outra réplica já está executando a limpeza');
  }

  /** Separada do `@Cron` para o teste de integração chamar direto. */
  async clean(): Promise<{
    sessions: number;
    idempotency: number;
    resetTokens: number;
    workspaces: number;
    importFiles: number;
  }> {
    const [sessions, idempotency, resetTokens, workspaces] = await Promise.all([
      purgeExpiredSessions(this.prisma.client),
      purgeExpiredIdempotencyKeys(this.prisma.client),
      purgeExpiredResetTokens(this.prisma.client),
      purgeDeletedWorkspaces(this.prisma.client, 30),
    ]);

    const importFiles = await this.removeOldImportFiles();

    // A purga de workspace é destrutiva e definitiva: sempre no log, mesmo
    // quando é zero, para haver registro de que o job rodou.
    this.logger.log(
      `limpeza: ${sessions} sessões · ${idempotency} chaves · ` +
        `${resetTokens} tokens de reset · ${importFiles} arquivos de import · ` +
        `${workspaces} workspaces purgados`,
    );

    return { sessions, idempotency, resetTokens, workspaces, importFiles };
  }

  private async removeOldImportFiles(): Promise<number> {
    const expired = await expireImportFiles(this.prisma.client, IMPORT_FILE_DAYS);
    if (expired.length === 0) return 0;

    const removed: string[] = [];
    for (const batch of expired) {
      try {
        await unlink(resolve(this.uploadRoot, batch.storagePath));
        removed.push(batch.id);
      } catch (error) {
        // Arquivo que já não existe é sucesso, não falha: o objetivo era
        // que ele não estivesse lá.
        const code = (error as { code?: string }).code;
        if (code === 'ENOENT') removed.push(batch.id);
        else this.logger.warn(`não removi ${batch.storagePath}: ${String(error)}`);
      }
    }

    await forgetImportFiles(this.prisma.client, removed);
    return removed.length;
  }
}
