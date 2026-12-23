import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { NOW, SCREENS, SIZES, THEMES, resolve, settle } from './telas.mjs';

interface Recording {
  ids: Record<string, string>;
  responses: Record<string, { status: number; body: unknown }>;
}

const recordings = JSON.parse(readFileSync(join(__dirname, 'respostas.json'), 'utf8')) as Record<
  string,
  Recording
>;

/** Reproduz a gravação. Devolve os pedidos que ela não conhece. */
async function replay(page: Page, recording: Recording, fail?: string): Promise<string[]> {
  const unknown: string[] = [];
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '') + url.search;
    if (path.startsWith('/events')) return route.abort();
    if (fail && path.includes(fail)) {
      return route.fulfill({
        status: 500,
        json: { statusCode: 500, error: 'Erro', message: 'Falha simulada', requestId: 'visual' },
      });
    }
    const known = recording.responses[path];
    if (!known || route.request().method() !== 'GET') {
      unknown.push(`${route.request().method()} ${path}`);
      return route.fulfill({
        status: 404,
        json: { statusCode: 404, error: 'Erro', message: 'Não gravado', requestId: 'visual' },
      });
    }
    return route.fulfill({ status: known.status, json: known.body });
  });
  return unknown;
}

for (const screen of SCREENS) {
  for (const [width, viewport] of Object.entries(SIZES)) {
    for (const [theme, colorScheme] of Object.entries(THEMES)) {
      const name = `${screen.name}-${width}-${theme}`;

      test(name, async ({ browser }) => {
        const context = await browser.newContext({ viewport, colorScheme });
        const page = await context.newPage();
        const recording = recordings[screen.persona ?? 'ana']!;

        await page.clock.setFixedTime(new Date(NOW));
        if (!screen.anonymous) {
          await context.addCookies([
            { name: 'fina_access', value: 'gravado', domain: '127.0.0.1', path: '/' },
          ]);
        }
        if (screen.privacy) {
          await page.addInitScript(() => localStorage.setItem('fina-privacy', 'on'));
        }
        const unknown = await replay(page, recording, screen.fail);

        await page.goto(resolve(screen.path, recording.ids), { waitUntil: 'domcontentloaded' });
        await settle(page);
        if (screen.type) {
          await page.locator('main input').first().fill(screen.type);
          await page.waitForTimeout(400);
        }

        // O cadastro sem convite pergunta por um convite vazio, e a API diz 404.
        const missing = unknown.filter((request) => request !== 'GET /invitations/');
        expect(missing, 'pedidos fora da gravação: rode visual:gravar').toEqual([]);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, 'a página rola para o lado').toBe(0);
        await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
        await context.close();
      });
    }
  }
}
