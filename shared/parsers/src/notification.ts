/**
 * "Colar notificação" (etapa 12): o texto da notificação do banco vira um
 * lançamento pré-preenchido.
 *
 * Mobills e Organizze leem a notificação do celular sozinhos; o Fina é um app
 * web, sem essa permissão, então a pessoa COPIA o texto e cola. O resto é
 * deste arquivo: achar o valor, a direção (entrou ou saiu), o estabelecimento
 * e a data, nos formatos que os bancos brasileiros usam.
 *
 * Puro e sem dependência, como o resto de `shared/parsers`: o mesmo código
 * pode ser usado pela tela e, um dia, por um endpoint.
 *
 * O resultado é uma PROPOSTA. Ele preenche o formulário e a pessoa confere —
 * nada é gravado a partir daqui sem passar pela tela de lançamento.
 */

import type { ISODate } from '@fina/utils';

export interface NotificationDraft {
  amountCents: number;
  type: 'INCOME' | 'EXPENSE';
  /** O estabelecimento ou a pessoa, já limpo. */
  description: string;
  date: ISODate;
  /** Os quatro últimos dígitos do cartão, quando a notificação traz. */
  cardLast4?: string;
  /** Onde o dinheiro mexeu, quando dá para saber pelo texto. */
  channel: 'CARD' | 'ACCOUNT' | 'UNKNOWN';
}

// Valor: "R$ 1.234,56", "R$54,90", "$ 54,90" (Bradesco) ou o número solto.
const AMOUNT = /(?:R\$|\$)\s*(-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2})/i;
const BARE_AMOUNT = /(\d{1,3}(?:\.\d{3})*,\d{2})/;

const INCOME =
  /\b(recebe(u|ido|ida|mos)|pix recebido|transfer[eê]ncia recebida|dep[oó]sito|cr[eé]dito em conta|estorno|reembolso|devolu[cç][aã]o|caiu na (sua )?conta)\b/i;

const CARD = /\b(cart[aã]o|cr[eé]dito|compra aprovada|final \d{4})\b/i;
const ACCOUNT = /\b(pix|d[eé]bito|transfer[eê]ncia|ted|doc|boleto|conta)\b/i;

/** Onde termina o nome do estabelecimento: o que costuma vir depois dele. */
const MERCHANT_END =
  /\s+(?:para o cart|no (?:seu )?cart|com final|no valor|valor|em \d{1,2}\/\d{1,2}|às|as \d|dia \d|\d{1,2}\/\d{1,2})|[.;\n]|,\s|$/i;

export function parseNotification(text: string, todayDate: ISODate): NotificationDraft | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  const amountMatch = AMOUNT.exec(clean) ?? BARE_AMOUNT.exec(clean);
  if (!amountMatch?.[1]) return null;
  const amountCents = Math.abs(
    Math.round(Number(amountMatch[1].replace(/\./g, '').replace(',', '.')) * 100),
  );
  if (!Number.isFinite(amountCents) || amountCents === 0) return null;

  const type = INCOME.test(clean) ? 'INCOME' : 'EXPENSE';
  const channel = CARD.test(clean) ? 'CARD' : ACCOUNT.test(clean) ? 'ACCOUNT' : 'UNKNOWN';
  const cardLast4 = /final\s*(\d{4})/i.exec(clean)?.[1];

  return {
    amountCents,
    type,
    description: describe(clean, amountMatch.index + amountMatch[0].length, type),
    date: findDate(clean, todayDate),
    ...(cardLast4 ? { cardLast4 } : {}),
    channel: type === 'INCOME' && channel === 'CARD' ? 'CARD' : channel,
  };
}

function describe(text: string, afterAmount: number, type: 'INCOME' | 'EXPENSE'): string {
  const candidates: Array<string | undefined> = [];

  // Itaú: "... final 1234 - IFOOD valor R$ 54,90 ..."
  candidates.push(/final \d{4}\s*-\s*(.+?)\s+valor/i.exec(text)?.[1]);

  const tail = text.slice(afterAmount);
  if (type === 'INCOME') {
    // "Você recebeu R$ 150,00 de FULANO" / "... de FULANO via Pix"
    candidates.push(/\bde\s+(.+?)(?:\s+via\b|$|[.;]|,\s)/i.exec(tail)?.[1]);
    candidates.push(/\bde\s+(.+?)(?:\s+via\b|$|[.;]|,\s)/i.exec(text)?.[1]);
  } else {
    // "R$ 54,90 em IFOOD", "R$ 80,00 para FULANO"
    candidates.push(between(tail, /^\s*(?:aprovad[ao]\s+)?(?:em|no|na|para)\s+/i));
    // "Compra no valor de R$ 54,90 aprovada no cartao final 1234 em IFOOD 05/11"
    candidates.push(between(tail, /\bem\s+(?!\d)/i));
    // "em IFOOD no valor de R$ 54,90" — o nome vem antes do valor
    candidates.push(between(text, /\b(?:em|para)\s+(?!\d)/i));
  }
  // Bradesco: "VALOR DE $ 54,90 IFOOD."
  candidates.push(/^\s*([A-Za-zÀ-ú*][^.;]*?)\s*(?:[.;]|$)/.exec(tail)?.[1]);

  for (const candidate of candidates) {
    const tidy = tidyName(candidate);
    if (tidy) return tidy;
  }
  return type === 'INCOME' ? 'Recebimento' : 'Compra';
}

function between(text: string, start: RegExp): string | undefined {
  const match = start.exec(text);
  if (!match) return undefined;
  const rest = text.slice(match.index + match[0].length);
  const end = MERCHANT_END.exec(rest);
  return end ? rest.slice(0, end.index) : rest;
}

const NOISE =
  /^(seu|sua|o|a|cart[aã]o|conta|cr[eé]dito|d[eé]bito|valor|r\$|compra|aprovad[ao]|pix)$/i;

/** "IFOOD *IFOOD" → "Ifood"; "UBER* TRIP" → "Uber Trip"; "Padaria Real" fica. */
function tidyName(raw: string | undefined): string | null {
  if (!raw) return null;
  let name = raw
    .replace(/\*+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\s,.;:-]+$/, '')
    .trim();
  if (!name || name.length < 2 || /^\d/.test(name) || NOISE.test(name)) return null;
  // "aprovada no cartao final 1111 em ..." pegou o meio da frase, não a loja
  if (/^(?:seu |sua )?(?:cart[aã]o|conta)\b/i.test(name)) return null;
  if (/R\$|\d+,\d{2}/.test(name)) return null;

  // "IFOOD IFOOD" → "IFOOD": o nome repetido pelo adquirente.
  const words = name.split(' ');
  const half = words.length / 2;
  if (words.length % 2 === 0 && words.slice(0, half).join(' ') === words.slice(half).join(' ')) {
    name = words.slice(0, half).join(' ');
  }

  // Tudo em maiúsculas é grito do sistema do banco, não o nome da loja.
  if (name === name.toUpperCase()) {
    name = name
      .toLowerCase()
      .replace(
        /(^|\s)(\p{L})/gu,
        (_, space: string, letter: string) => space + letter.toUpperCase(),
      );
  }
  return name.slice(0, 120);
}

function findDate(text: string, todayDate: ISODate): ISODate {
  const match = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(text);
  if (!match) return todayDate;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const [todayYear, todayMonth] = todayDate.split('-').map(Number) as [number, number];
  if (day < 1 || day > 31 || month < 1 || month > 12) return todayDate;

  let year = match[3] ? Number(match[3].length === 2 ? `20${match[3]}` : match[3]) : todayYear;
  // Notificação de dezembro colada em janeiro: é do ano anterior.
  if (!match[3] && month > todayMonth + 1) year -= 1;

  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return iso > todayDate ? todayDate : (iso as ISODate);
}
