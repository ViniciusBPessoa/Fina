import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Ctx } from '@fina/core';
import type { AuthenticatedRequest, RequestUser } from './auth.guard';

/** O usuário autenticado, já validado pelo JwtAuthGuard. */
export const CurrentUser = createParamDecorator(
  (_d: unknown, ctx: ExecutionContext): RequestUser => {
    return ctx.switchToHttp().getRequest<AuthenticatedRequest>().user!;
  },
);

/** O papel do usuário no workspace da rota, resolvido pelo WorkspaceMemberGuard. */
export const CurrentRole = createParamDecorator((_d: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<AuthenticatedRequest>().workspaceRole;
});

/**
 * O `Ctx` que todo caso de uso recebe (§4.6), montado a partir do request.
 *
 * Existir este decorator é o que mantém os controllers com três linhas: eles
 * não montam contexto à mão nem esquecem o `requestId`.
 */
export const UseCaseCtx = createParamDecorator(
  (_d: unknown, executionContext: ExecutionContext): Omit<Ctx, 'prisma'> => {
    const request = executionContext.switchToHttp().getRequest<AuthenticatedRequest>();
    return {
      actorId: request.user?.id ?? '',
      workspaceId: typeof request.params?.wsId === 'string' ? request.params.wsId : undefined,
      requestId: request.requestId,
    };
  },
);
