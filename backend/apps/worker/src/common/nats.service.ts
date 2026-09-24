import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { EventBus } from '@fina/events';
import { loadEnv } from '../config/env';

/**
 * A conexão do worker com o NATS.
 *
 * Diferente da API, aqui os consumers são DURÁVEIS e com queue group: a
 * mensagem sobrevive a restart e, com várias réplicas, é entregue a uma só
 * (§9.1).
 */
@Injectable()
export class NatsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Nats');
  readonly bus: EventBus;

  constructor() {
    const env = loadEnv();
    this.bus = new EventBus({
      servers: env.NATS_URL,
      name: 'fina-worker',
      token: env.NATS_TOKEN,
    });
  }

  async onModuleInit(): Promise<void> {
    await this.bus.connect();
    this.logger.log('conectado ao NATS');
  }

  isConnected(): boolean {
    return this.bus.isConnected();
  }

  async onModuleDestroy(): Promise<void> {
    await this.bus.close();
  }
}
