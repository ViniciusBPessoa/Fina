/**
 * O mapa de evento para aviso (etapa 6).
 *
 * O teste que importa mais aqui é o do `automatic`: confirmar um previsto na
 * tela e o cron confirmar sozinho publicam o MESMO evento, e só o segundo pode
 * virar notificação. Errar isso não quebra nada visivelmente — só enche o sino
 * de avisos sobre o que a pessoa acabou de fazer, até ela parar de olhar.
 */

import { describe, expect, it } from 'vitest';
import { createEnvelope, type EventEnvelope } from '@fina/events';
import { planNotification, shortSubject } from './messages';

const WS = '01a0e3c1-b1a8-7949-9c7e-08640d1a7dd2';
const USER = '01a0e3c1-b175-7777-a073-69f6ee4a93e4';

function envelope(subject: string, data: unknown): EventEnvelope {
  return createEnvelope(subject, data, { workspaceId: WS, userId: USER });
}

describe('shortSubject', () => {
  it('tira o prefixo de workspace', () => {
    expect(shortSubject(`fina.ws.${WS}.goal.completed`)).toBe('goal.completed');
  });

  it('tira o prefixo de usuário', () => {
    expect(shortSubject(`fina.user.${USER}.user.registered`)).toBe('user.registered');
  });

  it('tira o prefixo de sistema, que tem um segmento a menos', () => {
    expect(shortSubject('fina.sys.ping')).toBe('ping');
  });
});

describe('planNotification — a regra do automatic (§9.2)', () => {
  const confirmado = (automatic: boolean) =>
    envelope(`fina.ws.${WS}.planned.occurrence_confirmed`, {
      plannedItemId: '01a0e3c1-0000-7000-8000-000000000001',
      itemName: 'Aluguel',
      occurrenceDate: '2026-03-10',
      transactionId: '01a0e3c1-0000-7000-8000-000000000002',
      amountCents: 180_000,
      plannedAmountCents: 180_000,
      accountId: '01a0e3c1-0000-7000-8000-000000000003',
      categoryId: '01a0e3c1-0000-7000-8000-000000000004',
      month: '2026-03',
      automatic,
    });

  it('confirmação FEITA NA TELA não vira aviso', () => {
    expect(planNotification(confirmado(false))).toBeNull();
  });

  it('confirmação do CRON vira aviso', () => {
    const plan = planNotification(confirmado(true));

    expect(plan).not.toBeNull();
    expect(plan!.type).toBe('PLANNED_AUTO_CONFIRMED');
    expect(plan!.audience).toBe('workspace');
  });

  it('o aviso menciona a diferença quando o valor real fugiu do previsto', () => {
    const diferente = envelope(`fina.ws.${WS}.planned.occurrence_confirmed`, {
      plannedItemId: '01a0e3c1-0000-7000-8000-000000000001',
      itemName: 'Conta de luz',
      occurrenceDate: '2026-03-20',
      transactionId: '01a0e3c1-0000-7000-8000-000000000002',
      amountCents: 25_000,
      plannedAmountCents: 21_000,
      accountId: '01a0e3c1-0000-7000-8000-000000000003',
      categoryId: '01a0e3c1-0000-7000-8000-000000000004',
      month: '2026-03',
      automatic: true,
    });

    expect(planNotification(diferente)!.body).toContain('o previsto era');
  });
});

describe('planNotification — destinatário', () => {
  it('convite vai para um ENDEREÇO, não para o usuário do envelope', () => {
    const plan = planNotification(
      envelope(`fina.ws.${WS}.workspace.invitation_created`, {
        invitationId: '01a0e3c1-0000-7000-8000-000000000005',
        workspaceId: WS,
        workspaceName: 'Casa',
        email: 'convidado@exemplo.com',
        role: 'EDITOR',
        invitedByName: 'Dona do espaço',
        token: 'abc123',
        expiresAt: '2026-04-01T00:00:00.000Z',
      }),
    );

    // O `userId` do envelope é de quem CONVIDOU: tratar como evento de usuário
    // mandaria o convite de volta para quem o enviou.
    expect(plan!.audience).toBe('email');
    expect(plan!.to?.email).toBe('convidado@exemplo.com');
  });

  it('reset de senha também vai por endereço, e carrega o link', () => {
    const plan = planNotification(
      createEnvelope(
        `fina.user.${USER}.user.password_reset_requested`,
        {
          userId: USER,
          email: 'pessoa@exemplo.com',
          name: 'Pessoa',
          token: 'tok-123',
          expiresAt: '2026-04-01T00:00:00.000Z',
        },
        { userId: USER },
      ),
    );

    expect(plan!.audience).toBe('email');
    expect(plan!.link).toBe('/reset-password?token=tok-123');
  });

  it('boas-vindas vai para o usuário do envelope', () => {
    const plan = planNotification(
      createEnvelope(
        `fina.user.${USER}.user.registered`,
        {
          userId: USER,
          email: 'p@exemplo.com',
          name: 'Maria Silva',
          workspaceId: WS,
          isFirstUser: false,
        },
        { userId: USER },
      ),
    );

    expect(plan!.audience).toBe('user');
    expect(plan!.title).toContain('Maria');
  });

  it('meta concluída por AÇÃO HUMANA não avisa quem fez o aporte', () => {
    const plan = planNotification(
      envelope(`fina.ws.${WS}.goal.completed`, {
        goalId: '01a0e3c1-0000-7000-8000-000000000006',
        goalName: 'Viagem',
        targetCents: 800_000,
        accumulatedCents: 800_000,
        contributionId: '01a0e3c1-0000-7000-8000-000000000007',
        automatic: false,
      }),
    );

    expect(plan!.excludeActor).toBe(true);
  });

  it('meta concluída pelo CRON avisa todo mundo', () => {
    const plan = planNotification(
      envelope(`fina.ws.${WS}.goal.completed`, {
        goalId: '01a0e3c1-0000-7000-8000-000000000006',
        goalName: 'Viagem',
        targetCents: 800_000,
        accumulatedCents: 800_000,
        contributionId: '01a0e3c1-0000-7000-8000-000000000007',
        automatic: true,
      }),
    );

    expect(plan!.excludeActor).toBe(false);
  });
});

describe('planNotification — texto', () => {
  it('não diz "1 lançamentos previstos vencem"', () => {
    const um = envelope(`fina.ws.${WS}.planned.occurrence_due`, {
      occurrences: [
        {
          plannedItemId: '01a0e3c1-0000-7000-8000-000000000001',
          itemName: 'Aluguel',
          occurrenceDate: '2026-03-10',
          date: '2026-03-10',
          amountCents: 180_000,
          type: 'EXPENSE',
        },
      ],
    });

    expect(planNotification(um)!.title).toBe('1 lançamento previsto vence hoje');
  });

  it('com mais de um, concorda no plural', () => {
    const dois = envelope(`fina.ws.${WS}.planned.occurrence_due`, {
      occurrences: [1, 2].map((n) => ({
        plannedItemId: `01a0e3c1-0000-7000-8000-00000000000${n}`,
        itemName: `Item ${n}`,
        occurrenceDate: '2026-03-10',
        date: '2026-03-10',
        amountCents: 10_000,
        type: 'EXPENSE' as const,
      })),
    });

    expect(planNotification(dois)!.title).toBe('2 lançamentos previstos vencem hoje');
  });

  it('o mês aparece por extenso, não como 2026-03', () => {
    const plan = planNotification(
      envelope(`fina.ws.${WS}.forecast.negative_balance`, {
        scenario: 'expected',
        month: '2026-03',
        closingBalanceCents: -50_000,
        horizonMonths: 3,
      }),
    );

    expect(plan!.title).toContain('março de 2026');
  });
});

describe('planNotification — o que NÃO vira aviso', () => {
  it('evento sem mapeamento devolve null', () => {
    expect(planNotification(envelope(`fina.ws.${WS}.transaction.created`, {}))).toBeNull();
  });

  it('ping do sistema devolve null', () => {
    expect(
      planNotification(createEnvelope('fina.sys.ping', { origin: 'api', message: 'oi' }, {})),
    ).toBeNull();
  });
});
