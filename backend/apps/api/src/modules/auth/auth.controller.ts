/**
 * UC-001 a UC-010: registro, login, renovação, logout e recuperação de senha.
 *
 * Repare no que os métodos deste controller fazem: autorizam, validam, chamam
 * o caso de uso e mexem no cookie. Nenhuma regra de negócio (§4.5) — inclusive
 * a decisão de "primeiro usuário vira admin" está no `core`, onde ela roda
 * dentro da mesma transação do registro.
 */

import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  type ForgotPasswordInput,
  type LoginInput,
  type Me,
  type RegisterInput,
  type ResetPasswordInput,
} from '@fina/contracts';
import {
  authenticate,
  getMe,
  issueSession,
  registerUser,
  requestPasswordReset,
  resetPassword,
  revokeSessionByToken,
  rotateSession,
  touchSession,
} from '@fina/core';
import { AppSettingsService } from '../../common/app-settings.service';
import { Public, type AuthenticatedRequest } from '../../common/auth.guard';
import { CurrentUser, UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { REFRESH_COOKIE, TokensService } from '../../common/tokens.service';
import { zodBody } from '../../common/zod-validation.pipe';
import type { RequestUser } from '../../common/auth.guard';
import type { Ctx } from '@fina/core';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensService,
    private readonly settings: AppSettingsService,
  ) {}

  @Public()
  @Post('register')
  @HttpCode(201)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Cria a conta e o workspace pessoal (UC-001)' })
  async register(
    @Body(zodBody(registerSchema)) body: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ) {
    const result = await registerUser({ ...ctx, prisma: this.prisma.client }, body, {
      allowRegistration: this.settings.registrationOpen,
    });

    // Já entra logado: pedir para fazer login logo depois de criar a conta é
    // uma etapa sem propósito.
    await this.startSession(res, req, {
      id: result.userId,
      email: result.email,
      role: result.isFirstUser ? 'ADMIN' : 'USER',
    });

    return { userId: result.userId, workspaceId: result.workspaceId };
  }

  /**
   * UC-003. O limite é por IP **e** por e-mail (§13): só por IP, um atacante
   * atrás de várias saídas tentaria a mesma conta à vontade; só por e-mail,
   * varreria muitas contas de um IP só.
   */
  @Public()
  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Entra e abre uma sessão (UC-003)' })
  async login(
    @Body(zodBody(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await authenticate(this.prisma.client, body.email, body.password);
    await this.startSession(res, req, user);
    return { userId: user.id };
  }

  /** UC-004 + UC-005. */
  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ) {
    const refreshToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!refreshToken) {
      this.tokens.clearAuthCookies(res);
      res.status(401);
      return { message: 'Sessão não encontrada' };
    }

    try {
      const rotated = await rotateSession(
        { ...ctx, prisma: this.prisma.client },
        refreshToken,
        { userAgent: req.headers['user-agent'], ip: req.ip },
        this.tokens.refreshTtlDays,
      );

      const access = this.tokens.sign({
        sub: rotated.user.id,
        email: rotated.user.email,
        role: rotated.user.role,
        sid: rotated.sessionId,
      });
      this.tokens.setAuthCookies(res, access, rotated.refreshToken, rotated.expiresAt);

      return { userId: rotated.user.id };
    } catch (error) {
      // Sessão inválida: limpa os cookies para o browser parar de tentar
      this.tokens.clearAuthCookies(res);
      throw error;
    }
  }

  /** UC-006. */
  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const refreshToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (refreshToken) await revokeSessionByToken(this.prisma.client, refreshToken);
    this.tokens.clearAuthCookies(res);
  }

  /**
   * UC-009. Responde 204 exista ou não a conta.
   *
   * Um 404 aqui transformaria o endpoint num verificador de cadastro: bastaria
   * testar e-mails para descobrir quem usa o sistema (§13).
   */
  @Public()
  @Post('forgot-password')
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async forgotPassword(
    @Body(zodBody(forgotPasswordSchema)) body: ForgotPasswordInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await requestPasswordReset({ ...ctx, prisma: this.prisma.client }, body.email);
  }

  /** UC-010. */
  @Public()
  @Post('reset-password')
  @HttpCode(204)
  async resetPassword(
    @Body(zodBody(resetPasswordSchema)) body: ResetPasswordInput,
    @Res({ passthrough: true }) res: Response,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await resetPassword({ ...ctx, prisma: this.prisma.client }, body.token, body.password);
    // Todas as sessões caíram, inclusive a deste browser
    this.tokens.clearAuthCookies(res);
  }

  @Get('me')
  @ApiOperation({ summary: 'O usuário e os espaços onde ele pode entrar' })
  async me(@CurrentUser() user: RequestUser): Promise<Me> {
    return getMe(this.prisma.client, user.id) as Promise<Me>;
  }

  /** Emite access + refresh e grava os cookies. */
  private async startSession(
    res: Response,
    req: Request,
    user: { id: string; email: string; role: 'ADMIN' | 'USER' },
  ): Promise<void> {
    const session = await issueSession(
      this.prisma.client,
      user.id,
      { userAgent: req.headers['user-agent'], ip: req.ip },
      this.tokens.refreshTtlDays,
    );

    const access = this.tokens.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
      sid: session.sessionId,
    });
    this.tokens.setAuthCookies(res, access, session.refreshToken, session.expiresAt);
    await touchSession(this.prisma.client, session.refreshToken);
  }
}

/** Reexport para o módulo, que precisa do tipo no provider. */
export type { AuthenticatedRequest };
