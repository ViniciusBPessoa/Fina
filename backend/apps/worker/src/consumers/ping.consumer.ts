import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { SYSTEM_ACTOR_ID, processOnce } from '@fina/core';
import { SysPing, filterOf, type EventEnvelope } from '@fina/events';
import { PrismaService } from '../common/prisma.service';
import { NatsService } from '../common/nats.service';

const CONSUMER_NAME = 'worker-ping';

/**
 * O consumer de ping — ETAPA 1.
 *
 * É o outro lado da prova de ponta a ponta: recebe o evento que a API gravou na
 * outbox e registra que processou. Todo consumer das etapas seguintes vai ter
 * exatamente esta forma:
 *
 *   1. valida o payload com o schema do registry
 *   2. `processOnce` grava o ProcessedEvent NA MESMA transação do efeito
 *   3. se o evento já foi processado, não faz nada e dá ack
 *
 * O passo 3 é o que torna *at-least-once* aceitável: a mensagem pode chegar
 * duas vezes — e vai —, mas o efeito acontece uma só (§9.3).
 */
@Injectable()
export class PingConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(CONSUMER_NAME);
  private processed = 0;
  private duplicates = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly nats: NatsService,
  ) {}

  /**
   * `onApplicationBootstrap`, não `onModuleInit`: o Nest roda os `onModuleInit`
   * do módulo em paralelo, então aqui a conexão do NatsService ainda podia não
   * existir. Este hook só dispara depois que TODOS os módulos inicializaram.
   * (O `EventBus` também espera a conexão por dentro — cinto e suspensório,
   * porque esta ordem é fácil de quebrar sem perceber.)
   */
  async onApplicationBootstrap(): Promise<void> {
    await this.nats.bus.subscribeDurable(
      { durable: CONSUMER_NAME, filterSubjects: [filterOf(SysPing)] },
      (envelope) => this.handle(envelope),
    );
    this.logger.log(`escutando ${filterOf(SysPing)}`);
  }

  private async handle(envelope: EventEnvelope): Promise<void> {
    const data = SysPing.schema.parse(envelope.data);

    const { processed } = await processOnce(
      { prisma: this.prisma.client, actorId: SYSTEM_ACTOR_ID, requestId: envelope.requestId },
      CONSUMER_NAME,
      envelope.id,
      async () => {
        // Aqui moraria o efeito real. No ping, o efeito É o registro.
        this.logger.log(
          `ping recebido · eventId=${envelope.id} · requestId=${envelope.requestId ?? '-'} · ` +
            `origem=${data.origin} · mensagem="${data.message}"`,
        );
      },
    );

    if (processed) {
      this.processed += 1;
    } else {
      this.duplicates += 1;
      this.logger.debug(`evento ${envelope.id} já processado antes; ack e segue`);
    }
  }

  get stats(): { processed: number; duplicates: number } {
    return { processed: this.processed, duplicates: this.duplicates };
  }
}
