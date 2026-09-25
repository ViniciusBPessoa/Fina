/**
 * As chaves de cache do TanStack Query, num lugar só.
 *
 * Centralizadas porque na etapa 6 o SSE vai mapear cada evento para as chaves
 * que ele invalida (§11). Chave escrita à mão em cada hook tornaria esse mapa
 * impossível de manter.
 *
 * A hierarquia é deliberada: `['workspaces', wsId, 'transactions', filtro]`
 * permite invalidar UM filtro, TODOS os lançamentos do espaço ou o espaço
 * inteiro, dependendo de quanto do prefixo se passa.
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

  // ------------------------------------------------------------- financeiro
  accounts: (wsId: string) => ['workspaces', wsId, 'accounts'] as const,
  accountsList: (wsId: string, includeArchived: boolean) =>
    ['workspaces', wsId, 'accounts', { includeArchived }] as const,
  balanceHistory: (wsId: string, accountId: string) =>
    ['workspaces', wsId, 'accounts', accountId, 'balance-history'] as const,

  categories: (wsId: string) => ['workspaces', wsId, 'categories'] as const,
  categoryTree: (wsId: string) => ['workspaces', wsId, 'categories', 'tree'] as const,
  tags: (wsId: string) => ['workspaces', wsId, 'tags'] as const,

  transactions: (wsId: string) => ['workspaces', wsId, 'transactions'] as const,
  transactionList: (wsId: string, filter: Record<string, unknown>) =>
    ['workspaces', wsId, 'transactions', filter] as const,
  transactionHistory: (wsId: string, id: string) =>
    ['workspaces', wsId, 'transactions', id, 'history'] as const,
} as const;
