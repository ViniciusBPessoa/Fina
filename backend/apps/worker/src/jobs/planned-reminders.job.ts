/**
 * UC-087 Ser lembrado do que vence. Diário, 08:00 (§9.7).
 *
 * Publica `planned.occurrence_due` para o que vence hoje e
 * `planned.occurrence_overdue` para o que passou da data sem ser confirmado nem
 * marcado como "não vai acontecer" — "o salário era para ter entrado ontem".
 *
 * Ninguém consome estes eventos ainda: o consumer de notificações é da etapa 6.
 * Isso é o comportamento correto do outbox, não uma pendência — o evento fica
 * gravado e o consumer, quando existir, passa a reagir sem mudar quem publica.
 */

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SYSTEM_ACTOR_ID, publishReminders, withJobLock, workspacesWithPlanning } from '@fina/core';
import { today } from '@fina/utils';
import { PrismaService } from '../common/prisma.service';
import { JobRunRecorder } from './job-run.recorder';

const JOB_NAME = 'planned.reminders';

@Injectable()
export class PlannedRemindersJob {
  private readonly logger = new Logger('planned.reminders');

  constructor(
    private readonly prisma: PrismaService,
    private readonly runs: JobRunRecorder,
  ) {}

  @Cron('0 8 * * *')
  async run(): Promise<void> {
    const { ran } = await withJobLock(this.prisma.client, JOB_NAME, async () =>
      this.runs.around(JOB_NAME, async () => this.remindAll()),
    );
    if (!ran) this.logger.debug('outra réplica já está enviando os lembretes');
  }

  /** Separada do `@Cron` para o teste de integração poder chamá-la direto. */
  async remindAll(reference = today()): Promise<{ due: number; overdue: number }> {
    const workspaceIds = await workspacesWithPlanning(this.prisma.client);
    const total = { due: 0, overdue: 0 };

    for (const workspaceId of workspaceIds) {
      const result = await publishReminders(
        { prisma: this.prisma.client, workspaceId, actorId: SYSTEM_ACTOR_ID },
        reference,
      );
      total.due += result.due;
      total.overdue += result.overdue;
    }

    if (total.due > 0 || total.overdue > 0) {
      this.logger.log(`lembretes: ${total.due} vencendo hoje · ${total.overdue} atrasados`);
    }

    return total;
  }
}
