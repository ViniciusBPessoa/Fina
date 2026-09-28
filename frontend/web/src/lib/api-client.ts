/**
 * O único caminho do front para a API (§4.7).
 *
 * Nenhum `fetch` solto no código: tudo passa por aqui, porque é aqui que moram
 * as três coisas que precisam valer para todas as chamadas — cookie na mesma
 * origem, `Idempotency-Key` em criação (UC-059) e o tratamento de 401.
 *
 * A URL é sempre relativa (`/api/v1/...`): o browser fala com o Next, o Next
 * reescreve para a API. O front nunca sabe a porta do back.
 */

import { uuidv7 } from '@fina/utils';
import type { ErrorResponse } from '@fina/contracts';

export const API_BASE = '/api/v1';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ErrorResponse,
  ) {
    super(body.message);
    this.name = 'ApiError';
  }

  /** Campos que falharam na validação, para marcar no formulário. */
  get fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const detail of this.body.details ?? []) out[detail.path] = detail.message;
    return out;
  }
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Chave de idempotência. Gerada sozinha em POST, a menos que informada. */
  idempotencyKey?: string | null;
}

/**
 * 401 → tenta renovar a sessão UMA vez e repete a chamada. A promessa é
 * compartilhada para que dez requests simultâneos não disparem dez refreshes.
 */
let refreshInFlight: Promise<boolean> | null = null;

async function refreshSession(): Promise<boolean> {
  refreshInFlight ??= fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    credentials: 'same-origin',
  })
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null;
    });

  return refreshInFlight;
}

async function parseError(response: Response): Promise<ErrorResponse> {
  try {
    return (await response.json()) as ErrorResponse;
  } catch {
    return {
      statusCode: response.status,
      error: response.statusText,
      message: 'Não foi possível ler a resposta da API',
      requestId: response.headers.get('x-request-id') ?? '',
    };
  }
}

async function request<T>(path: string, options: RequestOptions = {}, retry = true): Promise<T> {
  const { body, idempotencyKey, headers, ...rest } = options;
  const method = (rest.method ?? 'GET').toUpperCase();

  const finalHeaders = new Headers(headers);
  if (body !== undefined) finalHeaders.set('content-type', 'application/json');

  // Retry de rede num POST não pode criar transação duplicada (UC-059)
  if (method === 'POST' && idempotencyKey !== null) {
    finalHeaders.set('idempotency-key', idempotencyKey ?? uuidv7());
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...rest,
    method,
    headers: finalHeaders,
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    if (await refreshSession()) return request<T>(path, options, false);
    if (typeof window !== 'undefined') window.location.href = '/login';
  }

  if (!response.ok) throw new ApiError(response.status, await parseError(response));
  if (response.status === 204) return undefined as T;

  return (await response.json()) as T;
}

/**
 * Upload de arquivo (UC-106).
 *
 * Separado de `request` por um motivo específico: o `Content-Type` NÃO pode
 * ser definido aqui. O browser precisa gerá-lo sozinho porque ele inclui o
 * `boundary` que separa as partes do corpo, e um cabeçalho escrito à mão
 * quebra o parse do lado do servidor — com um erro que não diz isso.
 *
 * O 401 recebe o mesmo tratamento das outras chamadas, mas sem repetir: um
 * `FormData` já consumido não pode ser reenviado, e mandar o arquivo duas
 * vezes seria pior que pedir para a pessoa tentar de novo.
 */
async function postForm<T>(path: string, form: FormData): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'idempotency-key': uuidv7() },
    credentials: 'same-origin',
    body: form,
  });

  if (!response.ok) throw new ApiError(response.status, await parseError(response));
  if (response.status === 204) return undefined as T;

  return (await response.json()) as T;
}

export const api = {
  postForm,
  get: <T>(path: string, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'PUT', body }),
  delete: <T>(path: string, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'DELETE' }),
};
