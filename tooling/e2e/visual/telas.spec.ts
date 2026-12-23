import { expect, test } from '@playwright/test';
import { open } from './reproduzir';
import { SCREENS, SIZES, THEMES, settle } from './telas.mjs';

for (const screen of SCREENS) {
  for (const [width, viewport] of Object.entries(SIZES)) {
    for (const [theme, colorScheme] of Object.entries(THEMES)) {
      const name = `${screen.name}-${width}-${theme}`;

      test(name, async ({ browser }) => {
        const { page, unknown } = await open(browser, screen, { viewport, colorScheme });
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
        await page.context().close();
      });
    }
  }
}
