/**
 * O barramento NATS: uma fachada fina sobre o cliente, para que ninguém fora
 * deste pacote precise conhecer JetStream.
 *
 * Duas formas de consumir, e a diferença importa (§9.1 e §9.4):
 *
 *  · `subscribeDurable` — JetStream, consumer durável com queue group. É o que
 *    o worker usa: a mensagem sobrevive a restart e é entregue a UMA réplica.
 *  · `subscribeCore` — NATS core, sem persistência. É o que o SSE da API usa:
 *    TODA réplica recebe, e perder evento com o browser desconectado é o
 *    comportamento correto, porque o front refaz as queries ao reconectar.
 */

import {
  AckPolicy,
  DeliverPolicy,
  RetentionPolicy,
  StorageType,
  connect,
  type ConsumerConfig,
  type JetStreamClient,
  type JetStreamManager,
  type NatsConnection,
  type Subscription,
} from 'nats';
import { decodeEnvelope, encodeEnvelope, type EventEnvelope } from './envelope';
import { DLQ_WILDCARD, STREAM_NAME, STREAM_WILDCARD, dlqSubject } from './subjects';

export interface BusOptions {
  servers: string;
  name: string;
  token?: string;
}

export interface DurableOptions {
  /** Nome do consumer durável: `worker-imports`, `worker-notifications`... */
  durable: string;
  /** Subjects que este consumer escuta. */
  filterSubjects: string[];
  /** Tentativas antes de mandar para a DLQ. Default 5 (§9.3). */
  maxDeliver?: number;
}

export type EnvelopeHandler = (envelope: EventEnvelope) => Promise<void>;

const SEVEN_DAYS_NS = 7 * 24 * 60 * 60 * 1_000_000_000;
const ONE_GB = 1024 * 1024 * 1024;

export class EventBus {
  private connection?: NatsConnection;
  private js?: JetStreamClient;
  private jsm?: JetStreamManager;
  private connecting?: Promise<void>;
  private readonly subscriptions: Subscription[] = [];
  private readonly consumeLoops: AbortController[] = [];

  constructor(private readonly options: BusOptions) {}

  /**
   * Conectar é idempotente e reentrante: chamadas simultâneas compartilham a
   * mesma promessa e nenhuma abre uma segunda conexão.
   *
   * Isso não é zelo: o Nest executa os `onModuleInit` do módulo em PARALELO,
   * então o consumer pode começar a assinar antes de o serviço de conexão ter
   * terminado. Em vez de depender da ordem de registro dos providers — que
   * muda quando alguém reordena um array —, quem precisa do barramento espera
   * por ele.
   */
  async connect(): Promise<void> {
    if (this.connection) return;
    this.connecting ??= this.doConnect().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  private async doConnect(): Promise<void> {
    this.connection = await connect({
      servers: this.options.servers,
      name: this.options.name,
      token: this.options.token,
      reconnect: true,
      maxReconnectAttempts: -1,
      reconnectTimeWait: 1000,
    });

    this.js = this.connection.jetstream();
    this.jsm = await this.connection.jetstreamManager();
    await this.ensureStream();
  }

  /**
   * Stream `FINA` com política **Limits** (§9.1): vários consumers leem a mesma
   * mensagem. Com WorkQueue, o primeiro consumer a ler apagaria a mensagem e
   * os outros ficariam mudos — foi um dos erros corrigidos na revisão da v1.
   */
  private async ensureStream(): Promise<void> {
    if (!this.jsm) throw new Error('jetstream manager indisponível');

    const config = {
      name: STREAM_NAME,
      subjects: [STREAM_WILDCARD],
      retention: RetentionPolicy.Limits,
      storage: StorageType.File,
      max_age: SEVEN_DAYS_NS,
      max_bytes: ONE_GB,
    };

    try {
      await this.jsm.streams.add(config);
    } catch {
      // já existe: garante que a configuração é a esperada
      await this.jsm.streams.update(STREAM_NAME, config);
    }
  }

  /** Publica no stream. Só o OutboxRelay chama isto (§9.3). */
  async publish(envelope: EventEnvelope): Promise<void> {
    await this.connect();
    if (!this.js) throw new Error('barramento não conectado');
    await this.js.publish(envelope.subject, encodeEnvelope(envelope), {
      // deduplicação do próprio JetStream, além da nossa em ProcessedEvent
      msgID: envelope.id,
    });
  }

  /**
   * Consumer durável com queue group: com N réplicas do worker, cada mensagem
   * é entregue a uma só.
   *
   * Esgotadas as tentativas, a mensagem vai para `fina.dlq.{durable}` e recebe
   * `term()`, para não ficar girando para sempre. O admin reprocessa depois
   * (UC-133) — e reprocessar é seguro porque o efeito é idempotente.
   */
  async subscribeDurable(options: DurableOptions, handler: EnvelopeHandler): Promise<void> {
    await this.connect();
    if (!this.js || !this.jsm) throw new Error('barramento não conectado');

    const maxDeliver = options.maxDeliver ?? 5;
    const config: Partial<ConsumerConfig> = {
      durable_name: options.durable,
      ack_policy: AckPolicy.Explicit,
      deliver_policy: DeliverPolicy.All,
      filter_subjects: options.filterSubjects,
      max_deliver: maxDeliver,
      ack_wait: 30 * 1_000_000_000,
      backoff: [1, 5, 15, 30].map((s) => s * 1_000_000_000),
    };

    try {
      await this.jsm.consumers.add(STREAM_NAME, config);
    } catch {
      await this.jsm.consumers.update(STREAM_NAME, options.durable, config);
    }

    const consumer = await this.js.consumers.get(STREAM_NAME, options.durable);
    const messages = await consumer.consume();
    const controller = new AbortController();
    this.consumeLoops.push(controller);

    void (async () => {
      for await (const message of messages) {
        if (controller.signal.aborted) break;
        try {
          await handler(decodeEnvelope(message.data));
          message.ack();
        } catch (error) {
          const attempts = message.info.redeliveryCount;
          if (attempts >= maxDeliver) {
            await this.sendToDlq(options.durable, message.data, error);
            message.term();
          } else {
            message.nak();
          }
        }
      }
    })();
  }

  private async sendToDlq(consumer: string, data: Uint8Array, error: unknown): Promise<void> {
    if (!this.js) return;
    const reason = error instanceof Error ? error.message : String(error);
    try {
      const envelope = decodeEnvelope(data);
      await this.js.publish(
        dlqSubject(consumer),
        encodeEnvelope({ ...envelope, data: { reason, original: envelope.data } }),
      );
    } catch {
      // envelope ilegível: manda cru, para o admin conseguir ver o que chegou
      await this.js.publish(dlqSubject(consumer), data);
    }
  }

  /**
   * UC-132 e UC-133: o que o painel de admin precisa saber do barramento.
   *
   * `null` em vez de zero quando o NATS não respondeu — são coisas
   * diferentes, e mostrar "0 mensagens" para um broker fora do ar seria
   * exatamente o contrário do que o painel existe para dizer.
   */
  async health(): Promise<{
    connected: boolean;
    streamMessages: number | null;
    dlqMessages: number | null;
  }> {
    try {
      await this.connect();
      if (!this.jsm) return { connected: false, streamMessages: null, dlqMessages: null };

      const info = await this.jsm.streams.info(STREAM_NAME);
      const dlq = await this.countDlq();

      return {
        connected: this.connection?.isClosed() === false,
        streamMessages: info.state.messages,
        dlqMessages: dlq,
      };
    } catch {
      return { connected: false, streamMessages: null, dlqMessages: null };
    }
  }

  private async countDlq(): Promise<number | null> {
    if (!this.jsm) return null;
    try {
      const info = await this.jsm.streams.info(STREAM_NAME, { subjects_filter: DLQ_WILDCARD });
      const subjects = info.state.subjects ?? {};
      return Object.values(subjects).reduce((total, count) => total + count, 0);
    } catch {
      return null;
    }
  }

  /**
   * UC-133. As mensagens que esgotaram as tentativas, sem consumi-las.
   *
   * Um consumer EFÊMERO com `ack_policy: none`: ele lê e some. Um durável
   * deixaria no servidor um cursor por visita à tela de admin, e a posição
   * avançaria — a segunda visita não veria as mesmas mensagens.
   */
  async readDlq(
    limit = 50,
  ): Promise<Array<{ seq: number; subject: string; envelope: EventEnvelope }>> {
    await this.connect();
    if (!this.js || !this.jsm) return [];

    const found: Array<{ seq: number; subject: string; envelope: EventEnvelope }> = [];

    // Consumer ORDENADO e efêmero: o cliente o cria e destrói sozinho, sem
    // deixar cursor no servidor. Ele começa do início do stream a cada
    // chamada, e é isso que faz a tela de admin mostrar as mesmas mensagens
    // até alguém resolvê-las — um durável avançaria a posição na primeira
    // visita e a segunda viria vazia.
    const consumer = await this.js.consumers.get(STREAM_NAME, {
      filterSubjects: DLQ_WILDCARD,
    });

    const messages = await consumer.fetch({ max_messages: limit, expires: 2000 });
    for await (const message of messages) {
      try {
        found.push({
          seq: message.seq,
          subject: message.subject,
          envelope: decodeEnvelope(message.data),
        });
      } catch {
        // Envelope ilegível também é informação para quem está diagnosticando.
      }
    }

    return found;
  }

  /**
   * Republica uma mensagem da DLQ no subject original (UC-133).
   *
   * **Sem `msgID`**, ao contrário do `publish` normal. A deduplicação do
   * JetStream recusaria silenciosamente um replay feito dentro da janela, e o
   * admin veria "reprocessado" sem que nada tivesse acontecido. Quem garante
   * que o efeito não duplica é o `ProcessedEvent` do consumer, que é a
   * garantia certa: ela vale para sempre, e não por dois minutos.
   */
  async replay(envelope: EventEnvelope): Promise<void> {
    await this.connect();
    if (!this.js) throw new Error('barramento não conectado');
    await this.js.publish(envelope.subject, encodeEnvelope(envelope));
  }

  /**
   * NATS core: sem persistência, toda réplica recebe. É o caminho do SSE (§9.4).
   *
   * Aceita vários subjects porque uma conexão SSE assina o canal do usuário E
   * o de cada workspace dele; devolve UMA função que cancela todos.
   *
   * O cancelamento também TIRA a assinatura de `this.subscriptions`. Sem isso
   * o array crescia para sempre: cada aba aberta somava entradas que nunca
   * saíam, e só `close()` as limparia — o que nunca acontece num processo que
   * fica de pé.
   */
  subscribeCore(
    subjects: string | string[],
    handler: (envelope: EventEnvelope) => void,
  ): () => void {
    if (!this.connection) throw new Error('barramento não conectado');

    const list = Array.isArray(subjects) ? subjects : [subjects];
    const opened = list.map((subject) => this.connection!.subscribe(subject));
    this.subscriptions.push(...opened);

    for (const subscription of opened) {
      void (async () => {
        for await (const message of subscription) {
          try {
            handler(decodeEnvelope(message.data));
          } catch {
            // um evento ilegível não pode derrubar o stream do usuário
          }
        }
      })();
    }

    return () => {
      for (const subscription of opened) {
        subscription.unsubscribe();
        const at = this.subscriptions.indexOf(subscription);
        if (at >= 0) this.subscriptions.splice(at, 1);
      }
    };
  }

  isConnected(): boolean {
    return this.connection !== undefined && !this.connection.isClosed();
  }

  async close(): Promise<void> {
    for (const controller of this.consumeLoops) controller.abort();
    for (const subscription of this.subscriptions) subscription.unsubscribe();
    await this.connection?.drain();
    this.connection = undefined;
    this.js = undefined;
    this.jsm = undefined;
  }
}
