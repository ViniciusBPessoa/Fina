'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

/**
 * Ocultar valores — o "olho" do Nubank.
 *
 * O estado vive no atributo `data-privacy` do `<html>`, e não numa prop
 * passada para baixo: quem esconde os números é o CSS (`globals.css`), sobre
 * todo elemento marcado com `data-money`. Assim alternar não re-renderiza
 * nenhuma tela, e o script do `layout.tsx` consegue aplicar o modo antes da
 * primeira pintura.
 *
 * Fica no aparelho (localStorage), e não na conta, de propósito: esconder os
 * valores é sobre ONDE a pessoa está — o celular no ônibus — e não sobre quem
 * ela é. No computador de casa ela quer ver.
 */

const STORAGE_KEY = 'fina-privacy';

interface PrivacyContextValue {
  hidden: boolean;
  toggle: () => void;
  setHidden: (hidden: boolean) => void;
}

const PrivacyContext = createContext<PrivacyContextValue | null>(null);

function apply(hidden: boolean): void {
  if (hidden) document.documentElement.setAttribute('data-privacy', 'on');
  else document.documentElement.removeAttribute('data-privacy');
}

export function PrivacyProvider({ children }: { children: React.ReactNode }) {
  const [hidden, setHiddenState] = useState(false);

  useEffect(() => {
    try {
      setHiddenState(window.localStorage.getItem(STORAGE_KEY) === 'on');
    } catch {
      // armazenamento bloqueado: começa com os valores à mostra
    }
  }, []);

  const setHidden = useCallback((next: boolean) => {
    setHiddenState(next);
    apply(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? 'on' : 'off');
    } catch {
      // sem armazenamento a escolha vale só até recarregar
    }
  }, []);

  const toggle = useCallback(() => {
    setHidden(document.documentElement.getAttribute('data-privacy') !== 'on');
  }, [setHidden]);

  return (
    <PrivacyContext.Provider value={{ hidden, toggle, setHidden }}>
      {children}
    </PrivacyContext.Provider>
  );
}

export function usePrivacy(): PrivacyContextValue {
  const context = useContext(PrivacyContext);
  if (!context) throw new Error('usePrivacy precisa estar dentro de PrivacyProvider');
  return context;
}
