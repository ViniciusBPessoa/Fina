import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { RequestWithContext } from './request-context';

/**
 * `@RequestId()` entrega o id da chamada direto no parâmetro do controller,
 * para que ele siga até o caso de uso, o AuditLog e o envelope do evento.
 */
export const RequestId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest<RequestWithContext>();
    return request.requestId;
  },
);
