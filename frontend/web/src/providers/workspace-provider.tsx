'use client';

/**
 * O workspace atual (§11).
 *
 * Ele vem da URL (`/w/[wsId]/...`), não de um estado global — e isso é
 * deliberado: a URL é compartilhável, sobrevive a reload e deixa duas abas em
 * espaços diferentes ao mesmo tempo. Um seletor guardado em memória perderia
 * as três coisas.
 *
 * O último usado vai para um cookie, só para escolher o destino do redirect
 * depois do login.
 */

import { createContext, useContext, useEffect } from 'react';
import type { WorkspaceRole } from '@fina/contracts';

export interface WorkspaceContextValue {
  workspaceId: string;
  name: string;
  currency: string;
  /** O papel de QUEM está olhando: é o que habilita ou desabilita cada ação. */
  role: WorkspaceRole;
  /** `false` para VIEWER — usado direto nos botões (UC-029). */
  canEdit: boolean;
  canManage: boolean;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const LAST_WORKSPACE_COOKIE = 'fina_last_ws';

/** O último espaço aberto neste navegador. Só existe no cliente. */
export function lastWorkspaceId(): string | null {
  const match = document.cookie.match(new RegExp(`${LAST_WORKSPACE_COOKIE}=([^;]+)`));
  return match?.[1] ?? null;
}

export function WorkspaceProvider({
  value,
  children,
}: {
  value: WorkspaceContextValue;
  children: React.ReactNode;
}) {
  useEffect(() => {
    // 30 dias, mesmo prazo do refresh: se a sessão morreu, o destino também
    document.cookie = `${LAST_WORKSPACE_COOKIE}=${value.workspaceId}; path=/; max-age=${30 * 24 * 60 * 60}; samesite=lax`;
  }, [value.workspaceId]);

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error('useWorkspace só funciona dentro de /w/[wsId]');
  }
  return context;
}

/** Versão que não explode fora do escopo — para componentes do shell. */
export function useOptionalWorkspace(): WorkspaceContextValue | null {
  return useContext(WorkspaceContext);
}
