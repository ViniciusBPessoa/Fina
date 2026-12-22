/**
 * "86,40 no Hortifruti, no cartão" — a frase que a pessoa escreve vira um
 * lançamento pré-preenchido.
 *
 * É o irmão de `parseNotification`, com a dificuldade trocada: a notificação
 * tem formato de banco e sempre traz o valor em reais; aqui a pessoa escreve do
 * jeito que fala, e "120 mercado" precisa bastar. Por isso o caminho é o
 * inverso: em vez de procurar onde está o nome da loja, tira-se da frase tudo
 * que se reconhece (valor, data, forma de pagamento, conta, verbo), e o que
 * SOBRA é a descrição.
 *
 * O resultado é uma PROPOSTA, com um campo vazio onde a frase não disse. A tela
 * mostra o que entendeu, e nada é gravado sem a pessoa conferir.
 */

import { addDays, addMonths, daysInMonth, type ISODate } from '@fina/utils';

export interface SentenceAccount {
  id: string;
  name: string;
  type: string;
}

export interface SentenceDraft {
  /** `null` enquanto a frase não tem valor. */
  amountCents: number | null;
  type: 'INCOME' | 'EXPENSE' | 'TRANSFER';
  /** Vazia quando a frase só tem o valor. */
  description: string;
  date: ISODate;
  /** A conta que a frase cita pelo nome, ou a do tipo que ela cita. */
  accountId: string | null;
  /** Só em `TRANSFER`: para onde foi. `null` quando a frase não disse. */
  toAccountId?: string | null;
  /** "em 3x". Uma vez quando a frase não diz. */
  installments: number;
}

/**
 * Fim e começo de palavra com acento: `\b` só conhece ASCII, e em "crédito" ele
 * vê uma fronteira no meio da palavra.
 */
const START = '(?<![\\p{L}\\d])';
const END = '(?![\\p{L}\\d])';
const word = (source: string) => new RegExp(`${START}(?:${source})${END}`, 'iu');

const INSTALLMENTS = word('(?:em\\s+)?(\\d{1,2})\\s*(?:x|vezes|parcelas)');
const SLASH_DATE = word(
  '(?:em\\s+|no\\s+dia\\s+|dia\\s+)?(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{4}|\\d{2}))?',
);
const DAY_ONLY = word('(?:no\\s+)?dia\\s+(\\d{1,2})');
const RELATIVE: ReadonlyArray<[RegExp, number]> = [
  [word('anteontem'), -2],
  [word('ontem'), -1],
  [word('hoje'), 0],
];

const NUMBER = '\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:,\\d{1,2})?';
/** Do mais certo para o menos: com R$ ou "reais", com centavos, número solto. */
const AMOUNTS = [
  new RegExp(`R\\$\\s*(${NUMBER})${END}`, 'iu'),
  word(`(${NUMBER})\\s*(?:reais|real|conto|contos|pila)`),
  word('(\\d{1,3}(?:\\.\\d{3})+,\\d{1,2}|\\d+,\\d{1,2})'),
  word(`(${NUMBER})`),
];

const INCOME = word('recebi|receb[ei]do|ganhei|entrou|caiu|sal[aá]rio|estorno|reembolso');
const VERBS = word(
  'gastei|paguei|comprei|recebi|ganhei|entrou|entraram|caiu|foi|foram|transferi|mandei|passei|investi|tirei',
);

/** A forma de pagamento, e o tipo de conta em que ela mexe. */
const CHANNELS: ReadonlyArray<[RegExp, readonly string[]]> = [
  [
    word(
      '(?:n[oa]|com\\s+[oa]?|do|pelo|via)?\\s*(?:cart[aã]o(?:\\s+de\\s+cr[eé]dito)?|cr[eé]dito)',
    ),
    ['CREDIT_CARD'],
  ],
  [word('(?:em|no|com|via)?\\s*(?:dinheiro|esp[eé]cie)'), ['CASH', 'CHECKING']],
  [
    word(
      '(?:n[oa]|com|do|da|pelo|via|por)?\\s*(?:pix|cart[aã]o\\s+de\\s+d[eé]bito|d[eé]bito|conta(?:\\s+corrente)?)',
    ),
    ['CHECKING', 'CASH'],
  ],
];

/**
 * Dinheiro mudando de lugar entre contas da própria pessoa.
 *
 * O verbo sozinho não basta: "transferi 200 pra Maria" é gasto, e "passei 80 no
 * mercado" também. Por isso `needs` diz qual ponta a frase PRECISA citar para
 * ser transferência; as outras pontas saem do costume (`from`, `to`), que é o
 * tipo de conta em que esse verbo mexe.
 */
interface Move {
  verb: RegExp;
  needs?: 'from' | 'to';
  from: readonly string[];
  to: readonly string[];
}
const SPENDABLE = ['CHECKING', 'CASH'] as const;
const MOVES: readonly Move[] = [
  { verb: word('guardei|poupei'), from: SPENDABLE, to: ['SAVINGS', 'INVESTMENT'] },
  { verb: word('saquei'), from: ['CHECKING', 'SAVINGS'], to: ['CASH'] },
  {
    verb: word('investi|apliquei'),
    needs: 'to',
    from: SPENDABLE,
    to: ['INVESTMENT', 'SAVINGS'],
  },
  {
    verb: word('resgatei|tirei|retirei'),
    needs: 'from',
    from: ['SAVINGS', 'INVESTMENT'],
    to: SPENDABLE,
  },
  {
    verb: word('transferi|transfer[eê]ncia|passei|mandei|movi|coloquei|botei|depositei'),
    needs: 'to',
    from: SPENDABLE,
    to: [],
  },
];

/** A conta pelo que ela é, para quem não escreve o nome que cadastrou. */
const KINDS: ReadonlyArray<[string, string]> = [
  ['SAVINGS', 'poupan[cç]a'],
  ['INVESTMENT', 'investimentos?'],
  ['CASH', 'carteira'],
  ['CHECKING', 'conta\\s+corrente|corrente'],
];
const FROM = 'd[oa]|de';
const TO = 'para(?:\\s+[oa])?|pr[oa]|n[oa]|em';

const LEADING = /^(?:[\s,.;:–-]+|(?:n[oa]s?|em|de|d[oa]s?|com|para|pr[oa]|pra|via|e)\s+)+/iu;
const TRAILING = /(?:[\s,.;:–-]+|\s(?:n[oa]s?|em|de|d[oa]s?|com|para|pr[oa]|pra|via|e))+$/iu;

export function parseSentence(
  text: string,
  todayDate: ISODate,
  accounts: readonly SentenceAccount[] = [],
): SentenceDraft {
  let rest = ` ${text.replace(/\s+/g, ' ').trim()} `;

  /** Reconhece, tira da frase e devolve o que casou. */
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const match = pattern.exec(rest);
    // A vírgula no lugar segura as duas pontas separadas: sem ela,
    // "Mercado 50 no pix" e "Mercado no pix 50" juntariam palavras vizinhas.
    if (match)
      rest = `${rest.slice(0, match.index)} , ${rest.slice(match.index + match[0].length)}`;
    return match;
  };

  const move = readMove(rest, take, accounts);
  if (move) {
    const date = takeDate(take, todayDate);
    return {
      amountCents: takeAmount(take),
      type: 'TRANSFER',
      description: describe(rest),
      date,
      ...move,
      installments: 1,
    };
  }

  const type = INCOME.test(rest) ? 'INCOME' : 'EXPENSE';

  // A conta pelo nome vem primeiro: "Cartão Nubank" contém "cartão", e "Conta
  // 2" contém um número que não é o valor.
  const named = [...accounts]
    .sort((a, b) => b.name.length - a.name.length)
    .find((account) => mentions(rest, account.name));
  if (named) take(accountPattern(named.name));

  // Data e parcela saem antes do valor: "dia 12" e "3x" também são números.
  const installments = Number(take(INSTALLMENTS)?.[1] ?? 1);
  const date = takeDate(take, todayDate);

  const amountCents = takeAmount(take);

  // "cartão de débito" tem de ser lido inteiro antes de "cartão".
  const debit = /d[eé]bito/iu.test(rest);
  const channel = (debit ? [CHANNELS[2]!, CHANNELS[1]!] : CHANNELS).find(([p]) => take(p));
  const byChannel = channel?.[1]
    .map((wanted) => accounts.find((account) => account.type === wanted))
    .find(Boolean);

  take(VERBS);

  return {
    amountCents,
    type,
    description: describe(rest),
    date,
    accountId: (named ?? byChannel)?.id ?? null,
    installments: installments >= 2 && installments <= 24 ? installments : 1,
  };
}

type Take = (pattern: RegExp) => RegExpExecArray | null;

function takeAmount(take: Take): number | null {
  for (const pattern of AMOUNTS) {
    const match = take(pattern);
    if (match?.[1]) return toCents(match[1]) || null;
  }
  return null;
}

/** As duas pontas, ou `null` quando a frase não é uma transferência. */
function readMove(
  text: string,
  take: Take,
  accounts: readonly SentenceAccount[],
): { accountId: string | null; toAccountId: string | null } | null {
  const move = MOVES.find(({ verb }) => verb.test(text));
  if (!move) return null;

  // Cartão não é ponta: mandar dinheiro para ele é pagar fatura (UC-065).
  const own = accounts.filter((account) => account.type !== 'CREDIT_CARD');
  const from = findEnd(text, FROM, own);
  const to = findEnd(text, TO, own);
  if (move.needs === 'to' && !to) return null;
  if (move.needs === 'from' && !from) return null;

  const usual = (types: readonly string[], except: string | undefined) =>
    types
      .map((type) => own.find((account) => account.type === type && account.id !== except))
      .find(Boolean);
  const source = from?.account ?? usual(move.from, to?.account.id);
  const target = to?.account ?? usual(move.to, source?.id);

  // Sem carteira cadastrada, o dinheiro sacado saiu do que o app acompanha.
  if (!target && move.to[0] === 'CASH') return null;

  if (from) take(from.pattern);
  if (to) take(to.pattern);
  take(move.verb);
  return {
    accountId: source?.id ?? null,
    toAccountId: target && target.id !== source?.id ? target.id : null,
  };
}

/** A conta que vem depois de "da" ou de "para a": pelo nome, ou pelo que ela é. */
function findEnd(
  text: string,
  prefix: string,
  accounts: readonly SentenceAccount[],
): { account: SentenceAccount; pattern: RegExp } | null {
  const after = (name: string) =>
    word(`(?:${prefix})\\s+(?:minha\\s+|meu\\s+)?(?:conta\\s+)?(?:${name})`);

  const byName = [...accounts]
    .filter((account) => account.name.trim().length >= 3)
    .sort((a, b) => b.name.length - a.name.length)
    .map((account) => ({ account, pattern: after(escape(account.name)) }));
  const byKind = KINDS.flatMap(([type, name]) => {
    const account = accounts.find((candidate) => candidate.type === type);
    return account ? [{ account, pattern: after(name) }] : [];
  });
  return [...byName, ...byKind].find(({ pattern }) => pattern.test(text)) ?? null;
}

/** O dia existe? "45/13" e "31/02" não. */
function isRealDate(iso: string): boolean {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const accountPattern = (name: string) =>
  word(`(?:n[oa]|com\\s+[oa]?|d[oa]|pel[oa]|via)?\\s*(?:conta\\s+|cart[aã]o\\s+)?${escape(name)}`);

/** Nome de uma letra ou duas casaria com qualquer coisa. */
function mentions(text: string, name: string): boolean {
  return (
    name.trim().length >= 3 && plain(text).includes(plain(name)) && accountPattern(name).test(text)
  );
}

function toCents(raw: string): number {
  const [whole = '0', cents = ''] = raw.replace(/\./g, '').split(',');
  return Number(whole) * 100 + Number(cents.padEnd(2, '0'));
}

function takeDate(take: Take, todayDate: ISODate): ISODate {
  for (const [pattern, delta] of RELATIVE) {
    if (take(pattern)) return addDays(todayDate, delta);
  }

  const slash = take(SLASH_DATE);
  if (slash) {
    const [year] = todayDate.split('-') as [string];
    const typed = slash[3];
    const iso = (y: string) => `${y}-${slash[2]!.padStart(2, '0')}-${slash[1]!.padStart(2, '0')}`;
    if (typed) {
      const full = iso(typed.length === 2 ? `20${typed}` : typed);
      return isRealDate(full) ? full : todayDate;
    }
    // Sem o ano, é a vez mais recente: "28/12" escrito em janeiro já passou.
    const here = iso(year);
    if (!isRealDate(here)) return todayDate;
    const before = iso(String(Number(year) - 1));
    return here <= todayDate || !isRealDate(before) ? here : before;
  }

  const day = take(DAY_ONLY);
  if (day) {
    for (const back of [0, -1, -2]) {
      const month = addMonths(`${todayDate.slice(0, 7)}-01`, back).slice(0, 7);
      const iso = `${month}-${day[1]!.padStart(2, '0')}`;
      if (isRealDate(iso) && iso <= todayDate) return iso;
    }
  }
  return todayDate;
}

function describe(rest: string): string {
  const pieces = rest
    .split(',')
    .map((piece) => piece.replace(LEADING, '').replace(TRAILING, '').trim())
    .filter((piece) => /[\p{L}\d]/u.test(piece));
  const joined = pieces.join(', ');
  return (joined.charAt(0).toUpperCase() + joined.slice(1)).slice(0, 120);
}
