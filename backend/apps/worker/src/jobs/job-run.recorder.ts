/**
 * Registra a execução de cada cron, para o painel de saúde (UC-132).
 *
 * Existe porque um cron que parou de rodar é a falha mais silenciosa do
 * sistema: nada quebra, nada reclama, e o problema só aparece quando alguém
 * nota que a fatura de outubro nunca fechou. Serviço fora do ar a gente
 * descobre na hora; job que morreu às três da manhã, não.
 *
 * O registro envolve o job de fora e grava também a FALHA — que é o caso que
 * mais importa. Um `recordJobRun` chamado no fim do próprio job só registraria
 * as execuções que deram certo.
 */

import { Injectable, Logger } from '@nestjs/common';
import { recordJobRun } from '@fina/core';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class JobRunRecorder {
  private readonly logger = new Logger('jobs');

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Roda o job e grava o resultado. O erro é RELANÇADO depois de gravado:
   * engoli-lo aqui esconderia a falha do log do worker, que continua sendo
   * onde se lê o que aconteceu.
   */
  async around<T>(name: string, run: () => Promise<T>): Promise<T> {
    const startedAt = new Date();

    try {
      const result = await run();
      await this.record(name, { ok: true, startedAt, detail: summarize(result) });
      return result;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await this.record(name, { ok: false, startedAt, detail });
      throw error;
    }
  }

  private async record(
    name: string,
    outcome: { ok: boolean; startedAt: Date; detail?: string },
  ): Promise<void> {
    try {
      await recordJobRun(this.prisma.client, name, outcome);
    } catch (error) {
      // O registro é observabilidade: se ele falhar, o job continua válido.
      // Derrubar um cron porque não deu para anotar que ele rodou seria
      // trocar o problema por um pior.
      this.logger.warn(`não registrei a execução de ${name}: ${String(error)}`);
    }
  }
}

/** Um resumo curto do retorno do job, para a tela mostrar sem interpretar. */
function summarize(result: unknown): string | undefined {
  if (typeof result === 'number') return String(result);
  if (result && typeof result === 'object') {
    const parts = Object.entries(result)
      .filter(([, value]) => typeof value === 'number')
      .map(([key, value]) => `${key}: ${String(value)}`);
    return parts.length > 0 ? parts.join(' · ') : undefined;
  }
  return undefined;
}
