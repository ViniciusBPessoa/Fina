/**
 * UC-136 Limpar o que venceu. Diário, 03:00 (§9.7).
 *
 * O que este job apaga é tudo que já não serve para nada: sessão expirada não
 * autentica, chave de idempotência velha não protege retry nenhum, e workspace
 * apagado há mais de 30 dias passou da janela de arrependimento (UC-026).
 *
 * A parte de arquivos de importação entra na etapa 9, quando passarem a existir.
 */

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  purgeDeletedWorkspaces,
  purgeExpiredIdempotencyKeys,
  purgeExpiredResetTokens,
  purgeExpiredSessions,
  withJobLock,
} from '@fina/core';
import { PrismaService } from '../common/prisma.service';

const JOB_NAME = 'cleanup';

@Injectable()
export class CleanupJob {
  private readonly logger = new Logger('cleanup');

  constructor(private readonly prisma: PrismaService) {}

  /**
   * 03:00 no fuso da aplicação. O `withJobLock` garante que, com duas réplicas
   * do worker, só uma roda — quem não pegou o lock simplesmente não executa,
   * e isso não é erro (§9.7).
   */
  @Cron('0 3 * * *')
  async run(): Promise<void> {
    const { ran } = await withJobLock(this.prisma.client, JOB_NAME, async () => {
      const [sessions, idempotency, resetTokens, workspaces] = await Promise.all([
        purgeExpiredSessions(this.prisma.client),
        purgeExpiredIdempotencyKeys(this.prisma.client),
        purgeExpiredResetTokens(this.prisma.client),
        purgeDeletedWorkspaces(this.prisma.client, 30),
      ]);

      // A purga de workspace é destrutiva e definitiva: sempre no log, mesmo
      // quando é zero, para haver registro de que o job rodou.
      this.logger.log(
        `limpeza: ${sessions} sessões · ${idempotency} chaves · ` +
          `${resetTokens} tokens de reset · ${workspaces} workspaces purgados`,
      );

      return { sessions, idempotency, resetTokens, workspaces };
    });

    if (!ran) this.logger.debug('outra réplica já está executando a limpeza');
  }
}
