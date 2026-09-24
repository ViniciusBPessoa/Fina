import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import {
  claimPendingOutbox,
  markOutboxFailed,
  markOutboxPublished,
  withJobLock,
} from '@fina/core';
import { PrismaService } from '../common/prisma.service';
import { NatsService } from '../common/nats.service';

const JOB_NAME = 'outbox.relay_fallback';
const INTERVAL_MS = 30_000;
const OLDER_THAN_MS = 10_000;

/**
 * Rede de segurança da outbox (§9.7).
 *
 * O relay normal vive na API. Se a API cair entre o commit e a publicação, o
 * evento ficaria parado na tabela — este job pega o que está pendente há mais
 * de 10 segundos e publica.
 *
 * O `withJobLock` garante que, com duas réplicas do worker, só uma roda. E o
 * corte de 10 s evita brigar com o relay da API pelo trabalho normal.
 */
@Injectable()
export class OutboxFallbackJob {
  private readonly logger = new Logger('OutboxFallback');

  constructor(
    private readonly prisma: PrismaService,
    private readonly nats: NatsService,
  ) {}

  @Interval(INTERVAL_MS)
  async run(): Promise<void> {
    if (!this.nats.isConnected()) return;

    await withJobLock(this.prisma.client, JOB_NAME, async () => {
      const pending = await claimPendingOutbox(this.prisma.client, 100, OLDER_THAN_MS);
      if (pending.length === 0) return;

      this.logger.warn(`${pending.length} evento(s) atrasado(s); publicando pelo fallback`);

      const published: string[] = [];
      for (const event of pending) {
        try {
          await this.nats.bus.publish(event.envelope);
          published.push(event.id);
        } catch (error) {
          await markOutboxFailed(this.prisma.client, event.id, error);
        }
      }
      await markOutboxPublished(this.prisma.client, published);
    });
  }
}
