/**
 * As chaves de cache do TanStack Query, num lugar só.
 *
 * Ficam centralizadas porque na etapa 6 o SSE vai precisar mapear cada evento
 * para as chaves que ele invalida (§11). Chave escrita à mão em cada hook
 * tornaria esse mapa impossível de manter.
 */
export const queryKeys = {
  health: ['health'] as const,
  workspaces: ['workspaces'] as const,
  workspace: (wsId: string) => ['workspaces', wsId] as const,
} as const;
