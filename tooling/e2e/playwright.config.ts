import { defineConfig, devices } from '@playwright/test';

/**
 * E2E de ponta a ponta (§14).
 *
 * Aponta para a aplicação JÁ RODANDO em localhost:3000, e não sobe os
 * servidores sozinho. O `webServer` do Playwright funcionaria, mas esconderia
 * o que este teste existe para exercitar: o Next, a API, o worker e o NATS
 * conversando de verdade. Quando ele quebra, o log dos serviços está à mão.
 *
 * `workers: 1` e `fullyParallel: false`: o roteiro multiusuário cria contas e
 * convites no MESMO banco. Dois em paralelo disputariam o mesmo e-mail.
 */
export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  // Nenhum retry: um teste de fluxo que só passa na segunda tentativa está
  // escondendo uma condição de corrida, e é ela que se quer ver.
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
