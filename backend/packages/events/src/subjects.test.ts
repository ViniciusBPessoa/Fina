import { describe, expect, it } from 'vitest';
import {
  SubjectError,
  buildSubject,
  dlqSubject,
  filterForName,
  parseSubject,
  userWildcard,
  workspaceWildcard,
} from './subjects';
import { SysPing, filterOf, subjectOf } from './registry';
import { createEnvelope, decodeEnvelope, encodeEnvelope } from './envelope';

const WS = '0199a1b2-c3d4-7000-8000-000000000001';
const USER = '0199a1b2-c3d4-7000-8000-000000000002';

describe('buildSubject — o prefixo sai do envelope, não da mão (§9.2)', () => {
  it('monta subject de workspace', () => {
    expect(buildSubject('ws', 'transaction.created', { workspaceId: WS })).toBe(
      `fina.ws.${WS}.transaction.created`,
    );
  });

  it('monta subject de usuário', () => {
    expect(buildSubject('user', 'user.registered', { userId: USER })).toBe(
      `fina.user.${USER}.user.registered`,
    );
  });

  it('monta subject de sistema', () => {
    expect(buildSubject('sys', 'ping')).toBe('fina.sys.ping');
  });

  it('recusa evento de workspace sem workspaceId', () => {
    expect(() => buildSubject('ws', 'transaction.created')).toThrow(SubjectError);
  });

  it('recusa evento de usuário sem userId', () => {
    expect(() => buildSubject('user', 'user.registered')).toThrow(SubjectError);
  });
});

describe('parseSubject', () => {
  it('desmonta o que buildSubject montou', () => {
    const subject = buildSubject('ws', 'budget.threshold_reached', { workspaceId: WS });
    expect(parseSubject(subject)).toEqual({
      scope: 'ws',
      workspaceId: WS,
      name: 'budget.threshold_reached',
    });
  });

  it('preserva nomes com ponto', () => {
    expect(parseSubject('fina.sys.outbox.relayed').name).toBe('outbox.relayed');
  });

  it('recusa subject fora do namespace', () => {
    expect(() => parseSubject('outro.ws.1.x')).toThrow(SubjectError);
  });
});

describe('wildcards', () => {
  it('o SSE assina o workspace inteiro e o usuário inteiro (§9.4)', () => {
    expect(workspaceWildcard(WS)).toBe(`fina.ws.${WS}.>`);
    expect(userWildcard(USER)).toBe(`fina.user.${USER}.>`);
  });

  it('o consumer durável filtra por nome em todos os workspaces', () => {
    expect(filterForName('ws', 'transaction.created')).toBe('fina.ws.*.transaction.created');
    expect(filterForName('sys', 'ping')).toBe('fina.sys.ping');
  });

  it('a DLQ é por consumer', () => {
    expect(dlqSubject('worker-imports')).toBe('fina.dlq.worker-imports');
  });
});

describe('registry', () => {
  it('sys.ping resolve subject e filtro', () => {
    expect(subjectOf(SysPing)).toBe('fina.sys.ping');
    expect(filterOf(SysPing)).toBe('fina.sys.ping');
  });

  it('valida o payload do evento', () => {
    expect(() => SysPing.schema.parse({ message: 'oi', origin: 'api' })).not.toThrow();
    expect(() => SysPing.schema.parse({ message: 'oi' })).toThrow();
  });
});

describe('envelope', () => {
  it('ida e volta preserva o conteúdo', () => {
    const envelope = createEnvelope(
      'fina.sys.ping',
      { message: 'oi', origin: 'api' },
      {
        requestId: 'req-1',
      },
    );
    const roundTrip = decodeEnvelope(encodeEnvelope(envelope));
    expect(roundTrip).toEqual(envelope);
  });

  it('gera id v7 e versão 1', () => {
    const envelope = createEnvelope('fina.sys.ping', { message: 'oi', origin: 'api' });
    expect(envelope.version).toBe(1);
    expect(envelope.id[14]).toBe('7');
  });

  it('não inclui chaves opcionais vazias', () => {
    const envelope = createEnvelope('fina.sys.ping', { message: 'oi', origin: 'api' });
    expect('workspaceId' in envelope).toBe(false);
    expect('requestId' in envelope).toBe(false);
  });

  it('recusa envelope malformado na decodificação', () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ id: 'nao-uuid', version: 1 }));
    expect(() => decodeEnvelope(bytes)).toThrow();
  });
});
