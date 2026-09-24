/**
 * `X-Request-Id`: um identificador por chamada, que aparece no log da API, no
 * `AuditLog`, no envelope do evento e no log do worker.
 *
 * É o que transforma "algo deu errado às 14h03" em uma linha de investigação:
 * o mesmo id atravessa os três processos.
 */

import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { uuidv7 } from '@fina/utils';
import type { Observable } from 'rxjs';

export const REQUEST_ID_HEADER = 'x-request-id';

export interface RequestWithContext extends Request {
  requestId: string;
}

@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithContext>();
    const response = http.getResponse<Response>();

    // Respeita o id que veio do proxy; só gera um quando não há
    const incoming = request.headers[REQUEST_ID_HEADER];
    const requestId = typeof incoming === 'string' && incoming.length > 0 ? incoming : uuidv7();

    request.requestId = requestId;
    response.setHeader(REQUEST_ID_HEADER, requestId);

    return next.handle();
  }
}

export function requestIdOf(request: Partial<RequestWithContext>): string | undefined {
  return request.requestId;
}
