/**
 * UC-106 a UC-116 — o trabalho pesado da importação.
 *
 * Este é o único consumer do sistema cujo evento **manda trabalhar** em vez de
 * avisar. `import.requested` perdido não é um aviso a menos: é um batch preso
 * em `QUEUED` para sempre, com o usuário olhando uma barra que nunca anda. Por
 * isso ele é durável, e por isso o `processOnce` aqui protege contra
 * reprocessar — a segunda entrega duplicaria todas as linhas da revisão.
 *
 * O parse acontece aqui e não na API porque um OFX de 4.000 linhas travaria o
 * event loop da API por segundos, com o upload pendurado (§9.5).
 */

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import {
  SYSTEM_ACTOR_ID,
  importStoragePath,
  processImportBatch,
  processOnce,
  resolveStorageRoot,
  type Ctx,
} from '@fina/core';
import {
  ImportProgress,
  ImportRequested,
  createEnvelope,
  filterOf,
  subjectOf,
  type EventEnvelope,
} from '@fina/events';
import { NatsService } from '../common/nats.service';
import { PrismaService } from '../common/prisma.service';
import { loadEnv } from '../config/env';

const CONSUMER_NAME = 'worker-imports';

@Injectable()
export class ImportsConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(CONSUMER_NAME);
  private readonly uploadRoot = resolveStorageRoot(loadEnv().UPLOAD_DIR);
  private processed = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly nats: NatsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.nats.bus.subscribeDurable(
      { durable: CONSUMER_NAME, filterSubjects: [filterOf(ImportRequested)] },
      (envelope) => this.handle(envelope),
    );
    this.logger.log(`escutando ${filterOf(ImportRequested)}`);
  }

  async handle(envelope: EventEnvelope): Promise<void> {
    if (!envelope.workspaceId) return;

    const data = ImportRequested.schema.parse(envelope.data);
    const ctx: Ctx = {
      prisma: this.prisma.client,
      actorId: SYSTEM_ACTOR_ID,
      workspaceId: envelope.workspaceId,
      requestId: envelope.requestId,
    };

    const { processed } = await processOnce(ctx, CONSUMER_NAME, envelope.id, async () =>
      this.run(ctx, data.importId),
    );

    if (!processed) {
      this.logger.debug(`importação ${data.importId} já processada; ack e segue`);
    }
  }

  /**
   * Ler o arquivo e criar as linhas.
   *
   * O arquivo NÃO é apagado aqui. Ele sobrevive à revisão e sai pelo cron de
   * limpeza depois de 30 dias (§9.7): quem reabre a revisão três dias depois
   * precisa que o original ainda exista para conferir.
   */
  private async run(ctx: Ctx, importId: string): Promise<void> {
    const batch = await importStoragePath(this.prisma.client, importId);
    if (!batch) {
      this.logger.warn(`importação ${importId} não existe mais`);
      return;
    }

    let content: string;
    try {
      content = await readFile(resolve(this.uploadRoot, batch.storagePath), 'utf8');
    } catch {
      // Arquivo sumido é falha de importação, não exceção do consumer:
      // relançar faria a mensagem voltar para sempre até a DLQ.
      await processImportBatch(ctx, importId, '', undefined);
      this.logger.error(`arquivo da importação ${importId} não pôde ser lido`);
      return;
    }

    const result = await processImportBatch(ctx, importId, content, async (done, total) => {
      await this.publishProgress(ctx, importId, done, total);
    });

    this.processed += 1;
    this.logger.log(
      result.status === 'FAILED'
        ? `importação ${importId} falhou: ${result.error}`
        : `importação ${importId} pronta: ${result.rowsTotal} ${
            result.rowsTotal === 1 ? 'linha' : 'linhas'
          }, ${result.rowsDuplicated} já existiam`,
    );
  }

  /**
   * A barra anda por publicação DIRETA, sem passar pelo outbox.
   *
   * O progresso é descartável por natureza: um bloco perdido não muda nada,
   * porque o próximo corrige o número na tela. Gravá-lo no outbox encheria a
   * tabela de eventos com dezenas de linhas por importação que ninguém vai
   * querer reprocessar, e a barra passaria a depender do relay para andar —
   * meio segundo de atraso por bloco numa coisa cuja única função é parecer
   * imediata.
   *
   * Uma falha aqui é engolida: ficar sem barra é ruim, perder a importação
   * inteira porque o NATS piscou é muito pior.
   */
  private async publishProgress(
    ctx: Ctx,
    importId: string,
    processed: number,
    total: number,
  ): Promise<void> {
    try {
      await this.nats.bus.publish(
        createEnvelope(
          subjectOf(ImportProgress, { workspaceId: ctx.workspaceId }),
          { importId, status: 'PARSING' as const, processed, total },
          { workspaceId: ctx.workspaceId, userId: ctx.actorId, requestId: ctx.requestId },
        ),
      );
    } catch (error) {
      this.logger.debug(`progresso não publicado: ${String(error)}`);
    }
  }

  get stats(): { processed: number } {
    return { processed: this.processed };
  }
}
