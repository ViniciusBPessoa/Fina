/**
 * Espaço de demonstração: `pnpm demo`, com a API no ar.
 *
 * Cria (ou reaproveita) o usuário `demo@fina.local` / `fina-demo-123` e enche o
 * espaço pessoal dele com seis meses de vida financeira plausível: salário,
 * aluguel, mercado no cartão, assinaturas, uma compra parcelada, faturas
 * pagas, previstos, orçamentos, metas e plano de poupança.
 *
 * Tudo entra pela API HTTP, e não direto no banco, de propósito: é o mesmo
 * caminho de escrita da tela (§4.6), então a demonstração ganha auditoria,
 * outbox, fatura resolvida por data e todas as validações — e nunca mostra um
 * estado que a aplicação de verdade não conseguiria produzir.
 *
 * Rodar duas vezes não duplica nada: se o espaço já tem contas, o script para.
 */

/* eslint-disable no-console -- script de terminal: o console é a interface dele */

import { randomUUID } from 'node:crypto';

const API = process.env.FINA_API_URL ?? 'http://localhost:3001/api/v1';
const EMAIL = 'demo@fina.local';
const PASSWORD = 'fina-demo-123';

// -------------------------------------------------------------- HTTP mínimo

let cookie = '';

async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  if (method === 'POST') headers['idempotency-key'] = randomUUID();

  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const setCookies = res.headers.getSetCookie?.() ?? [];
  if (setCookies.length > 0) {
    const jar = new Map(
      cookie ? cookie.split('; ').map((c) => c.split('=') as [string, string]) : [],
    );
    for (const raw of setCookies) {
      const [pair] = raw.split(';');
      const [name, ...rest] = pair!.split('=');
      jar.set(name!, rest.join('='));
    }
    cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 400)}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// ------------------------------------------------------- aleatório repetível

let seed = 20261105;
function rand(): number {
  // mulberry32: a mesma demonstração toda vez que o script roda
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (min: number, max: number) => Math.round(min + rand() * (max - min));
const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;

// ------------------------------------------------------------------- datas

const today = new Date();
today.setHours(12, 0, 0, 0);
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const monthKey = (d: Date) => iso(d).slice(0, 7);
function addMonths(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(1);
  r.setMonth(r.getMonth() + n);
  return r;
}
function dayOf(month: Date, day: number): Date {
  const r = new Date(month.getFullYear(), month.getMonth(), 1, 12);
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  r.setDate(Math.min(day, last));
  return r;
}
const isPast = (d: Date) => d.getTime() <= today.getTime();

// ------------------------------------------------------------------ tipos

interface Workspace {
  id: string;
  name: string;
}
interface Category {
  id: string;
  name: string;
  type: 'INCOME' | 'EXPENSE';
}
interface Account {
  id: string;
  name: string;
}
interface Invoice {
  id: string;
  status: 'OPEN' | 'CLOSED';
  dueDate: string;
  remainingCents: number;
}

async function main(): Promise<void> {
  // ------------------------------------------------------------ usuário
  try {
    await call('POST', '/auth/login', { email: EMAIL, password: PASSWORD });
    console.log(`entrou como ${EMAIL}`);
  } catch {
    await call('POST', '/auth/register', { name: 'Ana Demo', email: EMAIL, password: PASSWORD });
    console.log(`criou ${EMAIL}`);
  }

  const workspaces = await call<Workspace[]>('GET', '/workspaces');
  const ws = workspaces[0];
  if (!ws) throw new Error('o usuário não tem espaço nenhum');
  const W = `/workspaces/${ws.id}`;

  const existing = await call<Account[]>('GET', `${W}/accounts`);
  if (existing.length > 0) {
    console.log(`o espaço "${ws.name}" já tem contas — nada a fazer.`);
    return;
  }

  await call('PATCH', W, { name: 'Casa da Ana' }).catch(() => undefined);

  const categories = await call<Category[]>('GET', `${W}/categories`);
  const cat = (name: string): string => {
    const found = categories.find((c) => c.name === name);
    if (!found) throw new Error(`categoria "${name}" não existe no catálogo`);
    return found.id;
  };

  // ------------------------------------------------------------- contas
  const start = addMonths(today, -6);
  const startIso = iso(dayOf(start, 1));

  const checking = await call<Account>('POST', `${W}/accounts`, {
    name: 'Nubank conta',
    type: 'CHECKING',
    initialBalanceCents: 4_350_00,
    initialBalanceDate: startIso,
    color: '#40456a',
  });
  const savings = await call<Account>('POST', `${W}/accounts`, {
    name: 'Reserva',
    type: 'SAVINGS',
    initialBalanceCents: 9_200_00,
    initialBalanceDate: startIso,
    color: '#00939b',
  });
  await call<Account>('POST', `${W}/accounts`, {
    name: 'Carteira',
    type: 'CASH',
    initialBalanceCents: 180_00,
    initialBalanceDate: startIso,
  });
  await call<Account>('POST', `${W}/accounts`, {
    name: 'Tesouro Selic',
    type: 'INVESTMENT',
    initialBalanceCents: 14_800_00,
    initialBalanceDate: startIso,
  });
  const card = await call<Account>('POST', `${W}/accounts`, {
    name: 'Cartão Nubank',
    type: 'CREDIT_CARD',
    initialBalanceCents: 0,
    initialBalanceDate: startIso,
    creditCard: { closingDay: 3, dueDay: 10, limitCents: 8_000_00, paymentAccountId: checking.id },
  });
  console.log('contas criadas');

  // -------------------------------------------------------- lançamentos
  type Tx = {
    type: 'INCOME' | 'EXPENSE' | 'TRANSFER';
    date: Date;
    amountCents: number;
    description: string;
    accountId: string;
    toAccountId?: string;
    categoryId?: string;
    status?: 'PENDING' | 'CLEARED';
  };
  const txs: Tx[] = [];
  const add = (tx: Tx) => {
    if (isPast(tx.date)) txs.push(tx);
  };

  for (let m = -6; m <= 0; m++) {
    const month = addMonths(today, m);

    add({
      type: 'INCOME',
      date: dayOf(month, 5),
      amountCents: 7_800_00,
      description: 'Salário',
      accountId: checking.id,
      categoryId: cat('Salário'),
    });
    add({
      type: 'EXPENSE',
      date: dayOf(month, 10),
      amountCents: 2_100_00,
      description: 'Aluguel',
      accountId: checking.id,
      categoryId: cat('Aluguel ou financiamento'),
    });
    add({
      type: 'EXPENSE',
      date: dayOf(month, 10),
      amountCents: 480_00,
      description: 'Condomínio',
      accountId: checking.id,
      categoryId: cat('Condomínio'),
    });
    add({
      type: 'EXPENSE',
      date: dayOf(month, 15),
      amountCents: between(160_00, 270_00),
      description: 'Enel energia',
      accountId: checking.id,
      categoryId: cat('Energia'),
    });
    add({
      type: 'EXPENSE',
      date: dayOf(month, 18),
      amountCents: 119_90,
      description: 'Vivo fibra',
      accountId: checking.id,
      categoryId: cat('Internet e telefone'),
    });
    add({
      type: 'EXPENSE',
      date: dayOf(month, 8),
      amountCents: 412_00,
      description: 'Plano de saúde',
      accountId: checking.id,
      categoryId: cat('Plano de saúde'),
    });
    add({
      type: 'EXPENSE',
      date: dayOf(month, 2),
      amountCents: 99_90,
      description: 'Smart Fit',
      accountId: card.id,
      categoryId: cat('Academia'),
    });
    add({
      type: 'EXPENSE',
      date: dayOf(month, 12),
      amountCents: 55_90,
      description: 'Netflix',
      accountId: card.id,
      categoryId: cat('Assinaturas e streaming'),
    });
    add({
      type: 'EXPENSE',
      date: dayOf(month, 21),
      amountCents: 21_90,
      description: 'Spotify',
      accountId: card.id,
      categoryId: cat('Assinaturas e streaming'),
    });
    add({
      type: 'TRANSFER',
      date: dayOf(month, 6),
      amountCents: 800_00,
      description: 'Guardar para a reserva',
      accountId: checking.id,
      toAccountId: savings.id,
    });

    // mercado toda semana, no cartão
    for (const day of [3, 10, 17, 24]) {
      add({
        type: 'EXPENSE',
        date: dayOf(month, day + between(0, 2)),
        amountCents: between(190_00, 380_00),
        description: pick(['Pão de Açúcar', 'Carrefour', 'Assaí', 'Hortifruti']),
        accountId: card.id,
        categoryId: cat('Supermercado'),
      });
    }
    // o resto do mês
    for (let i = 0; i < 4; i++) {
      add({
        type: 'EXPENSE',
        date: dayOf(month, between(1, 28)),
        amountCents: between(32_00, 89_00),
        description: pick(['iFood', 'Rappi', 'iFood']),
        accountId: card.id,
        categoryId: cat('Delivery'),
      });
    }
    for (let i = 0; i < 5; i++) {
      add({
        type: 'EXPENSE',
        date: dayOf(month, between(1, 28)),
        amountCents: between(14_00, 46_00),
        description: pick(['Uber', '99', 'Uber']),
        accountId: card.id,
        categoryId: cat('Transporte público e aplicativos'),
      });
    }
    for (let i = 0; i < 2; i++) {
      add({
        type: 'EXPENSE',
        date: dayOf(month, between(1, 28)),
        amountCents: between(70_00, 190_00),
        description: pick(['Outback', 'Coco Bambu', 'Bar do Zé', 'Madero']),
        accountId: card.id,
        categoryId: cat('Restaurantes'),
      });
    }
    if (rand() > 0.4) {
      add({
        type: 'EXPENSE',
        date: dayOf(month, between(1, 28)),
        amountCents: between(40_00, 160_00),
        description: pick(['Drogasil', 'Droga Raia']),
        accountId: card.id,
        categoryId: cat('Farmácia'),
      });
    }
    if (rand() > 0.5) {
      add({
        type: 'EXPENSE',
        date: dayOf(month, between(1, 28)),
        amountCents: between(120_00, 420_00),
        description: pick(['Renner', 'Zara', 'C&A']),
        accountId: card.id,
        categoryId: cat('Roupas e calçados'),
      });
    }
    if (m % 2 === 0) {
      add({
        type: 'INCOME',
        date: dayOf(month, 20),
        amountCents: between(900_00, 1_800_00),
        description: 'Freela de design',
        accountId: checking.id,
        categoryId: cat('Renda extra'),
      });
    }
    add({
      type: 'EXPENSE',
      date: dayOf(month, between(1, 28)),
      amountCents: between(60_00, 120_00),
      description: 'Posto Shell',
      accountId: card.id,
      categoryId: cat('Combustível'),
    });
  }

  txs.sort((a, b) => a.date.getTime() - b.date.getTime());
  for (const tx of txs) {
    await call('POST', `${W}/transactions`, {
      type: tx.type,
      status: tx.status ?? 'CLEARED',
      date: iso(tx.date),
      amountCents: tx.amountCents,
      description: tx.description,
      accountId: tx.accountId,
      toAccountId: tx.toAccountId,
      categoryId: tx.categoryId,
    });
  }
  console.log(`${txs.length} lançamentos criados`);

  // compra parcelada, para o cartão ter parcelas futuras na previsão
  await call('POST', `${W}/installments`, {
    totalCents: 5_400_00,
    count: 10,
    date: iso(dayOf(addMonths(today, -3), 14)),
    description: 'Notebook',
    accountId: card.id,
    categoryId: cat('Eletrônicos'),
  });

  // ---------------------------------------------------------- faturas
  const { invoices } = await call<{ invoices: Invoice[] }>(
    'GET',
    `${W}/credit-cards/${card.id}/invoices?limit=12`,
  );
  let paid = 0;
  for (const invoice of invoices.sort((a, b) => a.dueDate.localeCompare(b.dueDate))) {
    const due = new Date(`${invoice.dueDate}T12:00:00`);
    // Pelo vencimento, e não pelo `status`: quem marca a fatura como fechada é
    // o cron do worker, e a demonstração pode rodar sem ele.
    if (invoice.remainingCents > 0 && isPast(due)) {
      await call('POST', `/workspaces/${ws.id}/invoices/${invoice.id}/pay`, {
        amountCents: invoice.remainingCents,
        date: iso(due),
        accountId: checking.id,
      });
      paid++;
    }
  }
  console.log(`${paid} faturas pagas`);

  // ---------------------------------------------------------- previstos
  const firstOfMonth = iso(dayOf(today, 1));
  const planned = [
    {
      name: 'Salário',
      type: 'INCOME',
      categoryId: cat('Salário'),
      dayOfMonth: 5,
      amountCents: 7_800_00,
    },
    {
      name: 'Aluguel',
      type: 'EXPENSE',
      categoryId: cat('Aluguel ou financiamento'),
      dayOfMonth: 10,
      amountCents: 2_100_00,
    },
    {
      name: 'Condomínio',
      type: 'EXPENSE',
      categoryId: cat('Condomínio'),
      dayOfMonth: 10,
      amountCents: 480_00,
    },
    {
      name: 'Plano de saúde',
      type: 'EXPENSE',
      categoryId: cat('Plano de saúde'),
      dayOfMonth: 8,
      amountCents: 412_00,
    },
    {
      name: 'Vivo fibra',
      type: 'EXPENSE',
      categoryId: cat('Internet e telefone'),
      dayOfMonth: 18,
      amountCents: 119_90,
    },
    {
      name: 'Energia',
      type: 'EXPENSE',
      categoryId: cat('Energia'),
      dayOfMonth: 15,
      amountMode: 'VARIABLE',
      amountCents: undefined,
      estimateFromLastN: 4,
    },
    {
      name: 'Freela de design',
      type: 'INCOME',
      categoryId: cat('Renda extra'),
      dayOfMonth: 20,
      amountMode: 'RANGE',
      amountCents: 1_200_00,
      minCents: 600_00,
      maxCents: 1_800_00,
      certainty: 'UNCERTAIN',
    },
  ] as const;
  for (const item of planned) {
    await call('POST', `${W}/planned-items`, {
      accountId: checking.id,
      frequency: 'MONTHLY',
      startDate: firstOfMonth,
      amountMode: 'FIXED',
      ...item,
    });
  }
  await call('POST', `${W}/planned-items`, {
    name: 'IPVA',
    type: 'EXPENSE',
    accountId: checking.id,
    categoryId: cat('IPVA, licenciamento e seguro'),
    frequency: 'YEARLY',
    dayOfMonth: 20,
    startDate: `${today.getFullYear() + 1}-01-20`,
    amountMode: 'FIXED',
    amountCents: 1_650_00,
  });
  console.log('previstos criados');

  // --------------------------------------------------------- orçamentos
  await call('PUT', `${W}/budgets`, {
    month: monthKey(today),
    budgets: [
      { categoryId: cat('Supermercado'), limitCents: 1_300_00 },
      { categoryId: cat('Delivery'), limitCents: 250_00 },
      { categoryId: cat('Restaurantes'), limitCents: 300_00 },
      { categoryId: cat('Transporte público e aplicativos'), limitCents: 200_00 },
      { categoryId: cat('Roupas e calçados'), limitCents: 300_00 },
    ],
  });

  // -------------------------------------------------------------- metas
  const reserve = await call<{ id: string }>('POST', `${W}/goals`, {
    name: 'Reserva de emergência',
    targetCents: 30_000_00,
    deadline: iso(addMonths(today, 14)),
    priority: 10,
    accountId: savings.id,
  });
  for (let m = -5; m <= 0; m++) {
    const date = dayOf(addMonths(today, m), 6);
    if (!isPast(date)) continue;
    await call('POST', `${W}/goals/${reserve.id}/contributions`, {
      amountCents: 800_00,
      date: iso(date),
      note: 'Guardado do mês',
    });
  }
  const trip = await call<{ id: string }>('POST', `${W}/goals`, {
    name: 'Viagem para o Japão',
    targetCents: 18_000_00,
    deadline: iso(addMonths(today, 20)),
    priority: 5,
  });
  await call('POST', `${W}/goals/${trip.id}/contributions`, {
    amountCents: 2_500_00,
    date: iso(dayOf(addMonths(today, -2), 15)),
  });

  await call('PUT', `${W}/savings-plan`, {
    mode: 'FIXED',
    amountCents: 1_000_00,
    startMonth: monthKey(today),
  });
  console.log('orçamentos, metas e plano de poupança criados');

  console.log(`\npronto. Entre com ${EMAIL} / ${PASSWORD}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
