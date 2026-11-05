/**
 * Modelos de extrato por banco (etapa 12).
 *
 * O mapeamento de colunas da importação (UC-107) é necessário porque cada
 * banco escreve o CSV de um jeito. Para os formatos conhecidos, o Fina
 * reconhece o arquivo pelo CABEÇALHO e preenche tudo sozinho — inclusive o
 * que a pessoa não teria como adivinhar, como o sinal invertido do extrato de
 * cartão do Nubank. Para os desconhecidos, `guessMapping` faz o melhor
 * palpite pelos nomes das colunas, e a tela mostra o que foi escolhido.
 *
 * Os modelos casam pelo conjunto de colunas, sem diferenciar maiúsculas nem
 * acentos. Um banco que mude o cabeçalho cai no palpite genérico, que ainda
 * acerta a maioria dos casos — e a pessoa confere na prévia.
 */

import type { CsvColumnMapping } from './types';

export interface BankPreset {
  id: string;
  /** Como aparece na tela: "Nubank — fatura do cartão". */
  label: string;
  /** Para qual tipo de conta este extrato vai. */
  accountKind: 'ACCOUNT' | 'CARD';
  /** O que a pessoa precisa saber sobre o que o modelo faz. */
  note?: string;
}

interface PresetDefinition extends BankPreset {
  /** As colunas que TÊM que existir, já normalizadas. */
  requires: string[];
  build: (column: (normalized: string) => string) => CsvColumnMapping;
}

export function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ');
}

const PRESETS: PresetDefinition[] = [
  {
    id: 'nubank-cartao',
    label: 'Nubank — fatura do cartão',
    accountKind: 'CARD',
    note: 'As compras entram como despesa no cartão. O "Pagamento recebido" fica de fora: pagar a fatura é transferência, e ela é lançada em "Pagar fatura".',
    requires: ['date', 'title', 'amount'],
    build: (c) => ({
      date: c('date'),
      description: c('title'),
      amount: c('amount'),
      invertSign: true,
      skipPattern: '^pagamento recebido',
    }),
  },
  {
    id: 'nubank-conta',
    label: 'Nubank — extrato da conta',
    accountKind: 'ACCOUNT',
    requires: ['data', 'valor', 'identificador', 'descricao'],
    build: (c) => ({
      date: c('data'),
      amount: c('valor'),
      description: c('descricao'),
      externalId: c('identificador'),
    }),
  },
  {
    id: 'inter-conta',
    label: 'Inter — extrato da conta',
    accountKind: 'ACCOUNT',
    requires: ['data lancamento', 'descricao', 'valor'],
    build: (c) => ({
      date: c('data lancamento'),
      description: c('descricao'),
      amount: c('valor'),
    }),
  },
  {
    id: 'inter-conta-historico',
    label: 'Inter — extrato da conta',
    accountKind: 'ACCOUNT',
    requires: ['data lancamento', 'historico', 'valor'],
    build: (c) => ({
      date: c('data lancamento'),
      description: c('historico'),
      amount: c('valor'),
    }),
  },
];

export interface DetectedFormat {
  /** O banco reconhecido, ou `null` quando o mapeamento é um palpite. */
  preset: BankPreset | null;
  mapping: CsvColumnMapping;
}

export function detectBankFormat(headers: readonly string[]): DetectedFormat {
  const byNormalized = new Map(headers.map((h) => [normalizeHeader(h), h]));
  const column = (normalized: string) => byNormalized.get(normalized) ?? '';

  for (const preset of PRESETS) {
    if (preset.requires.every((name) => byNormalized.has(name))) {
      const { requires: _requires, build, ...info } = preset;
      return { preset: info, mapping: build(column) };
    }
  }
  return { preset: null, mapping: guessMapping(headers) };
}

const GUESSES = {
  date: ['data lancamento', 'data', 'date', 'dt', 'data movimento', 'data da transacao'],
  description: [
    'descricao',
    'historico',
    'description',
    'title',
    'titulo',
    'lancamento',
    'memo',
    'estabelecimento',
  ],
  amount: ['valor', 'amount', 'vlr', 'montante', 'valor (r$)', 'valor r$'],
  credit: ['entrada', 'entradas', 'credito', 'creditos', 'entrada (r$)', 'credito (r$)'],
  debit: ['saida', 'saidas', 'debito', 'debitos', 'saida (r$)', 'debito (r$)'],
  externalId: ['identificador', 'id', 'documento', 'numero do documento', 'n documento'],
} as const;

/**
 * O palpite genérico: primeiro o nome exato, depois o nome que COMEÇA com a
 * palavra ("Valor (R$)"), e só então o que a contém. Extratos com entrada e
 * saída em colunas separadas são reconhecidos por essas colunas.
 */
export function guessMapping(headers: readonly string[]): CsvColumnMapping {
  const normalized = headers.map(normalizeHeader);

  const find = (candidates: readonly string[], exclude: readonly string[] = []): string => {
    const usable = (i: number) => !exclude.includes(headers[i]!);
    for (const strategy of [
      (h: string, c: string) => h === c,
      (h: string, c: string) => h.startsWith(c),
      (h: string, c: string) => h.includes(c),
    ]) {
      for (const candidate of candidates) {
        const at = normalized.findIndex((h, i) => usable(i) && strategy(h, candidate));
        if (at >= 0) return headers[at]!;
      }
    }
    return '';
  };

  const date = find(GUESSES.date);
  const description = find(GUESSES.description, [date]);
  const credit = find(GUESSES.credit, [date, description]);
  const debit = find(GUESSES.debit, [date, description, credit]);
  // "Saldo" não é valor de lançamento: nunca vira a coluna de valor.
  const balances = headers.filter((h) => normalizeHeader(h).startsWith('saldo'));
  const amount = credit && debit ? '' : find(GUESSES.amount, [date, description, ...balances]);
  const externalId = find(GUESSES.externalId, [date, description, amount, credit, debit]);

  return {
    date,
    description,
    amount,
    ...(credit && debit ? { credit, debit } : {}),
    ...(externalId ? { externalId } : {}),
  };
}
