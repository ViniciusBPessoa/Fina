/**
 * O formato de erro da API (§10):
 *
 *   { statusCode, error, message, details?, requestId }
 *
 * Aqui também acontece a tradução das camadas de dentro para HTTP: `core` e
 * `domain` lançam erros que não sabem o que é status code (§4.3), e é este
 * filtro que decide que um `ConflictError` é 409.
 */

import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { CoreError } from '@fina/core';
import type { RequestWithContext } from './request-context';

interface ErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: Array<{ path: string; message: string }>;
  requestId: string;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpException');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<RequestWithContext>();
    const requestId = request.requestId ?? 'sem-request-id';

    const body = this.toBody(exception, requestId);

    if (body.statusCode >= 500) {
      this.logger.error(
        { requestId, err: exception },
        `${request.method} ${request.url} → ${body.statusCode}`,
      );
    }

    response.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown, requestId: string): ErrorBody {
    // Validação: devolve o caminho de cada campo que falhou
    if (exception instanceof ZodError) {
      return {
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        error: 'Unprocessable Entity',
        message: 'Os dados enviados não passaram na validação',
        details: exception.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
        requestId,
      };
    }

    // Erros das camadas de dentro já trazem o status certo
    if (exception instanceof CoreError) {
      return {
        statusCode: exception.status,
        error: exception.code,
        message: exception.message,
        requestId,
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      const message =
        typeof payload === 'string'
          ? payload
          : ((payload as { message?: string | string[] }).message ?? exception.message);

      return {
        statusCode: status,
        error: exception.name,
        message: Array.isArray(message) ? message.join('; ') : message,
        requestId,
      };
    }

    // Nada vaza: o cliente recebe uma mensagem genérica, o log recebe o erro
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'Erro interno. Use o requestId para localizar no log.',
      requestId,
    };
  }
}
