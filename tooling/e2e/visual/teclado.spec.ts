/**
 * O que um painel deve ao teclado, e o que uma navegação deve a quem não a vê.
 */

import { expect, test, type Page } from '@playwright/test';
import { open } from './reproduzir';
import { SIZES, settle } from './telas.mjs';

const desktop = { viewport: SIZES[1440]! };

/** O foco está dentro do painel aberto? */
const focusInside = (page: Page) =>
  page.evaluate(() =>
    Boolean(document.activeElement?.closest('[role=dialog]:not([aria-hidden=true])')),
  );

test('o formulário recebe, prende e devolve o foco, e trava o fundo', async ({ browser }) => {
  const { page } = await open(browser, { path: '/w/{ws}/contas' }, desktop);
  await settle(page);
  const opener = page.getByRole('button', { name: 'Nova conta' });
  await opener.focus();
  await page.keyboard.press('Enter');

  const panel = page.getByRole('dialog', { name: 'Nova conta' });
  await expect(panel).toBeVisible();
  // No primeiro campo, e não no "Fechar" do cabeçalho.
  await expect(panel.getByLabel('Nome')).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');

  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInside(page)).toBe(true);
  }
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await focusInside(page)).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
});

test('digitar no formulário não devolve o foco ao primeiro campo', async ({ browser }) => {
  const { page } = await open(browser, { path: '/w/{ws}/transacoes' }, desktop);
  await settle(page);
  await page.getByRole('button', { name: 'Novo lançamento' }).click();
  const field = page.getByRole('dialog').getByLabel('Descrição');
  await field.click();
  await page.keyboard.type('Padaria');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Padaria');
});

test('a confirmação começa em Cancelar e devolve o foco', async ({ browser }) => {
  const { page } = await open(browser, { path: '/w/{ws}/metas' }, desktop);
  await settle(page);
  const opener = page.getByRole('button', { name: 'Apagar' }).first();
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInside(page)).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('N no Extrato leva a Lançar, e não abre dois lugares', async ({ browser }) => {
  const { page, url } = await open(browser, { path: '/w/{ws}/transacoes' }, desktop);
  await settle(page);
  await page.keyboard.press('n');
  await expect(page).toHaveURL(url('/w/{ws}/lancar'));
  await expect(page.getByLabel('O que você gastou ou recebeu')).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('um atalho não leva embora um formulário aberto', async ({ browser }) => {
  const { page, url } = await open(browser, { path: '/w/{ws}/transacoes' }, desktop);
  await settle(page);
  await page.getByRole('button', { name: 'Novo lançamento' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).focus();
  await page.keyboard.press('i');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page).toHaveURL(url('/w/{ws}/transacoes'));
});

test('o primeiro Tab oferece pular ao conteúdo', async ({ browser }) => {
  const { page } = await open(browser, { path: '/w/{ws}/contas' }, desktop);
  await settle(page);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Pular para o conteúdo' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

for (const [path, title] of [
  ['/w/{ws}', 'Início - Fina'],
  ['/w/{ws}/transacoes', 'Extrato - Fina'],
  ['/w/{ws}/cartoes/{card}/faturas', 'Faturas - Fina'],
  ['/w/{ws}/importar/{import}', 'Revisar importação - Fina'],
  ['/configuracoes', 'Configurações - Fina'],
] as const) {
  test(`título de ${path}`, async ({ browser }) => {
    const { page } = await open(browser, { path }, desktop);
    await settle(page);
    await expect(page).toHaveTitle(title);
  });
}

test('o título muda ao navegar sem recarregar', async ({ browser }) => {
  const { page } = await open(browser, { path: '/w/{ws}' }, desktop);
  await settle(page);
  await page.getByRole('navigation', { name: 'Principal' }).getByText('Planejamento').click();
  await expect(page).toHaveTitle('Planejamento - Fina');
});
