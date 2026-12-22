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

  // ----------------------------------------------------------- planejamento
  //
  // `planned` é o prefixo de TUDO do planejamento: itens, ocorrências e
  // relatório. Confirmar uma ocorrência muda os três, e invalidar o prefixo
  // inteiro numa chamada é mais simples que lembrar de cada folha.
  planned: (wsId: string) => ['workspaces', wsId, 'planned'] as const,
  plannedItems: (wsId: string, includeInactive: boolean) =>
    ['workspaces', wsId, 'planned', 'items', { includeInactive }] as const,
  plannedOccurrences: (wsId: string, range: { from: string; to: string }) =>
    ['workspaces', wsId, 'planned', 'occurrences', range] as const,
  plannedOverdue: (wsId: string) => ['workspaces', wsId, 'planned', 'overdue'] as const,
  plannedVsActual: (wsId: string, month: string) =>
    ['workspaces', wsId, 'planned', 'vs-actual', month] as const,

  // ------------------------------------------- previsão, poupança e metas
  //
  // `forecast` e `goals` são prefixos separados, mas quase tudo invalida os
  // dois: um aporte muda a meta E o plano de poupança, e confirmar um previsto
  // muda a previsão E possivelmente uma meta. Quem escreve invalida ambos.
  forecast: (wsId: string) => ['workspaces', wsId, 'forecast'] as const,
  forecastComparison: (wsId: string, months: number, from?: string) =>
    ['workspaces', wsId, 'forecast', 'comparison', { months, from }] as const,
  savingsPlan: (wsId: string) => ['workspaces', wsId, 'forecast', 'savings-plan'] as const,
  savingsStatus: (wsId: string, months: number) =>
    ['workspaces', wsId, 'forecast', 'savings-status', { months }] as const,

  goals: (wsId: string) => ['workspaces', wsId, 'goals'] as const,
  goalsList: (wsId: string, includeCompleted: boolean) =>
    ['workspaces', wsId, 'goals', 'list', { includeCompleted }] as const,
  goalProjection: (wsId: string, goalId: string) =>
    ['workspaces', wsId, 'goals', goalId, 'projection'] as const,

  // ------------------------------------------- notificações e tempo real
  //
  // Sem `wsId`: o sino é do usuário, não do espaço (§7.14).
  notifications: () => ['notifications'] as const,
  notificationList: (unreadOnly: boolean) => ['notifications', 'list', { unreadOnly }] as const,
  notificationUnread: () => ['notifications', 'unread'] as const,

  // --------------------------------- orçamentos, dashboard e relatórios
  budgets: (wsId: string) => ['workspaces', wsId, 'budgets'] as const,
  budgetsByMonth: (wsId: string, month: string) => ['workspaces', wsId, 'budgets', month] as const,

  // ----------------------------------------------------- cartão de crédito
  //
  // `cards` é o prefixo de TUDO do cartão: cartões, faturas e a fatura aberta.
  // Um pagamento muda os três de uma vez (a fatura paga, a seguinte pelo saldo
  // anterior, e o limite), e invalidar o prefixo é mais seguro que lembrar de
  // cada folha.
  cards: (wsId: string) => ['workspaces', wsId, 'cards'] as const,
  creditCards: (wsId: string) => ['workspaces', wsId, 'cards', 'list'] as const,
  creditCard: (wsId: string, accountId: string) =>
    ['workspaces', wsId, 'cards', accountId] as const,
  invoices: (wsId: string, accountId: string) =>
    ['workspaces', wsId, 'cards', accountId, 'invoices'] as const,
  invoice: (wsId: string, invoiceId: string) =>
    ['workspaces', wsId, 'cards', 'invoice', invoiceId] as const,

  // --------------------------------------------------- importação e regras
  importsRoot: (wsId: string) => ['workspaces', wsId, 'imports'] as const,
  imports: (wsId: string) => ['workspaces', wsId, 'imports', 'list'] as const,
  import: (wsId: string, importId: string) => ['workspaces', wsId, 'imports', importId] as const,
  rules: (wsId: string) => ['workspaces', wsId, 'rules'] as const,

  reports: (wsId: string) => ['workspaces', wsId, 'reports'] as const,
  report: (wsId: string, name: string, params: Record<string, unknown>) =>
    ['workspaces', wsId, 'reports', name, params] as const,

  // --------------------------------------------------- sugestões (etapa 11)
  //
  // Prefixo próprio porque o que invalida as sugestões é quase tudo: criar
  // previsto tira uma recorrência da lista, criar regra tira uma regra,
  // categorizar lançamento muda o que o histórico ensina. Quem escreve
  // invalida o prefixo inteiro em vez de adivinhar qual folha mudou.
  suggestions: (wsId: string) => ['workspaces', wsId, 'suggestions'] as const,
  suggestionList: (wsId: string, params: Record<string, unknown>) =>
    ['workspaces', wsId, 'suggestions', 'list', params] as const,
} as const;
