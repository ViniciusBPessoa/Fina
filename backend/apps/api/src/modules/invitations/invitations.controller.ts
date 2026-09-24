/**
 * UC-020 e UC-021: a face pública do convite.
 *
 * Estas duas rotas NÃO ficam sob `/workspaces/:wsId` — e não é descuido. São
 * anteriores ao vínculo: quem abre o link ainda não é membro de nada, e pode
 * nem ter conta. O token é a credencial (§10).
 */

import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { InvitationPreview } from '@fina/contracts';
import { acceptInvitation, previewInvitation, type Ctx } from '@fina/core';
import { Public, type RequestUser } from '../../common/auth.guard';
import { CurrentUser, UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';

@ApiTags('invitations')
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly prisma: PrismaService) {}

  /** UC-020. Público: mostra só o necessário para a pessoa decidir. */
  @Public()
  @Get(':token')
  @ApiOperation({ summary: 'O que o convite oferece, sem exigir sessão' })
  async preview(@Param('token') token: string): Promise<InvitationPreview> {
    return previewInvitation(this.prisma.client, token) as Promise<InvitationPreview>;
  }

  /** UC-021. Exige sessão: é preciso saber a QUEM vincular o espaço. */
  @Post(':token/accept')
  @HttpCode(200)
  async accept(
    @Param('token') token: string,
    @CurrentUser() user: RequestUser,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ) {
    return acceptInvitation({ ...ctx, prisma: this.prisma.client }, token, user.id);
  }
}
