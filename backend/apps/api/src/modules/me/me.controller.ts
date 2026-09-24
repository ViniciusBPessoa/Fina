/**
 * UC-007, UC-008, UC-011, UC-012, UC-013 — o que é do próprio usuário.
 *
 * Nenhuma rota daqui leva `:wsId`: são dados da pessoa, não de um espaço.
 */

import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  changePasswordSchema,
  updateNotificationPreferencesSchema,
  updateProfileSchema,
  type ChangePasswordInput,
  type SessionSummary,
  type UpdateProfileInput,
} from '@fina/contracts';
import {
  changePassword,
  listNotificationPreferences,
  listSessions,
  revokeOtherSessions,
  revokeSession,
  updateNotificationPreferences,
  updateProfile,
  type Ctx,
} from '@fina/core';
import type { RequestUser } from '../../common/auth.guard';
import { CurrentUser, UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(private readonly prisma: PrismaService) {}

  /** UC-011. */
  @Patch()
  @HttpCode(204)
  @ApiOperation({ summary: 'Nome, preferências e e-mail (este exige a senha)' })
  async update(
    @CurrentUser() user: RequestUser,
    @Body(zodBody(updateProfileSchema)) body: UpdateProfileInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await updateProfile({ ...ctx, prisma: this.prisma.client }, user.id, body);
  }

  /** UC-012. A sessão atual sobrevive; as outras caem. */
  @Patch('password')
  @HttpCode(204)
  async changePassword(
    @CurrentUser() user: RequestUser,
    @Body(zodBody(changePasswordSchema)) body: ChangePasswordInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await changePassword(
      { ...ctx, prisma: this.prisma.client },
      user.id,
      body.currentPassword,
      body.newPassword,
      user.sessionId,
    );
  }

  /** UC-007. */
  @Get('sessions')
  @ApiOperation({ summary: 'Dispositivos conectados, marcando o atual' })
  async sessions(@CurrentUser() user: RequestUser): Promise<SessionSummary[]> {
    return listSessions(this.prisma.client, user.id, user.sessionId);
  }

  /** UC-008. */
  @Delete('sessions/:id')
  @HttpCode(204)
  async revokeOne(@CurrentUser() user: RequestUser, @Param('id') id: string): Promise<void> {
    await revokeSession(this.prisma.client, user.id, id);
  }

  /** UC-008. Encerra as outras; esta continua. */
  @Delete('sessions')
  @HttpCode(200)
  async revokeOthers(@CurrentUser() user: RequestUser): Promise<{ revoked: number }> {
    const revoked = await revokeOtherSessions(this.prisma.client, user.id, user.sessionId);
    return { revoked };
  }

  /** UC-013. */
  @Get('notification-preferences')
  async preferences(@CurrentUser() user: RequestUser) {
    return listNotificationPreferences(this.prisma.client, user.id);
  }

  @Put('notification-preferences')
  @HttpCode(204)
  async updatePreferences(
    @CurrentUser() user: RequestUser,
    @Body(zodBody(updateNotificationPreferencesSchema))
    body: { preferences: Array<{ type: string; inApp: boolean; email: boolean }> },
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await updateNotificationPreferences(
      { ...ctx, prisma: this.prisma.client },
      user.id,
      body.preferences,
    );
  }
}
