/**
 * `node --require relogio.cjs` faz o processo começar em FINA_AGORA.
 *
 * O relógio anda a partir dali, e não fica parado: sessão, fila e cron precisam
 * que o tempo passe. Vale só para o processo que o carregou.
 */
const start = Date.parse(process.env.FINA_AGORA ?? '');
if (Number.isNaN(start)) throw new Error('FINA_AGORA precisa ser uma data ISO');

const RealDate = Date;
const offset = start - RealDate.now();

globalThis.Date = class extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(RealDate.now() + offset);
    else super(...args);
  }
  static now() {
    return RealDate.now() + offset;
  }
};
