import { defineConfig } from '@playwright/test';
import { PORT } from './visual/telas.mjs';

/**
 * Capturas das telas, comparadas com a base guardada em `visual/base`.
 *
 * Ao contrário do roteiro multiusuário, este NÃO fala com a API: o navegador
 * reproduz as respostas gravadas em `visual/respostas.json`, com o relógio
 * parado em 17/12/2026. Por isso roda sem Docker, sem banco e sem worker, e uma
 * diferença só pode ter vindo da interface.
 *
 * Precisa do build: `pnpm build && pnpm visual`.
 */
export default defineConfig({
  testDir: './visual',
  outputDir: './test-results/visual',
  snapshotPathTemplate: '{testDir}/base/{arg}{ext}',
  timeout: 60_000,
  fullyParallel: true,
  workers: 5,
  // Uma: diferença de pixel falha nas duas, e soluço do servidor local não.
  retries: 1,
  reporter: [['list']],
  expect: {
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', maxDiffPixels: 0 },
  },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    browserName: 'chromium',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    serviceWorkers: 'block',
  },
  webServer: {
    command: `node node_modules/next/dist/bin/next start -H 127.0.0.1 -p ${PORT}`,
    cwd: '../../frontend/web',
    url: `http://127.0.0.1:${PORT}/login`,
    reuseExistingServer: false,
  },
});
