/**
 * As chaves de cache do TanStack Query, num lugar só.
 *
 * Centralizadas porque na etapa 6 o SSE vai mapear cada evento para as chaves
 * que ele invalida (§11). Chave escrita à mão em cada hook tornaria esse mapa
 * impossível de manter.
 */
export const queryKeys = {
  health: ['health'] as const,
  me: ['me'] as const,
  sessions: ['me', 'sessions'] as const,
  notificationPreferences: ['me', 'notification-preferences'] as const,

  workspaces: ['workspaces'] as const,
  workspace: (wsId: string) => ['workspaces', wsId] as const,
  members: (wsId: string) => ['workspaces', wsId, 'members'] as const,
  invitations: (wsId: string) => ['workspaces', wsId, 'invitations'] as const,
  invitePreview: (token: string) => ['invite', token] as const,
} as const;
