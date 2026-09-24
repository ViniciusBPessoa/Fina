/**
 * O relay da outbox (§9.3).
 *
 * A cada 500 ms pega um lote de eventos pendentes com `FOR UPDATE SKIP LOCKED`,
 * publica no NATS e marca como publicado. Essa cláusula é o que permite N
 * réplicas da API rodando o relay sem publicar o mesmo evento duas vezes: quem
 * chegou primeiro trava a linha, os outros pulam.
 *
 * Um evento que falha ao publicar continua pendente e é tentado de novo no
 * ciclo seguinte — e, se a API inteira estiver fora, o worker tem um fallback a
 * cada 30 s (§9.7). Perder evento aqui exigiria perder o banco junto.
 */

import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { claimPendingOutbox, markOutboxFailed, markOutboxPublished } from '@fina/core';
import { PrismaService } from '../common/prisma.service';
import { NatsService } from './nats.service';

const BATCH_SIZE = 100;
const INTERVAL_MS = 500;

@Injectable()
export class OutboxRelayService {
  private readonly logger = new Logger('OutboxRelay');
  private running = false;
  private publishedCount = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly nats: NatsService,
  ) {}

  @Interval(INTERVAL_MS)
  async relay(): Promise<void> {
    // Um ciclo lento não pode iniciar outro por cima
    if (this.running || !this.nats.isConnected()) return;
    this.running = true;

    try {
      const pending = await claimPendingOutbox(this.prisma.client, BATCH_SIZE);
      if (pending.length === 0) return;

      const published: string[] = [];
      for (const event of pending) {
        try {
          await this.nats.bus.publish(event.envelope);
          published.push(event.id);
        } catch (error) {
          await markOutboxFailed(this.prisma.client, event.id, error);
          this.logger.warn(
            { eventId: event.id, subject: event.subject },
            'falha ao publicar; fica pendente para o próximo ciclo',
          );
        }
      }

      await markOutboxPublished(this.prisma.client, published);
      this.publishedCount += published.length;

      if (published.length > 0) {
        this.logger.debug(`${published.length} evento(s) publicado(s)`);
      }
    } catch (error) {
      this.logger.error({ err: error }, 'ciclo do relay falhou');
    } finally {
      this.running = false;
    }
  }

  /** Total publicado desde a subida. Aparece no /health. */
  get published(): number {
    return this.publishedCount;
  }
}
