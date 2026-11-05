'use client';

import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { QueryProvider } from './query-provider';
import { PrivacyProvider } from './privacy-provider';
import { ThemeProvider } from './theme-provider';

/**
 * O `NuqsAdapter` é o que liga os filtros da URL ao router do Next (§11). Sem
 * ele, `useQueryStates` não tem como escrever na URL e a tela de lançamentos
 * quebra em tempo de execução, não de compilação — por isso ele entra aqui, na
 * raiz, e não na tela que usa.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <PrivacyProvider>
        <NuqsAdapter>
          <QueryProvider>{children}</QueryProvider>
        </NuqsAdapter>
      </PrivacyProvider>
    </ThemeProvider>
  );
}
