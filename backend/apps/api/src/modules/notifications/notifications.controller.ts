/**
 * UC-123 a UC-125 (§10): o sino e as preferências.
 *
 * Nenhuma rota tem `:wsId`: notificação é do USUÁRIO, não do espaço. Uma
 * pessoa em três workspaces tem um sino só, e é por isso que estas rotas ficam
 * fora do `FinanceModule` e do `WorkspaceMemberGuard`.
 */

import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  listNotificationsQuerySchema,
  updateNotificationPreferencesSchema,
  type ListNotificationsQuery,
  type NotificationsResponse,
  type PreferencesResponse,
  type UnreadCount,
  type UpdateNotificationPreferencesInput,
} from '@fina/contracts';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  resolvedPreferences,
  unreadCount,
  updateNotificationPreferences,
  type Ctx,
} from '@fina/core';
import type { RequestUser } from '../../common/auth.guard';
import { CurrentUser, UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(
    @CurrentUser() user: RequestUser,
    @Query(zodBody(listNotificationsQuerySchema)) query: ListNotificationsQuery,
  ): Promise<NotificationsResponse> {
    return listNotifications(this.prisma.client, user.id, query);
  }

  /**
   * Só o contador, para o sino.
   *
   * Separado da listagem porque o sino aparece em toda tela e a lista só
   * quando alguém abre: buscar as notificações inteiras a cada navegação
   * seria trazer texto que ninguém vai ler.
   */
  @Get('unread-count')
  async unread(@CurrentUser() user: RequestUser): Promise<UnreadCount> {
    return { unreadCount: await unreadCount(this.prisma.client, user.id) };
  }

  /** UC-124. */
  @Post(':id/read')
  @HttpCode(204)
  async read(@CurrentUser() user: RequestUser, @Param('id') id: string): Promise<void> {
    await markNotificationRead(this.prisma.client, user.id, id);
  }

  @Post('read-all')
  @HttpCode(204)
  async readAll(@CurrentUser() user: RequestUser): Promise<void> {
    await markAllNotificationsRead(this.prisma.client, user.id);
  }

  /** As preferências efetivas: o catálogo já mesclado com o que foi mudado. */
  @Get('preferences')
  async preferences(@CurrentUser() user: RequestUser): Promise<PreferencesResponse> {
    return { preferences: await resolvedPreferences(this.prisma.client, user.id) };
  }

  @Put('preferences')
  async savePreferences(
    @CurrentUser() user: RequestUser,
    @Body(zodBody(updateNotificationPreferencesSchema))
    body: UpdateNotificationPreferencesInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<PreferencesResponse> {
    await updateNotificationPreferences(
      { ...ctx, prisma: this.prisma.client },
      user.id,
      body.preferences,
    );
    return { preferences: await resolvedPreferences(this.prisma.client, user.id) };
  }
}
