'use client';

/**
 * Registra o service worker (etapa 11).
 *
 * SÓ EM PRODUÇÃO, e isso não é cautela exagerada: em desenvolvimento o Next
 * serve os módulos por HMR, e um service worker cacheando `/_next/static`
 * entrega a versão anterior de um arquivo que acabou de mudar. O sintoma é
 * uma edição que "não faz efeito" — e meia hora procurando o erro no código
 * certo.
 *
 * O componente não renderiza nada. Ele existe como componente, e não como
 * chamada solta no layout, porque registrar precisa de `useEffect`: o
 * `navigator` não existe durante a renderização no servidor.
 */

import { useEffect } from 'react';

export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;

    // Depois do `load`: registrar durante o carregamento disputa banda com os
    // arquivos de que a primeira tela precisa.
    const register = () => {
      void navigator.serviceWorker.register('/sw.js').catch(() => {
        // Falhar aqui não pode quebrar nada: sem service worker a aplicação
        // funciona igual, só não abre offline.
      });
    };

    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });

    return () => window.removeEventListener('load', register);
  }, []);

  return null;
}
