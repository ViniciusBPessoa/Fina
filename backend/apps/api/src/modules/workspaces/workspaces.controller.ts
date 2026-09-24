/**
 * UC-014 a UC-019, UC-023 a UC-027.
 *
 * Toda rota daqui para baixo carrega `:wsId`, e é isso que dá ao
 * `WorkspaceMemberGuard` o que checar (§10). A convenção vale para o sistema
 * inteiro: dado financeiro mora sob `/workspaces/:wsId/`.
 */

import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import archiver from 'archiver';
import {
  changeMemberRoleSchema,
  createInvitationSchema,
  createWorkspaceSchema,
  deleteWorkspaceSchema,
  updateWorkspaceSchema,
  type CreateInvitationInput,
  type CreateWorkspaceInput,
  type Invitation,
  type Member,
  type UpdateWorkspaceInput,
  type Workspace,
  type WorkspaceRole,
} from '@fina/contracts';
import {
  cancelInvitation,
  changeMemberRole,
  createWorkspace,
  exportWorkspace,
  getWorkspace,
  inviteMember,
  leaveWorkspace,
  listInvitations,
  listMembers,
  listWorkspaces,
  removeMember,
  softDeleteWorkspace,
  updateWorkspace,
  type Ctx,
} from '@fina/core';
import { RequireRole, WorkspaceMemberGuard, type RequestUser } from '../../common/auth.guard';
import { CurrentUser, UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';

@ApiTags('workspaces')
@Controller('workspaces')
export class WorkspacesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly memberGuard: WorkspaceMemberGuard,
  ) {}

  /** UC-015. */
  @Get()
  @ApiOperation({ summary: 'Os espaços onde sou membro, com o meu papel em cada' })
  async list(@CurrentUser() user: RequestUser): Promise<Workspace[]> {
    return listWorkspaces(this.prisma.client, user.id) as Promise<Workspace[]>;
  }

  /** UC-014. */
  @Post()
  @HttpCode(201)
  async create(
    @CurrentUser() user: RequestUser,
    @Body(zodBody(createWorkspaceSchema)) body: CreateWorkspaceInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<{ id: string }> {
    return createWorkspace({ ...ctx, prisma: this.prisma.client }, user.id, body);
  }

  @Get(':wsId')
  @ApiOperation({ summary: 'Um espaço, com o meu papel nele' })
  async one(@Param('wsId') wsId: string, @CurrentUser() user: RequestUser): Promise<Workspace> {
    return getWorkspace(this.prisma.client, wsId, user.id) as Promise<Workspace>;
  }

  /** UC-016. */
  @Patch(':wsId')
  @RequireRole('OWNER')
  @HttpCode(204)
  @ApiOperation({ summary: 'Renomear ou trocar a moeda (não converte lançamentos)' })
  async update(
    @Param('wsId') wsId: string,
    @Body(zodBody(updateWorkspaceSchema)) body: UpdateWorkspaceInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await updateWorkspace({ ...ctx, prisma: this.prisma.client }, wsId, body);
  }

  /** UC-026. Exige digitar o nome do espaço. */
  @Delete(':wsId')
  @RequireRole('OWNER')
  @HttpCode(204)
  async remove(
    @Param('wsId') wsId: string,
    @Body(zodBody(deleteWorkspaceSchema)) body: { confirmName: string },
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await softDeleteWorkspace({ ...ctx, prisma: this.prisma.client }, wsId, body.confirmName);
    this.memberGuard.invalidate(wsId);
  }

  // ------------------------------------------------------------------ membros

  @Get(':wsId/members')
  async members(@Param('wsId') wsId: string): Promise<Member[]> {
    return listMembers(this.prisma.client, wsId) as Promise<Member[]>;
  }

  /** UC-023. */
  @Patch(':wsId/members/:userId')
  @RequireRole('OWNER')
  @HttpCode(204)
  async changeRole(
    @Param('wsId') wsId: string,
    @Param('userId') userId: string,
    @Body(zodBody(changeMemberRoleSchema)) body: { role: WorkspaceRole },
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await changeMemberRole({ ...ctx, prisma: this.prisma.client }, wsId, userId, body.role);
    // Sem isto, o papel novo levaria até 30 s para valer (cache do guard)
    this.memberGuard.invalidate(wsId, userId);
  }

  /** UC-024. */
  @Delete(':wsId/members/:userId')
  @RequireRole('OWNER')
  @HttpCode(204)
  async removeMember(
    @Param('wsId') wsId: string,
    @Param('userId') userId: string,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await removeMember({ ...ctx, prisma: this.prisma.client }, wsId, userId);
    this.memberGuard.invalidate(wsId, userId);
  }

  /** UC-025. */
  @Post(':wsId/leave')
  @HttpCode(204)
  async leave(
    @Param('wsId') wsId: string,
    @CurrentUser() user: RequestUser,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await leaveWorkspace({ ...ctx, prisma: this.prisma.client }, wsId, user.id);
    this.memberGuard.invalidate(wsId, user.id);
  }

  // ----------------------------------------------------------------- convites

  /** UC-017. Devolve o link pronto, para funcionar mesmo sem SMTP. */
  @Post(':wsId/invitations')
  @RequireRole('OWNER')
  @HttpCode(201)
  async invite(
    @Param('wsId') wsId: string,
    @Body(zodBody(createInvitationSchema)) body: CreateInvitationInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ) {
    const invitation = await inviteMember({ ...ctx, prisma: this.prisma.client }, wsId, body);
    return {
      id: invitation.id,
      expiresAt: invitation.expiresAt.toISOString(),
      // O e-mail chega na etapa 6; até lá, este link é copiado da tela
      inviteUrl: `/invite/${invitation.token}`,
    };
  }

  /** UC-018. */
  @Get(':wsId/invitations')
  @RequireRole('OWNER')
  async invitations(@Param('wsId') wsId: string): Promise<Invitation[]> {
    // A anotação explícita não é decoração: sem ela o TypeScript tentaria
    // nomear o tipo inferido do Prisma, que vive dentro do .pnpm e não é
    // referenciável daqui. É também o que garante que a resposta bate com o
    // contrato que o front consome.
    return listInvitations(this.prisma.client, wsId) as Promise<Invitation[]>;
  }

  /** UC-019. */
  @Delete(':wsId/invitations/:id')
  @RequireRole('OWNER')
  @HttpCode(204)
  async cancelInvite(
    @Param('wsId') wsId: string,
    @Param('id') id: string,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    await cancelInvitation({ ...ctx, prisma: this.prisma.client }, wsId, id);
  }

  // --------------------------------------------------------------- exportação

  /**
   * UC-027. Zip com um JSON por entidade.
   *
   * O `core` monta o conteúdo e a API empacota: é aqui que mora o conhecimento
   * de stream e `Content-Disposition` (§4.3). Os anexos entram na etapa 10.
   */
  @Get(':wsId/export')
  @RequireRole('OWNER')
  async export(
    @Param('wsId') wsId: string,
    @Res() res: Response,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<void> {
    const data = await exportWorkspace({ ...ctx, prisma: this.prisma.client }, wsId);

    const stamp = new Date().toISOString().slice(0, 10);
    const safeName = data.meta.name.replace(/[^\p{L}\p{N}-]+/gu, '-').toLowerCase();

    res.setHeader('content-type', 'application/zip');
    res.setHeader('content-disposition', `attachment; filename="fina-${safeName}-${stamp}.zip"`);

    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.pipe(res);
    archive.append(JSON.stringify(data.meta, null, 2), { name: 'workspace.json' });
    for (const [name, content] of Object.entries(data.files)) {
      archive.append(JSON.stringify(content, null, 2), { name });
    }
    await archive.finalize();
  }
}
