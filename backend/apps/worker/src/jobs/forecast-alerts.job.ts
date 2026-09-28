/**
 * UC-094 Ser avisado antes de ficar no vermelho e UC-095 Ser avisado que a meta
 * não vai fechar. Diário, 08:10 (§9.7).
 *
 * Roda depois dos lembretes das 08:00 de propósito: quem confirma um previsto
 * logo cedo muda a previsão, e dez minutos evitam avisar sobre um buraco que
 * acabou de ser tapado.
 *
 * O "no máximo um aviso por mês, por workspace" não é controlado aqui: quem
 * decide é `publishForecastAlerts`, olhando o próprio `Outbox`. Fica lá porque
 * é a mesma escrita que publica — se a checagem morasse no job, duas réplicas
 * poderiam passar por ela antes de qualquer uma publicar.
 *
 * Ninguém consome estes eventos ainda: o consumer de notificações é da etapa 6.
 */

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  SYSTEM_ACTOR_ID,
  publishForecastAlerts,
  withJobLock,
  workspacesWithForecast,
} from '@fina/core';
import { today } from '@fina/utils';
import { PrismaService } from '../common/prisma.service';
import { JobRunRecorder } from './job-run.recorder';

const JOB_NAME = 'forecast.alerts';

@Injectable()
export class ForecastAlertsJob {
  private readonly logger = new Logger('forecast.alerts');

  constructor(
    private readonly prisma: PrismaService,
    private readonly runs: JobRunRecorder,
  ) {}

  @Cron('10 8 * * *')
  async run(): Promise<void> {
    const { ran } = await withJobLock(this.prisma.client, JOB_NAME, async () =>
      this.runs.around(JOB_NAME, async () => this.alertAll()),
    );
    if (!ran) this.logger.debug('outra réplica já está avaliando as previsões');
  }

  /** Separada do `@Cron` para o teste de integração poder chamá-la direto. */
  async alertAll(reference = today().slice(0, 7)): Promise<{ negative: number; atRisk: number }> {
    const workspaceIds = await workspacesWithForecast(this.prisma.client);
    const total = { negative: 0, atRisk: 0 };

    for (const workspaceId of workspaceIds) {
      const result = await publishForecastAlerts(
        { prisma: this.prisma.client, workspaceId, actorId: SYSTEM_ACTOR_ID },
        this.prisma.client,
        reference,
      );
      if (result.negativeBalance) total.negative += 1;
      if (result.savingsAtRisk) total.atRisk += 1;
    }

    if (total.negative > 0 || total.atRisk > 0) {
      this.logger.log(
        `alertas: ${total.negative} saldo negativo · ${total.atRisk} poupança em risco`,
      );
    }

    return total;
  }
}
