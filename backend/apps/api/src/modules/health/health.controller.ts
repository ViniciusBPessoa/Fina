import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { countPendingOutbox } from '@fina/core';
import type { HealthResponse } from '@fina/contracts';
import { PrismaService } from '../../common/prisma.service';
import { NatsService } from '../../events/nats.service';
import { APP_VERSION, SERVICE_NAME } from '../../config/env';
import { Public } from '../../common/auth.guard';

/**
 * `/api/v1/health` — o que o Docker, o CI e você usam para saber se a API está
 * realmente de pé, e não só respondendo na porta.
 *
 * Checa as duas dependências que importam (banco e NATS) e reporta a fila da
 * outbox: fila crescendo é o primeiro sintoma de relay parado.
 */
@Public()
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly nats: NatsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Estado do serviço e das dependências' })
  async check(): Promise<HealthResponse & { pendingOutbox: number }> {
    const db = await this.prisma.ping();
    const nats = this.nats.isConnected();
    const pendingOutbox = db ? await countPendingOutbox(this.prisma.client) : -1;

    return {
      status: db && nats ? 'ok' : 'degraded',
      service: SERVICE_NAME,
      version: APP_VERSION,
      uptimeSeconds: Math.round(process.uptime()),
      checks: {
        database: db ? 'ok' : 'fail',
        nats: nats ? 'ok' : 'fail',
      },
      pendingOutbox,
    };
  }
}
