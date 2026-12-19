import { useEffect } from 'react';

const CLOSE_BUTTON_SELECTORS = [
  'button[aria-label*="Cerrar" i]',
  'button[aria-label*="Cancelar" i]',
  'button[title*="Cerrar" i]',
  'button[aria-label*="Close" i]',
].join(', ');

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Pure helper to determine the next focus index inside a focus-trapped dialog.
 * Returns -1 when the dialog has no focusable elements, or the target index to focus
 * if focus should wrap (otherwise returns null so native Tab order runs normally).
 */
export function computeTrapFocusTarget(
  count: number,
  currentIndex: number,
  shiftKey: boolean
): number | null {
  if (count <= 0) return -1;
  if (count === 1) return 0;
  if (currentIndex === -1) return shiftKey ? count - 1 : 0;
  if (shiftKey && currentIndex === 0) return count - 1;
  if (!shiftKey && currentIndex === count - 1) return 0;
  return null;
}

function getVisibleDialogs(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
  ).filter((el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed');
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hasAttribute('disabled') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      (el.offsetParent !== null || getComputedStyle(el).position === 'fixed')
  );
}

/**
 * Listens globally for Escape and Tab inside open modal dialogs
 * (`[role="dialog"][aria-modal="true"]`):
 * - Escape closes the topmost dialog via its accessible close button (respecting disabled guards).
 * - Tab / Shift+Tab keeps keyboard focus trapped inside the topmost dialog.
 * - Restores focus to the triggering element after the last dialog closes.
 */
export function useGlobalModalEscape(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    let lastOpener: HTMLElement | null = null;
    let hadOpenDialog = getVisibleDialogs().length > 0;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;

      const dialogs = getVisibleDialogs();
      if (dialogs.length === 0) return;

      const topDialog = dialogs[dialogs.length - 1];

      if (event.key === 'Tab') {
        const focusables = getFocusableElements(topDialog);
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const active = document.activeElement as HTMLElement | null;
        const currentIndex = active ? focusables.indexOf(active) : -1;
        const target = computeTrapFocusTarget(focusables.length, currentIndex, event.shiftKey);
        if (target !== null && focusables[target]) {
          event.preventDefault();
          focusables[target].focus();
        }
        return;
      }

      if (event.key !== 'Escape') return;

      // 1. Prefer explicit aria-label / title close button inside topmost dialog
      const closeBtn = Array.from(
        topDialog.querySelectorAll<HTMLButtonElement>(CLOSE_BUTTON_SELECTORS)
      ).find((btn) => !btn.disabled && btn.offsetParent !== null);

      if (closeBtn) {
        event.preventDefault();
        closeBtn.click();
        return;
      }

      // 2. Fallback to a visible button whose exact label is Cerrar / Cancelar
      const textCloseBtn = Array.from(topDialog.querySelectorAll<HTMLButtonElement>('button')).find(
        (btn) => {
          if (btn.disabled || btn.offsetParent === null) return false;
          const label = btn.textContent?.trim().toLowerCase() ?? '';
          return label === 'cerrar' || label === 'cancelar';
        }
      );

      if (textCloseBtn) {
        event.preventDefault();
        textCloseBtn.click();
      }
    };

    const observer = new MutationObserver(() => {
      const hasOpenDialog = getVisibleDialogs().length > 0;
      if (!hadOpenDialog && hasOpenDialog) {
        const active = document.activeElement;
        if (active instanceof HTMLElement && active !== document.body) {
          lastOpener = active;
        }
      } else if (hadOpenDialog && !hasOpenDialog) {
        if (lastOpener && lastOpener.isConnected) {
          lastOpener.focus();
        }
        lastOpener = null;
      }
      hadOpenDialog = hasOpenDialog;
    });

    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      observer.disconnect();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
}
