/**
 * UC-128 a UC-133 — administração do sistema.
 *
 * O critério de aceite da etapa 10 é uma AUSÊNCIA: nenhuma rota deste arquivo
 * devolve dado financeiro de workspace nenhum. `ADMIN` cuida de contas,
 * cadastro e saúde; para ver o dinheiro de um espaço é preciso ser membro
 * dele, e isso vale para o administrador como vale para qualquer um (§7.17).
 *
 * Por isso este controller não injeta nenhum caso de uso financeiro — não é
 * disciplina, é a única forma de a regra se manter quando alguém acrescentar
 * uma rota aqui daqui a seis meses.
 */

import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  setUserActiveSchema,
  updateAdminSettingsSchema,
  type AdminSettings,
  type AdminSystemHealth,
  type AdminUserListResponse,
  type DlqListResponse,
  type DlqReplayResult,
  type ResetLinkResult,
  type SetUserActiveInput,
  type UpdateAdminSettingsInput,
} from '@fina/contracts';
import {
  issueResetLink,
  listUsers,
  readAppSettings,
  setAllowRegistration,
  setUserActive,
  systemHealth,
  type Ctx,
} from '@fina/core';
import { NotFoundError } from '@fina/core';
import { RequireAdmin } from '../../common/auth.guard';
import { AppSettingsService } from '../../common/app-settings.service';
import { UseCaseCtx } from '../../common/current-user.decorator';
import { PrismaService } from '../../common/prisma.service';
import { zodBody } from '../../common/zod-validation.pipe';
import { NatsService } from '../../events/nats.service';
import { loadEnv } from '../../config/env';

@RequireAdmin()
@ApiTags('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly nats: NatsService,
    private readonly settings: AppSettingsService,
  ) {}

  /** UC-128. Sem nenhum dado financeiro. */
  @Get('users')
  @ApiOperation({ summary: 'Usuários do sistema — e-mail, papel, último acesso' })
  async users(): Promise<AdminUserListResponse> {
    return listUsers(this.prisma.client);
  }

  /** UC-129. Desativar revoga as sessões na mesma transação. */
  @Patch('users/:id')
  async setActive(
    @Param('id') id: string,
    @Body(zodBody(setUserActiveSchema)) body: SetUserActiveInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<{ revokedSessions: number }> {
    return setUserActive({ ...ctx, prisma: this.prisma.client }, id, body.isActive);
  }

  /** UC-131. O token em claro aparece aqui e em lugar nenhum mais. */
  @Post('users/:id/reset-link')
  @HttpCode(201)
  @ApiOperation({ summary: 'Gera um link de redefinição para entregar por fora' })
  async resetLink(
    @Param('id') id: string,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<ResetLinkResult> {
    const { token, email } = await issueResetLink({ ...ctx, prisma: this.prisma.client }, id);
    return { token, email, url: `/redefinir-senha?token=${token}` };
  }

  @Get('settings')
  async getSettings(): Promise<AdminSettings> {
    return readAppSettings(this.prisma.client, loadEnv().ALLOW_REGISTRATION);
  }

  /** UC-130. Gravado em tabela: fechar o cadastro sobrevive ao restart. */
  @Patch('settings')
  async updateSettings(
    @Body(zodBody(updateAdminSettingsSchema)) body: UpdateAdminSettingsInput,
    @UseCaseCtx() ctx: Omit<Ctx, 'prisma'>,
  ): Promise<AdminSettings> {
    const result = await setAllowRegistration(
      { ...ctx, prisma: this.prisma.client },
      body.allowRegistration,
    );
    // O cache em memória do processo acompanha, para o registro não precisar
    // ir ao banco a cada tentativa.
    this.settings.setRegistrationOpen(body.allowRegistration);
    return result;
  }

  /** UC-132. */
  @Get('system')
  @ApiOperation({ summary: 'NATS, stream, outbox pendente e última execução de cada cron' })
  async system(): Promise<AdminSystemHealth> {
    const probe = await this.nats.bus.health();
    return systemHealth(this.prisma.client, {
      natsConnected: probe.connected,
      streamMessages: probe.streamMessages,
      dlqMessages: probe.dlqMessages,
    });
  }

  /** UC-133. */
  @Get('dlq')
  async dlq(): Promise<DlqListResponse> {
    const messages = await this.nats.bus.readDlq(50);

    return {
      messages: messages.map((message) => ({
        id: String(message.seq),
        consumer: message.subject.replace('fina.dlq.', ''),
        subject: message.envelope.subject,
        error: (message.envelope.data as { reason?: string } | undefined)?.reason ?? null,
        failedAt: message.envelope.occurredAt,
        eventId: message.envelope.id,
      })),
    };
  }

  /**
   * UC-133. Republica no subject original, com o MESMO `eventId`.
   *
   * É o mesmo id que torna o replay seguro: o `ProcessedEvent` do consumer
   * recusa o que já foi processado, então reprocessar não duplica efeito. Um
   * id novo faria o replay virar um evento novo — e aí duplicaria.
   */
  @Post('dlq/:id/replay')
  @HttpCode(200)
  async replay(@Param('id') id: string): Promise<DlqReplayResult> {
    const messages = await this.nats.bus.readDlq(200);
    const target = messages.find((message) => String(message.seq) === id);
    if (!target) throw new NotFoundError('Mensagem da DLQ');

    const original = (target.envelope.data as { original?: unknown } | undefined)?.original;

    const alreadyProcessed =
      (await this.prisma.client.processedEvent.count({
        where: { eventId: target.envelope.id },
      })) > 0;

    await this.nats.bus.replay({
      ...target.envelope,
      // A DLQ embrulha o payload original junto com o motivo da falha;
      // republicar o embrulho faria o consumer receber `{reason, original}`
      // onde ele espera o payload.
      data: original ?? target.envelope.data,
    });

    return { replayed: true, alreadyProcessed };
  }
}
