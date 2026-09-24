/**
 * `X-Request-Id`: um identificador por chamada, que aparece no log da API, no
 * `AuditLog`, no envelope do evento e no log do worker.
 *
 * É o que transforma "algo deu errado às 14h03" em uma linha de investigação:
 * o mesmo id atravessa os três processos.
 *
 * MIDDLEWARE, e não interceptor — a diferença importa. No Nest a ordem é
 * middleware → guards → interceptors → pipes → handler. Como interceptor, o id
 * só existiria DEPOIS dos guards, e justamente os erros mais comuns (401 sem
 * sessão, 403 de papel, 404 de workspace alheio) sairiam sem `requestId`, que
 * é exatamente quando ele mais serve.
 */

import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { uuidv7 } from '@fina/utils';

export const REQUEST_ID_HEADER = 'x-request-id';

export interface RequestWithContext extends Request {
  requestId: string;
}

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const request = req as RequestWithContext;

    // Respeita o id que veio do proxy; só gera um quando não há
    const incoming = request.headers[REQUEST_ID_HEADER];
    const requestId = typeof incoming === 'string' && incoming.length > 0 ? incoming : uuidv7();

    request.requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);
    next();
  }
}

export function requestIdOf(request: Partial<RequestWithContext>): string | undefined {
  return request.requestId;
}
