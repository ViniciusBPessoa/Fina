/**
 * UC-059. `Idempotency-Key` em POSTs de criação (§10).
 *
 * Fluxo: se a chave já tem resposta gravada, devolve aquela resposta e **não
 * executa o controller**. Senão executa e grava o resultado.
 *
 * O que este interceptor NÃO promete: atomicidade entre a execução e a
 * gravação. Duas chamadas exatamente simultâneas com a mesma chave podem
 * ambas executar. Isso é aceitável porque a proteção real contra duplicata
 * financeira mora no banco (o unique parcial de `plannedDate`, o de
 * `externalId`), e este mecanismo cobre o caso comum: o retry sequencial de
 * um cliente que perdeu a resposta.
 */

import {
  Injectable,
  Logger,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { findIdempotentResponse, saveIdempotentResponse } from '@fina/core';
import { of, tap, type Observable } from 'rxjs';
import type { Response } from 'express';
import type { AuthenticatedRequest } from './auth.guard';
import { PrismaService } from './prisma.service';

export const IDEMPOTENCY_HEADER = 'idempotency-key';

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly logger = new Logger(IdempotencyInterceptor.name);

  constructor(private readonly prisma: PrismaService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();

    const key = request.headers[IDEMPOTENCY_HEADER];
    const userId = request.user?.id;

    // Só faz sentido em criação e para quem já está identificado
    if (request.method !== 'POST' || typeof key !== 'string' || !key || !userId) {
      return next.handle();
    }

    const stored = await findIdempotentResponse(this.prisma.client, userId, key, request.body);
    if (stored) {
      http.getResponse<Response>().status(stored.status);
      return of(stored.body);
    }

    return next.handle().pipe(
      tap((body: unknown) => {
        const status = http.getResponse<Response>().statusCode;
        // Erro não é gravado: o cliente deve poder tentar de novo
        if (status >= 400) return;

        // O `.catch` não é decoração. Isto é uma promessa solta: sem ele, uma
        // falha ao GRAVAR a resposta vira rejeição não tratada e o Node derruba
        // o processo inteiro da API — por causa da escrituração de uma
        // requisição que já deu certo e já foi respondida ao cliente. Registrar
        // e seguir é o comportamento correto: o preço de perder esta linha é
        // que um retry com a mesma chave executa de novo, e é isso que
        // aconteceria sem o mecanismo.
        void saveIdempotentResponse(this.prisma.client, userId, key, request.body, {
          status,
          body,
        }).catch((error: unknown) => {
          this.logger.error(
            `Falha ao gravar a resposta idempotente da chave ${key}`,
            error instanceof Error ? error.stack : String(error),
          );
        });
      }),
    );
  }
}
