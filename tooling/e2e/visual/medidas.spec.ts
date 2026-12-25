import { expect, test } from '@playwright/test';
import { open } from './reproduzir';
import { settle } from './telas.mjs';

/**
 * O que o DESIGN.md promete e uma foto não prova: contraste de texto de 4,5:1,
 * toque de 44px, nada passando da borda e nenhum valor à mostra quando a pessoa
 * pediu para esconder.
 */

const CASES = [
  { name: 'mês comum', persona: 'ana' },
  { name: 'mês curto', persona: 'curto' },
  { name: 'conta nova', persona: 'vazio' },
  { name: 'erro', persona: 'ana', fail: '/reports/summary' },
  { name: 'sem o passado', persona: 'ana', fail: '/balance-history' },
] as const;

// 1099 e 1100 são os dois lados da troca de desenho.
const WIDTHS = [320, 390, 768, 1099, 1100, 1440];

function measure() {
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgba = (color: string) => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = color;
    canvas.fillRect(0, 0, 1, 1);
    return [...canvas.getImageData(0, 0, 1, 1).data];
  };
  const luminance = (color: number[]) => {
    const [r, g, b] = color.slice(0, 3).map((value) => {
      const v = value / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const ground = (start: Element) => {
    for (let element: Element | null = start; element; element = element.parentElement) {
      const color = rgba(getComputedStyle(element).backgroundColor);
      if (color[3]! > 240) return color;
    }
    return [255, 255, 255];
  };
  const visible = (element: Element) => {
    const box = element.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && getComputedStyle(element).visibility !== 'hidden';
  };

  const found: string[] = [];
  const over = document.documentElement.scrollWidth - innerWidth;
  if (over > 0) {
    const guilty = [...document.querySelectorAll('body *')]
      .filter((element) => element.getBoundingClientRect().right > innerWidth + 1)
      .map((element) => `${element.tagName} "${element.textContent!.trim().slice(0, 30)}"`);
    found.push(`passa ${over}px da borda: ${guilty.slice(0, 4).join(', ')}`);
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement!;
    const text = node.textContent!.trim();
    if (!text || element.closest('script, style, .sr-only, :disabled') || !visible(element))
      continue;
    const pair = [luminance(rgba(getComputedStyle(element).color)), luminance(ground(element))];
    const ratio = (Math.max(...pair) + 0.05) / (Math.min(...pair) + 0.05);
    if (ratio < 4.5) found.push(`contraste ${ratio.toFixed(2)} em "${text.slice(0, 30)}"`);
  }

  for (const element of document.querySelectorAll('a, button, input, select')) {
    const box = element.getBoundingClientRect();
    if (!visible(element) || element.closest('.sr-only') || element.matches('p > a')) continue;
    if (box.height < 43.5) {
      found.push(
        `toque de ${Math.round(box.height)}px em "${element.textContent!.trim().slice(0, 30)}"`,
      );
    }
  }
  return found;
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of WIDTHS) {
    test(`Início a ${width}px, tema ${theme === 'light' ? 'claro' : 'escuro'}`, async ({
      browser,
    }) => {
      for (const { name, ...options } of CASES) {
        const { page } = await open(
          browser,
          { path: '/w/{ws}', ...options },
          { viewport: { width, height: 900 }, colorScheme: theme, reducedMotion: 'reduce' },
        );
        await settle(page);
        expect(await page.evaluate(measure), name).toEqual([]);
        await page.context().close();
      }
    });
  }
}

/** As outras telas já redesenhadas, com o que abre dentro delas aberto. */
const OTHERS = [
  { name: 'Extrato', path: '/w/{ws}/transacoes', opener: /^Filtros$/ },
  { name: 'Planejamento, uma vez', path: '/w/{ws}/planejamento', opener: /^Condomínio.*atrasado/ },
  { name: 'Planejamento, o item', path: '/w/{ws}/planejamento', opener: /^IPVA$/ },
] as const;

for (const theme of ['light', 'dark'] as const) {
  for (const width of WIDTHS) {
    test(`Extrato e Planejamento a ${width}px, tema ${theme === 'light' ? 'claro' : 'escuro'}`, async ({
      browser,
    }) => {
      for (const { name, path, opener } of OTHERS) {
        const { page } = await open(
          browser,
          { path },
          { viewport: { width, height: 900 }, colorScheme: theme, reducedMotion: 'reduce' },
        );
        await settle(page);
        // No computador os filtros já estão à vista, e o botão não existe.
        if (name !== 'Extrato' || width < 1100) {
          await page.getByRole('button', { name: opener }).first().click();
        }
        expect(await page.evaluate(measure), name).toEqual([]);
        await page.context().close();
      }
    });
  }
}

test('no Planejamento, o nome abre o previsto inteiro, e não há segunda lista', async ({
  browser,
}) => {
  for (const width of [390, 1440]) {
    const { page } = await open(
      browser,
      { path: '/w/{ws}/planejamento' },
      { viewport: { width, height: 900 }, reducedMotion: 'reduce' },
    );
    await settle(page);
    await expect(page.getByRole('button', { name: 'Editar' })).toHaveCount(0);

    // O IPVA não vence neste mês: no celular ele também precisa ser alcançável.
    const item = page.getByRole('button', { name: 'IPVA', exact: true });
    await item.click();
    await expect(item).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Editar' }).click();
    await expect(page.getByRole('dialog').getByLabel('Nome')).toHaveValue('IPVA');
    await page.context().close();
  }
});

test('no Extrato do celular, o primeiro lançamento aparece sem rolar', async ({ browser }) => {
  const { page } = await open(
    browser,
    { path: '/w/{ws}/transacoes' },
    { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' },
  );
  await settle(page);
  const first = (await page
    .getByRole('button', { name: /^Hortifruti/ })
    .first()
    .boundingBox())!;
  const bar = (await page.getByRole('navigation', { name: 'Principal' }).boundingBox())!;
  expect(first.y + first.height).toBeLessThan(bar.y);
  await page.context().close();
});

test('com os valores ocultos, nem o número nem a forma do rio contam quanto há', async ({
  browser,
}) => {
  for (const width of [390, 1440]) {
    const { page } = await open(
      browser,
      { path: '/w/{ws}', privacy: true },
      { viewport: { width, height: 900 }, reducedMotion: 'reduce' },
    );
    await settle(page);

    // Todo número com centavos está sob a tarja.
    const exposed = await page.evaluate(() => {
      const found: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const covered = node.parentElement!.closest('[data-money], script');
        if (/\d,\d\d/.test(node.textContent!) && !covered) found.push(node.textContent!);
      }
      return found;
    });
    expect(exposed).toEqual([]);

    // 15.568,44 de livre e 200,00 para guardar, e as duas faixas do mesmo tamanho.
    const thickness = (part: string) =>
      page
        .locator(`main svg .fill-${part}`)
        .first()
        .evaluate(
          (shape, sideways) =>
            sideways
              ? shape.getBoundingClientRect().height
              : Number(shape.getAttribute('width') ?? 0),
          width === 1440,
        );
    if (width === 390) expect(await thickness('free')).toBeCloseTo(await thickness('saved'), 0);
    else expect(await thickness('free')).toBeLessThan(100);

    await page.getByRole('button', { name: 'Ocultar valores' }).click();
    if (width === 390) {
      expect(await thickness('free')).toBeGreaterThan((await thickness('saved')) * 5);
    } else {
      expect(await thickness('free')).toBeGreaterThan(150);
    }
    await page.context().close();
  }
});

test('sem o histórico de saldo, o livre continua e o passado diz que faltou', async ({
  browser,
}) => {
  const { page } = await open(
    browser,
    { path: '/w/{ws}', fail: '/balance-history' },
    { viewport: { width: 1440, height: 900 } },
  );
  await settle(page);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('livres até');
  await expect(page.getByText('Não consegui carregar o caminho até hoje.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  await page.context().close();
});
