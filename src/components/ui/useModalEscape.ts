import { useEffect, useRef } from 'react';

type ModalScope = { dialog?: HTMLElement; opener?: HTMLElement | null };
const escapeStacks = new WeakMap<EventTarget, ModalScope[]>();

const focusable = 'button, a[href], input, select, textarea, audio[controls], [tabindex], [contenteditable="true"]';

function tabStops(dialog: HTMLElement): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>(focusable)].filter(element =>
    element.tabIndex >= 0 && !element.matches(':disabled') &&
    !element.closest('[inert], [aria-hidden="true"]') && element.getClientRects().length > 0
  );
}

function focusIn(dialog: HTMLElement) {
  (tabStops(dialog)[0] ?? dialog).focus();
}

export function listenForModalEscape(target: EventTarget, onClose: () => void, dialog?: HTMLElement) {
  const stack = escapeStacks.get(target) ?? [];
  escapeStacks.set(target, stack);
  const scope: ModalScope = { dialog, opener: dialog?.ownerDocument.activeElement as HTMLElement | null };
  const childIndex = dialog ? stack.findIndex(item => item.dialog && dialog.contains(item.dialog)) : -1;
  if (childIndex === -1) stack.push(scope);
  else stack.splice(childIndex, 0, scope);
  if (dialog && stack.at(-1) === scope) focusIn(dialog);

  const handleKey = (event: Event) => {
    if (event.defaultPrevented || stack.at(-1) !== scope) return;
    const { key, shiftKey } = event as KeyboardEvent;
    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (key === 'Tab' && dialog) {
      const targets = tabStops(dialog);
      const index = targets.indexOf(dialog.ownerDocument.activeElement as HTMLElement);
      const boundary = shiftKey ? index <= 0 : index === -1 || index === targets.length - 1;
      if (boundary) {
        event.preventDefault();
        ((shiftKey ? targets.at(-1) : targets[0]) ?? dialog).focus();
      }
    }
  };
  target.addEventListener('keydown', handleKey, { capture: true });
  return () => {
    target.removeEventListener('keydown', handleKey, { capture: true });
    const wasTop = stack.at(-1) === scope;
    const index = stack.indexOf(scope);
    if (index !== -1) stack.splice(index, 1);
    if (!dialog || !wasTop) return;
    const parent = stack.at(-1)?.dialog;
    if (scope.opener?.isConnected && (!parent || parent.contains(scope.opener))) scope.opener.focus();
    else if (parent) focusIn(parent);
  };
}

export function useModalEscape<Element extends HTMLElement = HTMLDivElement>(isOpen: boolean, onClose: () => void) {
  const dialog = useRef<Element>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!isOpen) return;
    return listenForModalEscape(window, () => closeRef.current(), dialog.current ?? undefined);
  }, [isOpen]);
  return dialog;
}
