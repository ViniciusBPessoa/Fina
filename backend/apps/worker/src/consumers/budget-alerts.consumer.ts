/**
 * UC-099 — o aviso de orçamento estourando.
 *
 * Reage a `transaction.created/updated/deleted`, recalcula os orçamentos do
 * mês e publica `budget.threshold_reached` só quando um limiar é cruzado pela
 * PRIMEIRA vez naquele mês.
 *
 * **Vinte compras depois dos 80% geram um aviso, não vinte.** Quem garante não
 * é um `if` aqui: é a chave primária `(budgetId, threshold)` de `BudgetAlert`,
 * gravada na mesma transação que publica. Um controle em memória não
 * sobreviveria ao restart nem seria compartilhado entre réplicas.
 *
 * **Serializado por workspace** (§9.3): o queue group do JetStream já entrega
 * cada mensagem a uma réplica só, e o `processOnce` fecha o resto. Duas
 * transações simultâneas do mesmo workspace disputam a linha de `BudgetAlert`
 * e a segunda perde — que é exatamente o desejado.
 */

import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { SYSTEM_ACTOR_ID, evaluateBudgetAlerts, ownerOf, processOnce } from '@fina/core';
import {
  TransactionCreated,
  TransactionDeleted,
  TransactionUpdated,
  filterOf,
  type EventEnvelope,
} from '@fina/events';
import { today } from '@fina/utils';
import { NatsService } from '../common/nats.service';
import { PrismaService } from '../common/prisma.service';

const CONSUMER_NAME = 'worker-budget-alerts';

@Injectable()
export class BudgetAlertsConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(CONSUMER_NAME);
  private published = 0;
  private evaluated = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly nats: NatsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const subjects = [TransactionCreated, TransactionUpdated, TransactionDeleted].map(filterOf);

    await this.nats.bus.subscribeDurable(
      { durable: CONSUMER_NAME, filterSubjects: subjects },
      (envelope) => this.handle(envelope),
    );
    this.logger.log(`escutando ${subjects.join(', ')}`);
  }

  async handle(envelope: EventEnvelope): Promise<void> {
    if (!envelope.workspaceId) return;
    const workspaceId = envelope.workspaceId;

    // O `monthStartDay` é do DONO do espaço: o recorte do orçamento precisa
    // ser um só para todos os membros, senão duas pessoas veriam o mesmo mês
    // começar em dias diferentes e o alerta dispararia duas vezes.
    const owner = await ownerOf(this.prisma.client, workspaceId);
    if (!owner) return;

    const { processed, result } = await processOnce(
      {
        prisma: this.prisma.client,
        actorId: SYSTEM_ACTOR_ID,
        workspaceId,
        requestId: envelope.requestId,
      },
      CONSUMER_NAME,
      envelope.id,
      async (txCtx) => evaluateBudgetAlerts(txCtx, workspaceId, owner, today()),
    );

    if (!processed) {
      this.logger.debug(`evento ${envelope.id} já avaliado; ack e segue`);
      return;
    }

    this.evaluated += 1;
    this.published += result?.published ?? 0;
    if (result && result.published > 0) {
      const n = result.published;
      this.logger.log(`${n} ${n === 1 ? 'orçamento cruzou' : 'orçamentos cruzaram'} um limiar`);
    }
  }

  get stats(): { evaluated: number; published: number } {
    return { evaluated: this.evaluated, published: this.published };
  }
}
