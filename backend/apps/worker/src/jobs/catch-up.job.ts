/**
 * Recupera, ao ligar, o que a madrugada fez sem ninguém para fazer.
 *
 * O Fina roda no computador de casa, que costuma estar desligado às 00:05 e às
 * 00:10. O relógio do `@Cron` não cobra atraso: sem isto, a fatura ficava "em
 * aberto" meses depois de fechar e o débito automático nunca era confirmado.
 *
 * Só entram os dois jobs que põem o dinheiro em dia. Os dois varrem tudo que
 * venceu, são idempotentes e têm lock, então ligar de novo não repete nada. Os
 * avisos ficam no horário deles: não faz sentido cobrar às três da tarde o que
 * era para as oito, e a limpeza das 03:00 apaga dados, o que não combina com
 * "sempre que ligar".
 */

import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InvoicesJob } from './invoices.job';
import { PlannedAutoConfirmJob } from './planned-auto-confirm.job';

@Injectable()
export class CatchUpJob implements OnApplicationBootstrap {
  private readonly logger = new Logger('catch-up');

  constructor(
    private readonly planned: PlannedAutoConfirmJob,
    private readonly invoices: InvoicesJob,
  ) {}

  /** Sem `await`: o worker não espera a recuperação para ficar de pé. */
  onApplicationBootstrap(): void {
    void this.run();
  }

  /**
   * Na ordem da madrugada: confirmar primeiro, para a compra prevista no cartão
   * entrar na fatura antes de ela fechar. A falha de um não impede o outro, nem
   * derruba o worker.
   */
  async run(): Promise<void> {
    for (const [name, job] of [
      ['planned.auto_confirm', () => this.planned.run()],
      ['invoices.close', () => this.invoices.closeDue()],
    ] as const) {
      try {
        await job();
      } catch (error) {
        this.logger.error(`não recuperei ${name}: ${String(error)}`);
      }
    }
  }
}
