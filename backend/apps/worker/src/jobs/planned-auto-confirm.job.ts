/**
 * UC-086 Confirmar sozinho o que é automático. Diário, 00:05 (§9.7).
 *
 * Para débito automático e salário: o que tem `autoConfirm` e chegou na data
 * vira transação sem ninguém clicar. O que torna isto seguro é a unique parcial
 * `(plannedItemId, plannedDate)`: rodar duas vezes no mesmo dia — por reinício,
 * por duas réplicas, por reprocesso manual — encontra a transação já criada e
 * segue em frente. A idempotência não depende do cron ser bem comportado.
 */

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SYSTEM_ACTOR_ID, autoConfirmDue, withJobLock, workspacesWithPlanning } from '@fina/core';
import { today } from '@fina/utils';
import { PrismaService } from '../common/prisma.service';
import { JobRunRecorder } from './job-run.recorder';

const JOB_NAME = 'planned.auto_confirm';

@Injectable()
export class PlannedAutoConfirmJob {
  private readonly logger = new Logger('planned.auto_confirm');

  constructor(
    private readonly prisma: PrismaService,
    private readonly runs: JobRunRecorder,
  ) {}

  @Cron('5 0 * * *')
  async run(): Promise<void> {
    const { ran } = await withJobLock(this.prisma.client, JOB_NAME, async () =>
      this.runs.around(JOB_NAME, async () => this.confirmAll()),
    );
    if (!ran) this.logger.debug('outra réplica já está confirmando os previstos');
  }

  /** Separada do `@Cron` para o teste de integração poder chamá-la direto. */
  async confirmAll(reference = today()): Promise<{
    confirmed: number;
    alreadyDone: number;
    failed: number;
  }> {
    const workspaceIds = await workspacesWithPlanning(this.prisma.client);
    const total = { confirmed: 0, alreadyDone: 0, failed: 0 };

    for (const workspaceId of workspaceIds) {
      const result = await autoConfirmDue(
        {
          prisma: this.prisma.client,
          workspaceId,
          // O ator é o sistema, não a pessoa que cadastrou a regra: foi o cron
          // que agiu, e a auditoria precisa dizer isso.
          actorId: SYSTEM_ACTOR_ID,
        },
        reference,
      );

      total.confirmed += result.confirmed;
      total.alreadyDone += result.alreadyDone;
      total.failed += result.failed;
    }

    if (total.confirmed > 0 || total.failed > 0) {
      this.logger.log(
        `previstos automáticos: ${total.confirmed} confirmados · ` +
          `${total.alreadyDone} já existiam · ${total.failed} falharam`,
      );
    }

    return total;
  }
}
