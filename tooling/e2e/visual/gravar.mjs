/**
 * Grava as respostas da API que as capturas reproduzem.
 *
 *   pnpm build && pnpm --filter @fina/e2e run visual:gravar
 *
 * Só é preciso rodar quando um contrato da API muda ou uma tela passa a pedir
 * outra coisa. Sobe a pilha descartável de `compose.yml`, roda a API e o worker
 * com o relógio em 17/12/2026, cria três pessoas fictícias, visita cada tela
 * guardando o que a API respondeu, e derruba tudo.
 *
 * Nenhum passo lê o `.env` nem conhece o banco `fina`.
 */

/* eslint-disable no-console -- script de terminal: o console é a interface dele */

import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { NOW, PORT, SCREENS, SIZES, resolve, settle } from './telas.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolvePath(here, '../../..');
const API_PORT = 3195;
const API = `http://127.0.0.1:${API_PORT}/api/v1`;
const WEB = `http://127.0.0.1:${PORT}`;
const uploads = mkdtempSync(join(tmpdir(), 'fina-visual-'));

const clock = join(here, 'relogio.cjs').replaceAll('\\', '/');
const env = {
  // Lista fechada, e não `...process.env`: uma variável do terminal não pode
  // apontar isto para outro banco.
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  APPDATA: process.env.APPDATA,
  LOCALAPPDATA: process.env.LOCALAPPDATA,
  USERPROFILE: process.env.USERPROFILE,
  HOME: process.env.HOME,
  TEMP: process.env.TEMP,
  DATABASE_URL: 'postgresql://visual:visual@127.0.0.1:5533/visual',
  NATS_URL: 'nats://127.0.0.1:4333',
  JWT_SECRET: 'segredo-descartavel-das-capturas-0123456789',
  // A sessão dura a gravação inteira: renovar no meio sujaria as respostas.
  JWT_ACCESS_TTL: '2h',
  COOKIE_SECURE: 'false',
  API_PORT: String(API_PORT),
  WORKER_PORT: '3196',
  UPLOAD_DIR: uploads,
  ALLOW_REGISTRATION: 'true',
  TZ: 'America/Sao_Paulo',
  LOG_LEVEL: 'error',
  NODE_ENV: 'development',
  FINA_AGORA: NOW,
};

const children = [];
const start = (args, cwd) => {
  const child = spawn(process.execPath, args, { cwd, env, stdio: 'inherit' });
  children.push(child);
};
const compose = (...args) =>
  execFileSync('docker', ['compose', '-f', join(here, 'compose.yml'), ...args], {
    stdio: 'inherit',
  });

async function until(what, check) {
  for (let i = 0; i < 240; i++) {
    const value = await Promise.resolve(check()).catch(() => null);
    if (value) return value;
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`${what} não ficou pronto em dois minutos`);
}

// ------------------------------------------------------------------- pessoas

function client(cookie) {
  return async (method, path, body) => {
    const form = body instanceof FormData;
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        cookie,
        'idempotency-key': randomUUID(),
        ...(form ? {} : { 'content-type': 'application/json' }),
      },
      body: form ? body : body && JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    }
    return response.status === 204 ? undefined : response.json();
  };
}

async function enter(path, body) {
  const response = await fetch(`${API}/auth/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  const cookies = response.headers.getSetCookie().map((raw) => raw.split(';')[0]);
  return { cookies, call: client(cookies.join('; ')) };
}

const register = (name, email) => enter('register', { name, email, password: 'fina-demo-123' });

/** O que a demonstração não tem: atraso, pulo, sem estimativa e nome comprido. */
async function enrich(call) {
  const [{ id: ws }] = await call('GET', '/workspaces');
  const W = `/workspaces/${ws}`;
  const { accounts } = await call('GET', `${W}/accounts`);
  const checking = accounts.find((a) => a.type === 'CHECKING');
  const card = accounts.find((a) => a.type === 'CREDIT_CARD');
  const { items } = await call('GET', `${W}/planned-items`);
  const like = items.find((item) => item.name === 'Condomínio');

  const plan = (extra) =>
    call('POST', `${W}/planned-items`, {
      type: 'EXPENSE',
      accountId: checking.id,
      categoryId: like.categoryId,
      frequency: 'MONTHLY',
      startDate: '2026-12-01',
      amountMode: 'FIXED',
      ...extra,
    });

  await plan({
    name: 'Mensalidade da escola de música da Júlia, com o material do semestre',
    dayOfMonth: 14,
    amountCents: 389_90,
  });
  await plan({ name: 'Gás', dayOfMonth: 28, amountMode: 'VARIABLE' });
  const cleaning = await plan({ name: 'Faxina', dayOfMonth: 22, amountCents: 220_00 });
  await call('PUT', `${W}/planned-items/${cleaning.id}/overrides`, {
    entries: [{ occurrenceDate: '2026-12-22', status: 'SKIPPED' }],
  });

  // Só o condomínio e a escola ficam em aberto; o resto já tem lançamento.
  const { occurrences } = await call('GET', `${W}/planned-occurrences/overdue`);
  for (const o of occurrences) {
    const paid = o.likelyTransactions[0];
    if (o.itemName === 'Condomínio' || !paid) continue;
    await call('POST', `${W}/planned-occurrences/link`, {
      plannedItemId: o.plannedItemId,
      date: o.occurrenceDate,
      transactionId: paid.id,
    });
  }
  const { data } = await call(
    'GET',
    `${W}/transactions?q=${encodeURIComponent('Salário')}&from=2026-12-01&page=1&pageSize=1`,
  );
  const salary = items.find((item) => item.name === 'Salário');
  if (data[0]) {
    await call('POST', `${W}/planned-occurrences/link`, {
      plannedItemId: salary.id,
      date: '2026-12-05',
      transactionId: data[0].id,
    }).catch(() => undefined);
  }

  await call('POST', `${W}/transactions`, {
    type: 'EXPENSE',
    status: 'CLEARED',
    date: '2026-12-16',
    amountCents: 164_35,
    description: 'Papelaria e livraria Nossa Senhora do Perpétuo Socorro, lista de volta às aulas',
    accountId: checking.id,
    tagIds: [],
  });

  const form = new FormData();
  form.set('accountId', checking.id);
  form.set('source', 'CSV');
  form.set(
    'columnMapping',
    JSON.stringify({
      date: 'Data',
      amount: 'Valor',
      description: 'Descrição',
      externalId: 'Identificador',
    }),
  );
  form.set(
    'file',
    new Blob(
      [
        [
          'Data,Valor,Identificador,Descrição',
          '14/12/2026,-42.90,a1,Padaria Estrela',
          '15/12/2026,-119.90,a2,VIVO FIBRA',
          '15/12/2026,350.00,a3,Transferência recebida de Marta Souza',
          '16/12/2026,-86.40,a4,Hortifruti da Praça',
        ].join('\n'),
      ],
      { type: 'text/csv' },
    ),
    'extrato-dezembro.csv',
  );
  const { importId } = await call('POST', `${W}/imports`, form);
  await until('a importação', async () => {
    const detail = await call('GET', `${W}/imports/${importId}`);
    return detail.status === 'REVIEW' || detail.status === 'FAILED';
  });

  return { ws, card: card.id, import: importId };
}

/** Um mês que não fecha: o livre é negativo. */
async function shortMonth(call) {
  const [{ id: ws }] = await call('GET', '/workspaces');
  const W = `/workspaces/${ws}`;
  const categories = await call('GET', `${W}/categories`);
  const category = (type) => categories.find((c) => c.type === type).id;
  const account = await call('POST', `${W}/accounts`, {
    name: 'Conta corrente',
    type: 'CHECKING',
    initialBalanceCents: 640_00,
    initialBalanceDate: '2026-12-01',
  });
  const plan = (name, type, dayOfMonth, amountCents) =>
    call('POST', `${W}/planned-items`, {
      name,
      type,
      dayOfMonth,
      amountCents,
      accountId: account.id,
      categoryId: category(type),
      frequency: 'MONTHLY',
      startDate: '2026-12-18',
      amountMode: 'FIXED',
    });
  await plan('Aluguel', 'EXPENSE', 20, 1_450_00);
  await plan('Salário', 'INCOME', 30, 3_200_00);
  return { ws };
}

// ------------------------------------------------------------------- gravação

async function record(browser, name, session, ids) {
  const responses = {};
  const context = await browser.newContext({
    baseURL: WEB,
    viewport: SIZES[1440],
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    serviceWorkers: 'block',
  });
  await context.clock.setFixedTime(new Date(NOW));
  await context.addCookies(
    session.cookies.map((pair) => {
      const [key, ...value] = pair.split('=');
      return { name: key, value: value.join('='), domain: '127.0.0.1', path: '/' };
    }),
  );
  await context.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '') + url.search;
    if (path.startsWith('/events')) return route.abort();
    const response = await route.fetch({ url: `${API}${path}` });
    const body = await response.text();
    responses[path] = { status: response.status(), body: body ? JSON.parse(body) : null };
    await route.fulfill({ response, body });
  });

  for (const screen of SCREENS) {
    if ((screen.persona ?? 'ana') !== name || screen.anonymous || screen.fail) continue;
    const page = await context.newPage();
    await page.goto(resolve(screen.path, ids), { waitUntil: 'domcontentloaded' });
    await settle(page);
    if (screen.type) {
      const field = page.locator('main input').first();
      // Letra por letra: a busca de parecidos pergunta a cada pausa, e a
      // reprodução precisa ter a resposta de todas.
      await field.pressSequentially(screen.type, { delay: 60 });
    }
    await page.waitForTimeout(700);
    await page.close();
  }
  await context.close();

  const failed = Object.entries(responses).filter(([, r]) => r.status >= 400);
  if (failed.length > 0) {
    throw new Error(`${name}: respostas com erro\n${failed.map(([p, r]) => `${r.status} ${p}`)}`);
  }
  return { ids, responses };
}

async function main() {
  compose('down', '-v');
  compose('up', '-d', '--wait');

  const prisma = join(root, 'backend/packages/db/node_modules/prisma/build/index.js');
  execFileSync(process.execPath, [prisma, 'migrate', 'deploy'], {
    cwd: join(root, 'backend/packages/db'),
    env,
    stdio: 'inherit',
  });

  // A fila só publica o que nasceu antes de "agora", e quem data a linha é o
  // banco, com a hora de verdade. Sem isto a importação nunca seria lida.
  compose(
    ...'exec -T db psql -q -v ON_ERROR_STOP=1 -U visual -c'.split(' '),
    `CREATE FUNCTION atrasar() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN NEW."createdAt" = timestamp '2000-01-01' + (NEW."createdAt" - timestamp '2020-01-01'); RETURN NEW; END $$;
     CREATE TRIGGER atrasar BEFORE INSERT ON "Outbox" FOR EACH ROW EXECUTE FUNCTION atrasar();`,
  );

  start(['--require', clock, 'dist/main.js'], join(root, 'backend/apps/api'));
  await until('a API', async () => (await fetch(`${API}/health`)).ok);
  start(['--require', clock, 'dist/main.js'], join(root, 'backend/apps/worker'));
  start(
    [
      join('node_modules', 'next', 'dist', 'bin', 'next'),
      'start',
      '-H',
      '127.0.0.1',
      '-p',
      String(PORT),
    ],
    join(root, 'frontend/web'),
  );
  await until('o Next', async () => (await fetch(`${WEB}/login`)).ok);

  const tsx = join(root, 'node_modules/tsx/dist/cli.mjs');
  execFileSync(process.execPath, [tsx, join(root, 'scripts/demo.ts')], {
    env: { ...env, FINA_API_URL: API, NODE_OPTIONS: `--require=${clock}` },
    stdio: 'inherit',
  });

  const browser = await chromium.launch();
  const ana = await enter('login', { email: 'demo@fina.local', password: 'fina-demo-123' });
  const curto = await register('Beto Demo', 'beto@fina.local');
  const vazio = await register('Cida Demo', 'cida@fina.local');
  const anaIds = await enrich(ana.call);
  const curtoIds = await shortMonth(curto.call);
  const [{ id: vazioWs }] = await vazio.call('GET', '/workspaces');

  const recording = {
    ana: await record(browser, 'ana', ana, anaIds),
    curto: await record(browser, 'curto', curto, curtoIds),
    vazio: await record(browser, 'vazio', vazio, { ws: vazioWs }),
  };
  await browser.close();
  writeFileSync(join(here, 'respostas.json'), `${JSON.stringify(recording, null, 1)}\n`);
  console.log(
    Object.entries(recording)
      .map(([name, { responses }]) => `${name}: ${Object.keys(responses).length} respostas`)
      .join('\n'),
  );
}

let failed = false;
try {
  await main();
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  for (const child of children) child.kill();
  compose('down', '-v');
  rmSync(uploads, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
