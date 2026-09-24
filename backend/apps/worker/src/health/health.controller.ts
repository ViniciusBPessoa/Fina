import { Controller, Get } from '@nestjs/common';
import { countPendingOutbox } from '@fina/core';
import { PrismaService } from '../common/prisma.service';
import { NatsService } from '../common/nats.service';
import { PingConsumer } from '../consumers/ping.consumer';
import { APP_VERSION, SERVICE_NAME } from '../config/env';

/**
 * `/health` do worker, em :3002. Sem prefixo e sem nenhuma outra rota: o worker
 * não tem HTTP público (§3), este endpoint existe só para o Docker e para você
 * conseguir olhar o estado dos consumers.
 */
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly nats: NatsService,
    private readonly ping: PingConsumer,
  ) {}

  @Get()
  async check() {
    const db = await this.prisma.ping();
    const nats = this.nats.isConnected();

    return {
      status: db && nats ? 'ok' : 'degraded',
      service: SERVICE_NAME,
      version: APP_VERSION,
      uptimeSeconds: Math.round(process.uptime()),
      checks: {
        database: db ? 'ok' : 'fail',
        nats: nats ? 'ok' : 'fail',
      },
      pendingOutbox: db ? await countPendingOutbox(this.prisma.client) : -1,
      consumers: {
        'worker-ping': this.ping.stats,
      },
    };
  }
}
