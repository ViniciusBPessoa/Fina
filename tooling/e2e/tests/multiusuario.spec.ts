/**
 * E2E multiusuário (§14, critério de aceite da etapa 10).
 *
 * Registro → convite → segundo usuário → lançamento compartilhado.
 *
 * O que só este teste prova, e nenhum teste de integração prova: que as duas
 * pessoas, em NAVEGADORES SEPARADOS, com cookies separados, enxergam o mesmo
 * dinheiro depois do convite — e que quem não foi convidado não enxerga nada.
 * Cada contexto do Playwright é um browser independente, e é isso que torna a
 * prova real em vez de uma asserção sobre duas variáveis do mesmo processo.
 */

import { expect, test, type Page } from '@playwright/test';

/**
 * Sufixo único por execução.
 *
 * O e-mail é `unique` no banco e o teste não limpa o que criou — de propósito:
 * limpar exigiria acesso ao banco a partir daqui, e este teste conversa só
 * pela interface, como uma pessoa. Rodá-lo duas vezes seguidas precisa
 * funcionar, e é o sufixo que garante isso.
 */
const marca = Date.now().toString(36);
const SENHA = 'senha-de-teste-123';

const dona = { nome: 'Dona do espaço', email: `dona-${marca}@exemplo.com` };
const convidada = { nome: 'Pessoa convidada', email: `convidada-${marca}@exemplo.com` };
const estranha = { nome: 'Pessoa estranha', email: `estranha-${marca}@exemplo.com` };

async function registrar(page: Page, pessoa: { nome: string; email: string }): Promise<void> {
  await page.goto('/register');
  await page.getByLabel('Nome').fill(pessoa.nome);
  await page.getByLabel('E-mail').fill(pessoa.email);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: /criar conta|registrar|cadastrar/i }).click();

  // O registro leva para dentro da aplicação, no workspace pessoal.
  await expect(page).toHaveURL(/\/w\//, { timeout: 30_000 });
}

/** O id do workspace aberto, lido da URL — é ele que a URL carrega (§11). */
function workspaceIdFrom(url: string): string {
  const match = /\/w\/([0-9a-f-]{36})/.exec(url);
  if (!match) throw new Error(`não achei o workspace na URL: ${url}`);
  return match[1]!;
}

test.describe('registro, convite e dinheiro compartilhado', () => {
  test('duas pessoas veem o mesmo lançamento; uma terceira não vê nada', async ({ browser }) => {
    // ------------------------------------------------ a dona cria a conta
    const contextoDona = await browser.newContext();
    const paginaDona = await contextoDona.newPage();
    await registrar(paginaDona, dona);

    const wsId = workspaceIdFrom(paginaDona.url());

    // ------------------------------------------------ e uma conta bancária
    await paginaDona.goto(`/w/${wsId}/contas`);
    await paginaDona.getByRole('button', { name: /nova conta/i }).click();
    const painelConta = paginaDona.getByRole('dialog', { name: /nova conta/i });
    await painelConta.getByLabel('Nome', { exact: true }).fill('Conta compartilhada');
    await painelConta.getByRole('button', { name: /^salvar$/i }).click();
    await expect(paginaDona.getByText('Conta compartilhada')).toBeVisible();

    // ------------------------------------------------ convida a segunda
    await paginaDona.goto(`/w/${wsId}/workspace`);
    await paginaDona.getByLabel('E-mail', { exact: true }).fill(convidada.email);
    await paginaDona.getByLabel('Papel', { exact: true }).selectOption('EDITOR');
    await paginaDona.getByRole('button', { name: /^convidar$/i }).click();

    // O link do convite aparece na tela para ser entregue por fora — é assim
    // que o produto funciona quando não há SMTP configurado.
    const codigo = paginaDona.locator('code').first();
    await expect(codigo).toBeVisible({ timeout: 20_000 });
    const linkConvite = (await codigo.innerText()).trim();
    expect(linkConvite).toContain('/invite/');

    // ------------------------------------- a convidada aceita, em OUTRO browser
    const contextoConvidada = await browser.newContext();
    const paginaConvidada = await contextoConvidada.newPage();

    const caminhoConvite = new URL(linkConvite, 'http://localhost:3000').pathname;
    await paginaConvidada.goto(caminhoConvite);

    // Ela ainda não tem conta: o botão leva ao registro com o e-mail travado
    // pelo convite (UC-022), e isso funciona mesmo com o cadastro fechado.
    await paginaConvidada.getByRole('button', { name: /criar conta e entrar/i }).click();
    await expect(paginaConvidada).toHaveURL(/\/register\?invite=/);

    await paginaConvidada.getByLabel('Nome').fill(convidada.nome);
    const campoEmail = paginaConvidada.getByLabel('E-mail');
    if (await campoEmail.isEditable()) await campoEmail.fill(convidada.email);
    await paginaConvidada.getByLabel('Senha').fill(SENHA);
    await paginaConvidada.getByRole('button', { name: /criar conta|registrar|cadastrar/i }).click();

    await expect(paginaConvidada).toHaveURL(/\/w\//, { timeout: 30_000 });

    // --------------------------- a dona lança uma despesa no espaço compartilhado
    await paginaDona.goto(`/w/${wsId}/transacoes`);
    await paginaDona.getByRole('button', { name: /novo lançamento/i }).click();

    // Escopado ao painel: a tela de lançamentos tem os filtros abertos ao
    // lado, com "Valor mínimo", "Valor máximo" e outro seletor de conta. Sem o
    // escopo, "Valor" casa com três campos e o teste falha por ambiguidade —
    // que é o que o modo estrito do Playwright existe para apontar.
    const painel = paginaDona.getByRole('dialog', { name: /novo lançamento/i });
    await painel.getByLabel('Valor', { exact: true }).fill('123,45');
    await painel.getByLabel('Descrição').fill(`Mercado ${marca}`);
    await painel
      .getByLabel('Conta', { exact: true })
      .selectOption({ label: 'Conta compartilhada' });
    await painel.getByRole('button', { name: /^salvar$/i }).click();

    await expect(paginaDona.getByText(`Mercado ${marca}`)).toBeVisible({ timeout: 20_000 });

    // ------------------------------- e a convidada vê o MESMO lançamento
    await paginaConvidada.goto(`/w/${wsId}/transacoes`);
    await expect(paginaConvidada.getByText(`Mercado ${marca}`)).toBeVisible({ timeout: 20_000 });
    await expect(paginaConvidada.getByText('R$ 123,45').first()).toBeVisible();

    // ------------------------------------- quem não foi convidado não vê nada
    const contextoEstranha = await browser.newContext();
    const paginaEstranha = await contextoEstranha.newPage();
    await registrar(paginaEstranha, estranha);

    // 404 e não 403: responder "proibido" confirmaria que o espaço existe, e
    // isso já é informação sobre a vida de outra pessoa (§7.1).
    const resposta = await paginaEstranha.request.get(`/api/v1/workspaces/${wsId}/transactions`);
    expect(resposta.status()).toBe(404);

    await paginaEstranha.goto(`/w/${wsId}/transacoes`);
    await expect(paginaEstranha.getByText(`Mercado ${marca}`)).toHaveCount(0);

    await contextoDona.close();
    await contextoConvidada.close();
    await contextoEstranha.close();
  });
});
