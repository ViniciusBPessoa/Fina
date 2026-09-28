/**
 * Os dois guards que protegem toda a aplicação (§10.1).
 *
 *   JwtAuthGuard          — quem é você?
 *   WorkspaceMemberGuard  — você pode mexer NESTE espaço, com ESTE papel?
 *
 * O segundo é a fronteira de isolamento do sistema inteiro: sem ele, conhecer
 * o id de um workspace alheio bastaria para ler as finanças de outra pessoa.
 */

import {
  CanActivate,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { roleAtLeast, type WorkspaceRole } from '@fina/contracts';
import { ForbiddenError, NotFoundError, findMembership } from '@fina/core';
import { PrismaService } from './prisma.service';
import { TokensService, ACCESS_COOKIE } from './tokens.service';
import type { RequestWithContext } from './request-context';

export const IS_PUBLIC = 'isPublic';
/** Marca rotas que não exigem sessão: login, registro, convite por token. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const IS_ADMIN = 'isAdmin';
/**
 * Rota de administração do SISTEMA (§7.17).
 *
 * `ADMIN` é um papel de operação: contas, cadastro e saúde. Ele **não** dá
 * acesso a dado financeiro de workspace nenhum — para ver as finanças de um
 * espaço é preciso ser membro dele, e isso vale para o administrador como
 * vale para qualquer um. Por isso esta marca e a `RequireRole` são coisas
 * separadas, e nenhuma rota carrega as duas.
 */
export const RequireAdmin = () => SetMetadata(IS_ADMIN, true);

export const REQUIRED_ROLE = 'requiredRole';
/** Papel mínimo no workspace. `OWNER > EDITOR > VIEWER` (§7.1). */
export const RequireRole = (role: WorkspaceRole) => SetMetadata(REQUIRED_ROLE, role);

export interface RequestUser {
  id: string;
  email: string;
  role: 'ADMIN' | 'USER';
  /** Sessão que emitiu o token; identifica "este dispositivo" (UC-007). */
  sessionId: string;
}

export interface AuthenticatedRequest extends RequestWithContext {
  user?: RequestUser;
  workspaceRole?: WorkspaceRole;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokensService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = request.cookies?.[ACCESS_COOKIE] as string | undefined;
    if (!token) throw new UnauthorizedException('Sessão não encontrada');

    const payload = this.tokens.verify(token);
    if (!payload) throw new UnauthorizedException('Sessão inválida ou expirada');

    request.user = {
      id: payload.sub,
      email: payload.email,
      role: payload.role,
      sessionId: payload.sid,
    };
    return true;
  }
}

interface CacheEntry {
  role: WorkspaceRole;
  expiresAt: number;
}

@Injectable()
export class WorkspaceMemberGuard implements CanActivate {
  /**
   * Cache de 30 s por (workspace, usuário).
   *
   * Sem ele, toda rota financeira faria uma consulta extra só para confirmar o
   * vínculo. Com ele, remover alguém leva no máximo 30 s para surtir efeito —
   * um intervalo aceitável para uma ação administrativa, e o motivo de o papel
   * não ir no token, onde o atraso seria de 15 minutos.
   */
  private readonly cache = new Map<string, CacheEntry>();
  private static readonly TTL_MS = 30_000;

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    // Express tipa params como `string | string[]`; uma rota `:wsId` nunca
    // produz array, mas o tipo precisa ser estreitado.
    const workspaceId = typeof request.params?.wsId === 'string' ? request.params.wsId : undefined;

    const adminOnly = this.reflector.getAllAndOverride<boolean>(IS_ADMIN, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (adminOnly) {
      if (!request.user) throw new UnauthorizedException('Sessão não encontrada');
      if (request.user.role !== 'ADMIN') {
        throw new ForbiddenError('Esta área é da administração do sistema', 'NOT_ADMIN');
      }
      return true;
    }

    // Rota sem :wsId não é rota de workspace — nada a checar aqui
    if (!workspaceId) return true;
    if (!request.user) throw new UnauthorizedException('Sessão não encontrada');

    const role = await this.resolveRole(workspaceId, request.user.id);

    // 404 e NÃO 403: responder "proibido" confirmaria que este workspace
    // existe, e isso já é informação sobre a vida de outra pessoa (§7.1).
    if (!role) throw new NotFoundError('Workspace');

    const required = this.reflector.getAllAndOverride<WorkspaceRole>(REQUIRED_ROLE, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (required && !roleAtLeast(role, required)) {
      // Aqui 403 é correto: já sabemos que a pessoa enxerga o espaço.
      // A mensagem é a mesma que a UI mostra no tooltip do botão desabilitado.
      throw new ForbiddenError(
        role === 'VIEWER'
          ? 'Seu acesso a este espaço é somente leitura'
          : `Esta ação exige o papel ${required}`,
        'INSUFFICIENT_ROLE',
      );
    }

    request.workspaceRole = role;
    return true;
  }

  private async resolveRole(workspaceId: string, userId: string): Promise<WorkspaceRole | null> {
    const key = `${workspaceId}:${userId}`;
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.role;

    const membership = await findMembership(this.prisma.client, workspaceId, userId);
    if (!membership) {
      this.cache.delete(key);
      return null;
    }

    this.cache.set(key, {
      role: membership.role,
      expiresAt: Date.now() + WorkspaceMemberGuard.TTL_MS,
    });
    return membership.role;
  }

  /** Chamado quando um membro é removido ou tem o papel alterado. */
  invalidate(workspaceId: string, userId?: string): void {
    if (userId) {
      this.cache.delete(`${workspaceId}:${userId}`);
      return;
    }
    for (const key of this.cache.keys()) {
      if (key.startsWith(`${workspaceId}:`)) this.cache.delete(key);
    }
  }
}
