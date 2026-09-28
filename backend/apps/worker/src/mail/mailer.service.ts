/**
 * UC-125 — o e-mail.
 *
 * A regra que define este arquivo: **sem SMTP o sistema funciona igual, só não
 * manda e-mail.** Não é degradação silenciosa por preguiça; é o modo de uso
 * previsto (§12). Quem roda o Fina em casa não configura servidor de e-mail, e
 * exigir um faria a aplicação não subir por causa de um canal opcional.
 *
 * Por isso: a ausência de `SMTP_HOST` é um estado normal, logado uma vez na
 * inicialização; e uma falha de envio NUNCA propaga para quem chamou — a
 * notificação no sino já foi gravada e comitada, e derrubar o consumer por
 * causa do e-mail faria a mensagem ser reentregue e reprocessada à toa.
 */

import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { loadEnv } from '../config/env';

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
}

@Injectable()
export class MailerService implements OnApplicationBootstrap {
  private readonly logger = new Logger('mailer');
  private transporter?: Transporter;
  private sent = 0;
  private failed = 0;

  onApplicationBootstrap(): void {
    const env = loadEnv();
    if (!env.SMTP_HOST) {
      this.logger.log('sem SMTP configurado: o sistema roda normalmente, só não manda e-mail');
      return;
    }

    this.transporter = createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      // Mailpit e a maioria dos SMTP locais não têm TLS. Em produção a porta
      // 465 liga o `secure` sozinha, que é a convenção do Nodemailer.
      secure: env.SMTP_PORT === 465,
      ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } } : {}),
    });

    this.logger.log(`SMTP em ${env.SMTP_HOST}:${env.SMTP_PORT}`);
  }

  get enabled(): boolean {
    return this.transporter !== undefined;
  }

  /**
   * Envia, e engole o erro de propósito.
   *
   * Devolve `true` só quando saiu. Quem chama usa isso para contar, nunca para
   * decidir se o efeito principal valeu: o efeito já está no banco.
   */
  async send(mail: OutgoingMail): Promise<boolean> {
    if (!this.transporter) return false;

    try {
      await this.transporter.sendMail({ from: loadEnv().SMTP_FROM, ...mail });
      this.sent += 1;
      return true;
    } catch (error) {
      this.failed += 1;
      this.logger.warn(
        `não consegui enviar para ${mail.to}: ${error instanceof Error ? error.message : error}`,
      );
      return false;
    }
  }

  async sendMany(mails: OutgoingMail[]): Promise<number> {
    let ok = 0;
    for (const mail of mails) {
      if (await this.send(mail)) ok += 1;
    }
    return ok;
  }

  get stats(): { sent: number; failed: number; enabled: boolean } {
    return { sent: this.sent, failed: this.failed, enabled: this.enabled };
  }
}
