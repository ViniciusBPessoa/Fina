/**
 * Log estruturado com pino (§2).
 *
 * Duas exigências que o logger padrão do Nest não atende:
 *
 *  · **JSON em produção.** Log de texto não é pesquisável. Cada linha vira um
 *    objeto com `requestId`, e é isso que permite reconstruir uma chamada
 *    inteira a partir do id que o usuário viu na mensagem de erro.
 *  · **O mesmo `requestId` em todos os serviços.** Ele nasce no interceptor da
 *    API, entra no `AuditLog`, viaja no envelope do evento e reaparece no log
 *    do worker. Sem isso, correlacionar api e worker vira arqueologia.
 *
 * Em desenvolvimento o `pino-pretty` deixa legível; em produção sai JSON puro.
 */

import { Injectable, type LoggerService } from '@nestjs/common';
import pino, { type Logger } from 'pino';

export function createPinoLogger(service: string, level: string, pretty: boolean): Logger {
  return pino({
    level,
    base: { service },
    // O nome do campo importa: `requestId` é o mesmo em api, worker e AuditLog
    redact: {
      paths: ['req.headers.cookie', 'req.headers.authorization', '*.passwordHash', '*.tokenHash'],
      censor: '[redacted]',
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    ...(pretty
      ? {
          transport: {
            target: 'pino-pretty',
            options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname,service' },
          },
        }
      : {}),
  });
}

/**
 * Adapta o pino à interface que o Nest espera, para que o log do framework
 * (rotas mapeadas, erros de injeção) saia no mesmo formato do log da aplicação
 * em vez de escapar por outro caminho.
 */
@Injectable()
export class PinoLoggerService implements LoggerService {
  constructor(private readonly logger: Logger) {}

  log(message: unknown, context?: string): void {
    this.logger.info({ context }, String(message));
  }

  error(message: unknown, trace?: string, context?: string): void {
    this.logger.error({ context, trace }, String(message));
  }

  warn(message: unknown, context?: string): void {
    this.logger.warn({ context }, String(message));
  }

  debug(message: unknown, context?: string): void {
    this.logger.debug({ context }, String(message));
  }

  verbose(message: unknown, context?: string): void {
    this.logger.trace({ context }, String(message));
  }
}
