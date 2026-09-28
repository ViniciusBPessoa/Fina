/**
 * UC-123 a UC-125: o consumer que transforma evento em aviso.
 *
 * Assina TUDO (`fina.>`) em vez de listar subjects, e decide no `planNotification`
 * o que vira aviso. O motivo é a manutenção: com uma lista de filtros, cada
 * evento novo exigiria lembrar de dois lugares — o mapa de mensagens e a
 * assinatura — e esquecer o segundo produz um bug silencioso, do tipo "por que
 * essa notificação não chega".
 *
 * O preço é receber eventos que não interessam; o `planNotification` devolve
 * `null` para eles e o custo é uma comparação de string.
 *
 * O e-mail sai DEPOIS do commit. Enviar dentro da transação faria um rollback
 * deixar para trás um e-mail já entregue, falando de algo que não aconteceu.
 */

import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import {
  SYSTEM_ACTOR_ID,
  deliverToUser,
  deliverToWorkspace,
  processOnce,
  type EmailRecipient,
} from '@fina/core';
import { STREAM_WILDCARD, type EventEnvelope } from '@fina/events';
import { loadEnv } from '../config/env';
import { NatsService } from '../common/nats.service';
import { PrismaService } from '../common/prisma.service';
import { MailerService } from '../mail/mailer.service';
import { planNotification, type NotificationPlan } from './messages';

const CONSUMER_NAME = 'worker-notifications';

@Injectable()
export class NotificationsConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(CONSUMER_NAME);
  private created = 0;
  private mailed = 0;
  private duplicates = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly nats: NatsService,
    private readonly mailer: MailerService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.nats.bus.subscribeDurable(
      { durable: CONSUMER_NAME, filterSubjects: [STREAM_WILDCARD] },
      (envelope) => this.handle(envelope),
    );
    this.logger.log(`escutando ${STREAM_WILDCARD}`);
  }

  async handle(envelope: EventEnvelope): Promise<void> {
    const plan = planNotification(envelope);
    if (!plan) return;

    const ctx = {
      prisma: this.prisma.client,
      actorId: SYSTEM_ACTOR_ID,
      workspaceId: envelope.workspaceId,
      requestId: envelope.requestId,
    };

    const { processed, result } = await processOnce(
      ctx,
      CONSUMER_NAME,
      envelope.id,
      async (txCtx) => {
        if (plan.audience === 'email') {
          // Nada é gravado: é um e-mail transacional para um endereço, que
          // pode não ter usuário nenhum atrás (o convite, UC-022).
          return {
            created: 0,
            emails: plan.to ? [{ userId: '', ...plan.to }] : [],
          };
        }

        if (plan.audience === 'user') {
          // `plan.userId` tem precedência: no evento publicado pelo worker, o
          // `userId` do envelope é o do sistema, não o do destinatário.
          const recipient = plan.userId ?? envelope.userId;
          if (!recipient) return { created: 0, emails: [] };
          return deliverToUser(
            txCtx,
            recipient,
            { type: plan.type, title: plan.title, body: plan.body, data: plan.data },
            envelope.workspaceId ?? null,
          );
        }

        if (!envelope.workspaceId) return { created: 0, emails: [] };
        return deliverToWorkspace(
          txCtx,
          envelope.workspaceId,
          { type: plan.type, title: plan.title, body: plan.body, data: plan.data },
          { excludeUserId: plan.excludeActor ? (envelope.userId ?? undefined) : undefined },
        );
      },
    );

    if (!processed) {
      this.duplicates += 1;
      this.logger.debug(`evento ${envelope.id} já virou aviso antes; ack e segue`);
      return;
    }

    this.created += result?.created ?? 0;
    await this.sendEmails(plan, result?.emails ?? []);
  }

  private async sendEmails(plan: NotificationPlan, recipients: EmailRecipient[]): Promise<void> {
    if (recipients.length === 0 || !this.mailer.enabled) return;

    const appUrl = loadEnv().APP_URL;
    const link = plan.link ? `\n\n${appUrl}${plan.link}` : '';

    const sent = await this.mailer.sendMany(
      recipients.map((r) => ({
        to: r.email,
        subject: plan.title,
        text: `${plan.body}${link}\n\n— Fina`,
      })),
    );
    this.mailed += sent;
  }

  get stats(): { created: number; mailed: number; duplicates: number } {
    return { created: this.created, mailed: this.mailed, duplicates: this.duplicates };
  }
}
