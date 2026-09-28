/**
 * De evento para mensagem (§9.2). Função pura: recebe o envelope, devolve o
 * que o usuário vai ler — ou `null`, quando aquele evento não vira aviso.
 *
 * Duas coisas moram aqui e em nenhum outro lugar:
 *
 *   1. **A regra do `automatic`.** `planned.occurrence_confirmed` chega tanto
 *      de quem clicou "confirmar" na tela quanto do cron. Só o segundo vira
 *      aviso. Avisar alguém de algo que acabou de fazer é ruído, e ruído faz o
 *      sino inteiro ser ignorado.
 *
 *   2. **Quem é o destinatário.** Evento de workspace vai para os membros;
 *      evento de usuário, só para ele. Errar isso vaza dado financeiro de um
 *      espaço para quem não é membro.
 *
 * O texto é curto de propósito: o sino mostra título e corpo inteiros, e um
 * parágrafo ali não caberia.
 */

import type { NotificationType } from '@fina/contracts';
import {
  BudgetThresholdReached,
  ForecastNegativeBalance,
  ForecastSavingsAtRisk,
  GoalCompleted,
  InvitationCreated,
  ImportFailed,
  ImportReadyForReview,
  InvoiceClosed,
  InvoiceDueSoon,
  PasswordResetRequested,
  PlannedOccurrenceConfirmed,
  PlannedOccurrenceDue,
  PlannedOccurrenceOverdue,
  UserRegistered,
  type EventEnvelope,
} from '@fina/events';
import { formatCents } from '@fina/utils';

export interface NotificationPlan {
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown>;
  /**
   * `workspace` avisa os membros; `user`, só o dono do evento; `email` manda
   * para um endereço solto, sem passar por usuário nenhum.
   *
   * O terceiro existe por causa do convite: ele vai para alguém que pode nem
   * ter conta ainda, e o `userId` do envelope é de quem CONVIDOU. Tratar isso
   * como evento de usuário mandaria o convite para a própria pessoa que o
   * enviou.
   */
  audience: 'workspace' | 'user' | 'email';
  /** Só em `audience: 'email'`. */
  to?: { email: string; name: string };
  /**
   * Em `audience: 'user'`, o destinatário quando NÃO é o `userId` do envelope.
   *
   * Existe por causa da importação: quem publica `import.ready_for_review` é o
   * worker, então o `userId` do envelope é o do sistema. Sem isto, o aviso de
   * "extrato pronto para revisar" iria para o ator do sistema — ou seja, para
   * ninguém.
   */
  userId?: string;
  /**
   * Excluir quem causou a ação. `false` no que veio de cron: lá o ator é o
   * sistema e todo mundo precisa saber.
   */
  excludeActor: boolean;
  /** Link relativo que o e-mail e o sino abrem. */
  link?: string;
}

/** `3 itens` · `1 item`, porque "1 itens" salta aos olhos de quem lê. */
function plural(count: number, singular: string, many: string): string {
  return `${count} ${count === 1 ? singular : many}`;
}

const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

/** `2026-03-17` → `17 de março`. O ano fica de fora: o aviso é de agora. */
function dayMonth(date: string): string {
  const index = Number(date.slice(5, 7)) - 1;
  return `${Number(date.slice(8, 10))} de ${MESES[index] ?? ''}`.trim();
}

/** `2026-03` → `março de 2026`. */
function monthName(month: string): string {
  const index = Number(month.slice(5, 7)) - 1;
  return `${MESES[index] ?? month} de ${month.slice(0, 4)}`;
}

/** O subject sem o prefixo de escopo: `fina.ws.<id>.goal.completed` → `goal.completed`. */
export function shortSubject(subject: string): string {
  const parts = subject.split('.');
  // `fina.ws.{id}.` e `fina.user.{id}.` têm 3 segmentos de prefixo; `fina.sys.` tem 2.
  if (parts[1] === 'sys') return parts.slice(2).join('.');
  return parts.slice(3).join('.');
}

export function planNotification(envelope: EventEnvelope): NotificationPlan | null {
  const subject = shortSubject(envelope.subject);

  switch (subject) {
    case UserRegistered.name: {
      const data = UserRegistered.schema.parse(envelope.data);
      return {
        type: 'WELCOME',
        title: `Boas-vindas, ${data.name.split(' ')[0]}`,
        body: 'Sua conta está pronta. Comece cadastrando suas contas e o que entra e sai todo mês.',
        data: {},
        audience: 'user',
        excludeActor: false,
      };
    }

    case PasswordResetRequested.name: {
      const data = PasswordResetRequested.schema.parse(envelope.data);
      return {
        type: 'PASSWORD_RESET',
        title: 'Redefinir sua senha',
        body: 'Use o link para escolher uma senha nova. Ele vale por uma hora e só funciona uma vez.',
        data: { token: data.token },
        audience: 'email',
        to: { email: data.email, name: data.name },
        excludeActor: false,
        link: `/reset-password?token=${data.token}`,
      };
    }

    case InvitationCreated.name: {
      const data = InvitationCreated.schema.parse(envelope.data);
      return {
        type: 'WORKSPACE_INVITATION',
        title: `Convite para ${data.workspaceName}`,
        body: `${data.invitedByName} convidou você para o espaço "${data.workspaceName}".`,
        data: { token: data.token, email: data.email },
        audience: 'email',
        to: { email: data.email, name: data.email },
        excludeActor: false,
        link: `/invite/${data.token}`,
      };
    }

    case PlannedOccurrenceDue.name: {
      const data = PlannedOccurrenceDue.schema.parse(envelope.data);
      const total = data.occurrences.reduce(
        (acc, o) => acc + (o.type === 'EXPENSE' ? o.amountCents : 0),
        0,
      );
      return {
        type: 'PLANNED_DUE',
        title: `${plural(data.occurrences.length, 'lançamento previsto vence', 'lançamentos previstos vencem')} hoje`,
        body:
          data.occurrences
            .slice(0, 3)
            .map((o) => o.itemName)
            .join(', ') + (data.occurrences.length > 3 ? ' e outros' : ''),
        data: { count: data.occurrences.length, totalExpenseCents: total },
        audience: 'workspace',
        excludeActor: false,
        link: '/planejamento',
      };
    }

    case PlannedOccurrenceOverdue.name: {
      const data = PlannedOccurrenceOverdue.schema.parse(envelope.data);
      return {
        type: 'PLANNED_OVERDUE',
        title: `${plural(data.occurrences.length, 'previsto atrasado', 'previstos atrasados')}`,
        body: `Passou da data e ninguém confirmou: ${data.occurrences
          .slice(0, 3)
          .map((o) => o.itemName)
          .join(', ')}.`,
        data: { count: data.occurrences.length },
        audience: 'workspace',
        excludeActor: false,
        link: '/planejamento',
      };
    }

    case PlannedOccurrenceConfirmed.name: {
      const data = PlannedOccurrenceConfirmed.schema.parse(envelope.data);
      // A regra do §9.2: confirmação feita na tela NÃO vira aviso.
      if (!data.automatic) return null;

      const diferenca = data.amountCents - data.plannedAmountCents;
      return {
        type: 'PLANNED_AUTO_CONFIRMED',
        title: `${data.itemName} foi confirmado automaticamente`,
        body:
          diferenca === 0
            ? `Lançamos ${formatCents(data.amountCents)} por você.`
            : `Lançamos ${formatCents(data.amountCents)} por você (o previsto era ${formatCents(data.plannedAmountCents)}).`,
        data: { transactionId: data.transactionId, plannedItemId: data.plannedItemId },
        audience: 'workspace',
        excludeActor: false,
        link: '/transacoes',
      };
    }

    case ForecastNegativeBalance.name: {
      const data = ForecastNegativeBalance.schema.parse(envelope.data);
      return {
        type: 'FORECAST_NEGATIVE_BALANCE',
        title: `Seu saldo fica negativo em ${monthName(data.month)}`,
        body: `Pelo previsto de hoje, o mês fecha em ${formatCents(data.closingBalanceCents)}. Dá tempo de ajustar.`,
        data: { month: data.month, closingBalanceCents: data.closingBalanceCents },
        audience: 'workspace',
        excludeActor: false,
        link: '/previsao',
      };
    }

    case ForecastSavingsAtRisk.name: {
      const data = ForecastSavingsAtRisk.schema.parse(envelope.data);
      return {
        type: 'FORECAST_SAVINGS_AT_RISK',
        title: 'A sobra não cobre o que você quer guardar',
        body: `Em ${monthName(data.month)} faltam ${formatCents(data.shortfallCents)} para fechar o plano de poupança.`,
        data: { month: data.month, shortfallCents: data.shortfallCents },
        audience: 'workspace',
        excludeActor: false,
        link: '/previsao',
      };
    }

    case GoalCompleted.name: {
      const data = GoalCompleted.schema.parse(envelope.data);
      return {
        type: 'GOAL_COMPLETED',
        title: `Meta atingida: ${data.goalName}`,
        body: `Você juntou os ${formatCents(data.targetCents)}.`,
        data: { goalId: data.goalId },
        audience: 'workspace',
        // Quem fez o aporte final acabou de ver a comemoração na tela; só os
        // OUTROS membros precisam ser avisados. No cron ninguém é excluído.
        excludeActor: !data.automatic,
        link: '/metas',
      };
    }

    case BudgetThresholdReached.name: {
      const data = BudgetThresholdReached.schema.parse(envelope.data);
      return {
        type: 'BUDGET_THRESHOLD',
        title:
          data.threshold === 100
            ? `${data.categoryName} estourou o limite`
            : `${data.categoryName} já passou de 80%`,
        body: `${formatCents(data.spentCents)} de ${formatCents(data.limitCents)} em ${monthName(data.month)}.`,
        data: { categoryId: data.categoryId, month: data.month, threshold: data.threshold },
        audience: 'workspace',
        excludeActor: false,
        link: '/orcamentos',
      };
    }

    /**
     * UC-073. O texto muda com a situação porque a notícia é outra.
     *
     * Fatura já quitada quando fecha (quem pagou adiantado) não recebe "vence
     * dia X, pague": recebe a confirmação de que não há nada a fazer. O valor
     * anunciado é o que FALTA pagar, não o total — quem já pagou metade não
     * precisa ser cobrado pelo dobro.
     */
    case InvoiceClosed.name: {
      const data = InvoiceClosed.schema.parse(envelope.data);
      const paid = data.situation === 'PAID';

      return {
        type: 'INVOICE_CLOSED',
        title: `${data.accountName}: fatura de ${monthName(data.referenceMonth)} fechou`,
        body: paid
          ? `${formatCents(data.totalDueCents)}, já paga. Nada a fazer.`
          : `${formatCents(data.remainingCents)} até ${dayMonth(data.dueDate)}.`,
        data: { invoiceId: data.invoiceId, accountId: data.accountId },
        audience: 'workspace',
        excludeActor: false,
        link: `/cartoes/${data.accountId}/faturas/${data.invoiceId}`,
      };
    }

    case InvoiceDueSoon.name: {
      const data = InvoiceDueSoon.schema.parse(envelope.data);

      return {
        type: 'INVOICE_DUE_SOON',
        title: `${data.accountName} vence em ${plural(data.daysUntilDue, 'dia', 'dias')}`,
        body: `${formatCents(data.remainingCents)} até ${dayMonth(data.dueDate)}.`,
        data: { invoiceId: data.invoiceId, accountId: data.accountId, dueDate: data.dueDate },
        audience: 'workspace',
        excludeActor: false,
        link: `/cartoes/${data.accountId}/faturas/${data.invoiceId}`,
      };
    }

    /**
     * A importação avisa SÓ QUEM PEDIU, não o espaço inteiro.
     *
     * "Seu extrato está pronto para revisar" só faz sentido para quem enviou o
     * arquivo: é ele que tem a tela aberta esperando, e é ele que vai revisar.
     * Mandar para os outros membros seria um aviso sobre o qual eles não podem
     * fazer nada.
     */
    case ImportReadyForReview.name: {
      const data = ImportReadyForReview.schema.parse(envelope.data);

      return {
        type: 'IMPORT_READY',
        title: 'Extrato pronto para revisar',
        body:
          data.rowsDuplicated > 0
            ? `${plural(data.rowsTotal, 'lançamento lido', 'lançamentos lidos')}, ${data.rowsDuplicated} já no extrato.`
            : `${plural(data.rowsTotal, 'lançamento lido', 'lançamentos lidos')}. Nada foi gravado ainda.`,
        data: { importId: data.importId, fileName: data.fileName },
        audience: 'user',
        userId: data.requestedById,
        excludeActor: false,
        link: `/importar/${data.importId}`,
      };
    }

    case ImportFailed.name: {
      const data = ImportFailed.schema.parse(envelope.data);

      return {
        type: 'IMPORT_FAILED',
        title: `Não consegui ler ${data.fileName}`,
        // A mensagem do parser vai inteira: "não foi possível ler o arquivo"
        // não diz à pessoa que ela exportou no formato errado.
        body: data.error,
        data: { importId: data.importId },
        audience: 'user',
        userId: data.requestedById,
        excludeActor: false,
        link: '/importar',
      };
    }

    default:
      return null;
  }
}
