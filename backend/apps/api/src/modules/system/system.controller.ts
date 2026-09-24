import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { SYSTEM_ACTOR_ID, emitPing } from '@fina/core';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';
import { OutboxRelayService } from '../../events/outbox-relay.service';
import { RequestId } from '../../common/request-id.decorator';
import { Public } from '../../common/auth.guard';

const pingSchema = z.object({
  message: z.string().min(1).max(200).default('ping'),
});
type PingInput = z.infer<typeof pingSchema>;

/**
 * Rotas de sistema — ETAPA 1.
 *
 * `POST /system/ping` não tem valor de negócio: ele existe para provar o
 * caminho completo que toda escrita vai percorrer (§9.3). A resposta devolve o
 * `eventId`, e é esse mesmo id que aparece no log do worker segundos depois.
 *
 * Repare no que o controller NÃO faz: não abre transação, não fala com o banco,
 * não monta subject. Ele autoriza, valida e chama o caso de uso (§4.5).
 */
// As rotas de ping são de diagnóstico da etapa 1 e continuam abertas: elas
// não leem nem escrevem nada do usuário, e servem justamente para verificar a
// infraestrutura antes de haver conta.
@Public()
@ApiTags('system')
@Controller('system')
export class SystemController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly relay: OutboxRelayService,
  ) {}

  @Post('ping')
  @ApiOperation({ summary: 'Grava um evento na outbox e devolve o eventId (etapa 1)' })
  async ping(
    @Body(zodBody(pingSchema)) body: PingInput,
    @RequestId() requestId: string,
  ): Promise<{ eventId: string; message: string }> {
    const { eventId } = await emitPing(
      { prisma: this.prisma.client, actorId: SYSTEM_ACTOR_ID, requestId },
      { message: body.message, origin: 'api' },
    );

    return { eventId, message: body.message };
  }

  @Get('relay')
  @ApiOperation({ summary: 'Quantos eventos o relay já publicou desde a subida' })
  relayStats(): { published: number } {
    return { published: this.relay.published };
  }
}
