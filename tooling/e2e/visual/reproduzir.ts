import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, BrowserContextOptions, Page } from '@playwright/test';
import { NOW, resolve, type Screen } from './telas.mjs';

interface Recording {
  ids: Record<string, string>;
  responses: Record<string, { status: number; body: unknown }>;
}

export const recordings = JSON.parse(
  readFileSync(join(__dirname, 'respostas.json'), 'utf8'),
) as Record<string, Recording>;

/** Reproduz a gravação. Devolve os pedidos que ela não conhece. */
export async function replay(page: Page, recording: Recording, fail?: string): Promise<string[]> {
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

/** Abre uma tela sobre a gravação, com o relógio parado e uma sessão qualquer. */
export async function open(
  browser: Browser,
  screen: Omit<Screen, 'name'>,
  options: BrowserContextOptions,
): Promise<{ page: Page; unknown: string[]; url: (path: string) => string }> {
  const context = await browser.newContext(options);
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
  const url = (path: string) => resolve(path, recording.ids);
  await page.goto(url(screen.path), { waitUntil: 'domcontentloaded' });
  return { page, unknown, url };
}
