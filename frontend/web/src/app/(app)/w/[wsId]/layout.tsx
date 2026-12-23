import { WorkspaceGate } from '@/features/workspaces/workspace-gate';
import { titled } from '@/lib/page-title';

/** O título do Início. As telas de dentro trazem o delas. */
export const metadata = titled('Início');

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return <WorkspaceGate>{children}</WorkspaceGate>;
}
