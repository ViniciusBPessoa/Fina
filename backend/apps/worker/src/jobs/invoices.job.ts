/**
 * Os dois crons de fatura (§9.7, UC-067 e UC-073).
 *
 * Os dois num arquivo só porque são o mesmo assunto em dois momentos: a fatura
 * fecha de madrugada e cobra três dias antes de vencer. O que eles NÃO fazem é
 * igualmente importante — nenhum dos dois grava total, situação ou saldo
 * remanescente. Fechar é mudar `OPEN` para `CLOSED`, e nada mais: "paga"
 * continua sendo derivada da leitura (§8.4).
 */

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SYSTEM_ACTOR_ID, closeInvoices, publishInvoicesDueSoon, withJobLock } from '@fina/core';
import { today } from '@fina/utils';
import { PrismaService } from '../common/prisma.service';
import { JobRunRecorder } from './job-run.recorder';

/** Quantos dias antes do vencimento o aviso sai (UC-073). */
const DUE_SOON_DAYS = 3;

@Injectable()
export class InvoicesJob {
  private readonly logger = new Logger('invoices');

  constructor(
    private readonly prisma: PrismaService,
    private readonly runs: JobRunRecorder,
  ) {}

  /**
   * 00:10. Depois da meia-noite, porque a compra feita NO dia do fechamento
   * ainda pertence à fatura (UC-060): fechar durante o dia cortaria as compras
   * do próprio dia do fechamento.
   */
  @Cron('10 0 * * *')
  async closeDue(): Promise<void> {
    const { ran } = await withJobLock(this.prisma.client, 'invoices.close', async () =>
      this.runs.around('invoices.close', async () => this.close()),
    );
    if (!ran) this.logger.debug('outra réplica já está fechando faturas');
  }

  /** 09:00, horário em que um aviso de cobrança é útil e não é incômodo. */
  @Cron('0 9 * * *')
  async warnDueSoon(): Promise<void> {
    const { ran } = await withJobLock(this.prisma.client, 'invoices.due_soon', async () =>
      this.runs.around('invoices.due_soon', async () => this.dueSoon()),
    );
    if (!ran) this.logger.debug('outra réplica já está avisando dos vencimentos');
  }

  /** Separadas do `@Cron` para os testes de integração chamarem direto. */
  async close(reference = today()): Promise<number> {
    const result = await closeInvoices(
      { prisma: this.prisma.client, actorId: SYSTEM_ACTOR_ID },
      reference,
    );
    if (result.closed > 0) {
      this.logger.log(
        result.closed === 1 ? '1 fatura fechada' : `${result.closed} faturas fechadas`,
      );
    }
    return result.closed;
  }

  async dueSoon(reference = today()): Promise<number> {
    const result = await publishInvoicesDueSoon(
      { prisma: this.prisma.client, actorId: SYSTEM_ACTOR_ID },
      DUE_SOON_DAYS,
      reference,
    );
    if (result.published > 0) {
      this.logger.log(
        result.published === 1
          ? '1 fatura vencendo em breve'
          : `${result.published} faturas vencendo em breve`,
      );
    }
    return result.published;
  }
}
