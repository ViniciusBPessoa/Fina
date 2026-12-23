'use client';

import { useEffect, useRef, type RefObject } from 'react';

/**
 * O que todo painel por cima da página faz com o foco, num lugar só: recebe,
 * prende e devolve, e trava a rolagem do que está atrás.
 *
 * Os painéis abertos formam uma pilha, porque uma confirmação nasce de dentro de
 * um formulário: só o de cima responde ao Esc e ao Tab, e a página só volta a
 * rolar quando o último fecha.
 */
const stack: symbol[] = [];
let unlock: (() => void) | null = null;

/** Há um painel aberto? Os atalhos de uma tecla não valem por baixo dele. */
export function isModalOpen(): boolean {
  return stack.length > 0;
}

function lock(): () => void {
  const { style } = document.body;
  const { overflow, paddingRight } = style;
  // A barra de rolagem some com a trava; o espaço dela fica, senão a página de
  // trás anda para o lado.
  const bar = window.innerWidth - document.documentElement.clientWidth;
  style.overflow = 'hidden';
  if (bar > 0) style.paddingRight = `${bar}px`;
  return () => {
    style.overflow = overflow;
    style.paddingRight = paddingRight;
  };
}

const FIELDS = 'input, select, textarea';
const STOPS = `a[href], button, ${FIELDS}, summary, [tabindex]`;

function usable(root: Element | null, selector: string): HTMLElement[] {
  return [...(root?.querySelectorAll<HTMLElement>(selector) ?? [])].filter(
    (el) => !el.matches(':disabled, [tabindex="-1"]') && el.getClientRects().length > 0,
  );
}

/**
 * Onde o foco entra: no primeiro CAMPO, e só na falta dele num botão.
 *
 * `[data-modal-content]` tira o "Fechar" do cabeçalho da disputa: quem abria um
 * formulário pelo teclado e apertava Enter para começar o fechava.
 */
function enter(panel: HTMLElement): void {
  if (panel.contains(document.activeElement)) return; // um `autoFocus` já escolheu
  const content = panel.querySelector('[data-modal-content]');
  const target =
    usable(content, FIELDS)[0] ??
    usable(content, STOPS)[0] ??
    usable(panel.querySelector('[data-modal-footer]'), STOPS)[0] ??
    usable(panel, STOPS)[0] ??
    panel;
  target.focus();
}

export function useModal(
  open: boolean,
  onClose: () => void,
  panel: RefObject<HTMLElement | null>,
): void {
  // Quem abre quase sempre passa uma função nova a cada render. Se o efeito
  // dependesse dela, o foco voltaria ao primeiro campo no meio da digitação.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  // Lido no render, e não no efeito: ali um `autoFocus` já teria movido o foco,
  // e o painel devolveria para dentro de si mesmo.
  const opener = useRef<Element | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== 'undefined') {
    opener.current = document.activeElement;
  }
  wasOpen.current = open;

  useEffect(() => {
    if (!open || !panel.current) return;
    const id = Symbol('modal');
    const root = panel.current;
    if (stack.length === 0) unlock = lock();
    stack.push(id);
    enter(root);

    const onKey = (event: KeyboardEvent) => {
      if (stack.at(-1) !== id) return;
      if (event.key === 'Escape') {
        // Sem isto o mesmo Esc fecharia também o painel de baixo, que vira o de
        // cima assim que este sai.
        event.stopImmediatePropagation();
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const stops = usable(root, STOPS);
      const [first, last] = [stops[0], stops.at(-1)];
      const active = document.activeElement;
      const outside = !root.contains(active) || active === root;
      if (!first || !last) {
        event.preventDefault();
      } else if (event.shiftKey && (active === first || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);

    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(id), 1);
      if (stack.length === 0) {
        unlock?.();
        unlock = null;
      }
      // Quem abriu pode ter sumido da tela (a linha apagada): aí o foco vai para
      // o conteúdo, e não para o começo do documento.
      const back = opener.current;
      if (back instanceof HTMLElement && back.isConnected && back !== document.body) back.focus();
      else document.getElementById('conteudo')?.focus({ preventScroll: true });
    };
  }, [open, panel]);
}
