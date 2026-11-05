/**
 * Ambiente validado uma vez, na subida.
 *
 * Um `.env` incompleto derruba o processo com a lista do que falta, em vez de
 * virar `undefined` no meio de um request três dias depois.
 */

import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url('DATABASE_URL precisa ser uma URL de conexão do Postgres'),
  NATS_URL: z.string().min(1),
  NATS_TOKEN: z.string().optional(),
  API_PORT: z.coerce.number().int().positive().default(3001),

  /**
   * Segredo do access token. Sem valor padrão de propósito: subir em produção
   * com "troque-isto" seria pior do que não subir.
   */
  JWT_SECRET: z.string().min(16, 'JWT_SECRET precisa ter pelo menos 16 caracteres'),
  /**
   * Quando o cookie de sessão leva `Secure`.
   *
   * `auto` (o padrão) segue o protocolo que o BROWSER usou, informado pelo
   * proxy do Next em `X-Forwarded-Proto`: HTTPS ganha `Secure`, HTTP não. A
   * regra antiga era "produção = Secure", e ela trancava para fora quem abria
   * o Fina pelo celular na rede de casa (`http://192.168.0.10:3000`): o
   * browser recusa guardar cookie `Secure` vindo de HTTP fora do `localhost`,
   * e o login "dava certo" sem nunca entrar.
   */
  COOKIE_SECURE: z.enum(['auto', 'true', 'false']).default('auto'),
  /** Curto porque é irrevogável até expirar; quem dá longevidade é o refresh. */
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),

  /** Valor inicial; o admin liga e desliga em runtime (UC-130). */
  ALLOW_REGISTRATION: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  /** Onde os extratos e comprovantes ficam. Volume compartilhado API/worker. */
  UPLOAD_DIR: z.string().default('./data/uploads'),
  MAX_UPLOAD_MB: z.coerce.number().int().positive().default(10),

  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  TZ: z.string().default('America/Sao_Paulo'),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (cached) return cached;

  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  · ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Configuração inválida:\n${problems}\n\nCopie o .env.example para .env.`);
  }

  // O valor do `.env.example` passa na validação de tamanho para que o
  // desenvolvimento suba sem atrito, mas é público: em produção ele assinaria
  // sessões que qualquer um que leu o repositório consegue forjar.
  if (parsed.data.NODE_ENV === 'production' && parsed.data.JWT_SECRET.startsWith('troque-isto')) {
    throw new Error(
      'Configuração inválida:\n  · JWT_SECRET: ainda é o valor de exemplo. Gere um segredo com\n' +
        "    node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"",
    );
  }

  cached = parsed.data;
  return cached;
}

export const APP_VERSION = '0.1.0';
export const SERVICE_NAME = 'api';
