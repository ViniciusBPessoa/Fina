/**
 * O que as capturas visitam, num lugar só: o gravador e o teste leem daqui.
 *
 * `{ws}`, `{card}` e `{import}` são trocados pelos ids da gravação.
 */

/** 17/12/2026, quinta-feira: há o que já foi, o que atrasou e o que vem. */
export const NOW = '2026-12-17T10:00:00-03:00';

export const PORT = 3190;

export const SIZES = {
  390: { width: 390, height: 844 },
  1440: { width: 1440, height: 900 },
};

export const THEMES = { claro: 'light', escuro: 'dark' };

/**
 * `type` digita antes de fotografar. `fail` faz a consulta que contém o trecho
 * responder 500, para a falha nunca se parecer com uma lista vazia.
 */
export const SCREENS = [
  { name: 'inicio', path: '/w/{ws}' },
  { name: 'lancar', path: '/w/{ws}/lancar' },
  { name: 'lancar-frase', path: '/w/{ws}/lancar', type: '86,40 no Hortifruti, no cartão' },
  { name: 'extrato', path: '/w/{ws}/transacoes' },
  { name: 'planejamento', path: '/w/{ws}/planejamento' },
  { name: 'comparar', path: '/w/{ws}/planejamento?view=comparar' },
  { name: 'contas', path: '/w/{ws}/contas' },
  { name: 'cartoes', path: '/w/{ws}/cartoes' },
  { name: 'faturas', path: '/w/{ws}/cartoes/{card}/faturas' },
  { name: 'previsao', path: '/w/{ws}/previsao' },
  { name: 'orcamentos', path: '/w/{ws}/orcamentos' },
  { name: 'metas', path: '/w/{ws}/metas' },
  { name: 'relatorios', path: '/w/{ws}/relatorios' },
  { name: 'relatorios-categoria', path: '/w/{ws}/relatorios?aba=categoria' },
  { name: 'fecho', path: '/w/{ws}/fecho' },
  { name: 'sugestoes', path: '/w/{ws}/sugestoes' },
  { name: 'categorias', path: '/w/{ws}/categorias' },
  { name: 'importar', path: '/w/{ws}/importar' },
  { name: 'revisao', path: '/w/{ws}/importar/{import}' },
  { name: 'espaco', path: '/w/{ws}/workspace' },
  { name: 'avisos', path: '/notificacoes' },
  { name: 'configuracoes', path: '/configuracoes' },
  { name: 'admin', path: '/admin' },
  { name: 'novo-espaco', path: '/workspaces/novo' },
  { name: 'login', path: '/login', anonymous: true },
  { name: 'cadastro', path: '/register', anonymous: true },

  { name: 'inicio-mes-curto', path: '/w/{ws}', persona: 'curto' },
  { name: 'inicio-vazio', path: '/w/{ws}', persona: 'vazio' },
  { name: 'extrato-vazio', path: '/w/{ws}/transacoes', persona: 'vazio' },
  { name: 'planejamento-vazio', path: '/w/{ws}/planejamento', persona: 'vazio' },
  { name: 'contas-vazio', path: '/w/{ws}/contas', persona: 'vazio' },
  { name: 'inicio-erro', path: '/w/{ws}', fail: '/reports/summary' },
  { name: 'extrato-erro', path: '/w/{ws}/transacoes', fail: '/transactions' },
  { name: 'inicio-valores-ocultos', path: '/w/{ws}', privacy: true },
];

export function resolve(path, ids) {
  return path.replace(/\{(\w+)\}/g, (_, key) => ids[key]);
}

/** Pronta quando há título e nada mais está carregando. */
export function settle(page) {
  return page
    .waitForFunction(
      () => {
        const main = document.querySelector('main');
        return (
          // Sem a folha de estilo a captura seria de uma página crua.
          getComputedStyle(document.documentElement).getPropertyValue('--background') &&
          main?.querySelector('h1, h2, [role=alert]') &&
          !main.querySelector('.animate-pulse') &&
          !/Carregando|Calculando|Conferindo|Abrindo seu/.test(main.innerText)
        );
      },
      null,
      { timeout: 30_000 },
    )
    .then(() => page.evaluate(() => document.fonts.ready.then(() => undefined)));
}
