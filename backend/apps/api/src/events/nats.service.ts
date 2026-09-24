import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { EventBus } from '@fina/events';
import { loadEnv } from '../config/env';

/**
 * A conexão da API com o NATS.
 *
 * A API publica (pelo relay) e assina por NATS **core** para o SSE. Ela nunca
 * cria consumer durável: isso é do worker. O motivo está na §9.4 — um consumer
 * durável compartilhado entregaria cada evento a uma réplica só, e as outras
 * deixariam seus usuários sem atualização.
 */
@Injectable()
export class NatsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Nats');
  readonly bus: EventBus;

  constructor() {
    const env = loadEnv();
    this.bus = new EventBus({
      servers: env.NATS_URL,
      name: 'fina-api',
      token: env.NATS_TOKEN,
    });
  }

  async onModuleInit(): Promise<void> {
    await this.bus.connect();
    this.logger.log('conectado ao NATS e stream FINA garantida');
  }

  isConnected(): boolean {
    return this.bus.isConnected();
  }

  async onModuleDestroy(): Promise<void> {
    await this.bus.close();
  }
}
