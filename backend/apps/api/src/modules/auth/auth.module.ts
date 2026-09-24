import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { MeController } from '../me/me.controller';
import { WorkspacesController } from '../workspaces/workspaces.controller';
import { InvitationsController } from '../invitations/invitations.controller';

/**
 * Identidade e acesso, num módulo só.
 *
 * Os quatro controllers compartilham exatamente as mesmas dependências
 * (Prisma, tokens, configurações) e mudam juntos: separar em quatro módulos
 * seria cerimônia sem ganho. Quando a etapa 3 trouxer o financeiro, ele entra
 * em módulos próprios.
 */
@Module({
  controllers: [AuthController, MeController, WorkspacesController, InvitationsController],
})
export class IdentityModule {}
