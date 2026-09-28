/**
 * UC-126 e UC-127 — o SSE (§9.4).
 *
 * Cada conexão assina, por **NATS core**, o canal do próprio usuário e o de
 * cada workspace onde ele é membro. Core e não JetStream de propósito: TODA
 * réplica da API recebe, e é isso que faz funcionar quando o usuário está
 * conectado numa réplica e a escrita aconteceu em outra. Um consumer durável
 * entregaria a mensagem a UMA réplica, e a aba na outra nunca veria nada.
 *
 * Evento perdido enquanto o browser estava desconectado NÃO é reenviado, e
 * isso é correto: na reconexão o front refaz as queries (UC-127). Guardar
 * eventos para reentregar seria construir um segundo mecanismo de consistência
 * ao lado do que já existe — e os dois divergiriam.
 *
 * O ping de 25 s existe porque o proxy do Next fecha conexão ociosa.
 */

import { Controller, Sse, type MessageEvent } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Observable, interval, map, merge } from 'rxjs';
import type { StreamMessage } from '@fina/contracts';
import { workspaceIdsOf } from '@fina/core';
import { userWildcard, workspaceWildcard } from '@fina/events';
import type { RequestUser } from '../../common/auth.guard';
import { CurrentUser } from '../../common/current-user.decorator';
import { NatsService } from '../../events/nats.service';
import { PrismaService } from '../../common/prisma.service';

const PING_INTERVAL_MS = 25_000;

@ApiTags('events')
@Controller('events')
export class StreamController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly nats: NatsService,
  ) {}

  @Sse('stream')
  @ApiOperation({ summary: 'Fluxo de eventos do usuário, para a tela se atualizar sozinha' })
  stream(@CurrentUser() user: RequestUser): Observable<MessageEvent> {
    const events = new Observable<MessageEvent>((subscriber) => {
      let unsubscribe: (() => void) | undefined;
      let closed = false;

      void (async () => {
        const workspaceIds = await workspaceIdsOf(this.prisma.client, user.id);
        // A aba pode ter fechado enquanto a consulta rodava; assinar agora
        // deixaria a assinatura órfã, sem ninguém para cancelá-la.
        if (closed) return;

        const subjects = [userWildcard(user.id), ...workspaceIds.map(workspaceWildcard)];

        unsubscribe = this.nats.bus.subscribeCore(subjects, (envelope) => {
          const message: StreamMessage = {
            subject: envelope.subject,
            workspaceId: envelope.workspaceId ?? null,
            data: (envelope.data ?? {}) as Record<string, unknown>,
          };
          subscriber.next({ type: 'event', data: message });
        });
      })();

      return () => {
        closed = true;
        unsubscribe?.();
      };
    });

    const ping = interval(PING_INTERVAL_MS).pipe(
      map((): MessageEvent => ({ type: 'ping', data: {} })),
    );

    return merge(events, ping);
  }
}
