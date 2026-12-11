import { h } from '../ui/dom';

/** Gap (px) between a player menu and its anchor button, matching `ui/popover.ts`. */
export const MENU_GAP = 8;

/** A popover above the player's control row (Settings, Subtitles). Its right edge lines up with its button's. */
export interface PlayerMenu { el: HTMLElement; open(anchor: HTMLElement | null): void; close(): void; isOpen(): boolean }

/** CSS `right` (px) for a menu in `container` whose right edge should meet `anchor`'s right edge. */
export function rightOffset(container: DOMRect, anchor: DOMRect, gutter = 16): number {
  return Math.max(gutter, Math.round(container.right - anchor.right));
}

/** CSS `bottom` (px) for a menu in `container` that should sit `gap` px above `anchor`. */
export function bottomOffset(container: DOMRect, anchor: DOMRect, gap = MENU_GAP): number {
  return Math.max(gap, Math.round(container.bottom - anchor.top + gap));
}

export function createMenu(cls: string, label: string, onOpenChange: (open: boolean) => void): PlayerMenu {
  const el = h('div', { class: `tide-pmenu ${cls}`, role: 'dialog', 'aria-label': label, 'aria-hidden': 'true' });
  // Clicks inside never reach the player root (which would toggle play / close menus).
  el.addEventListener('click', (e) => e.stopPropagation());
  let open = false;
  let lastAnchor: HTMLElement | null = null;
  const place = (anchor: HTMLElement | null) => {
    const box = el.parentElement;
    if (!anchor || !box) return;
    const br = box.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    el.style.right = `${rightOffset(br, ar)}px`;
    if (ar.height > 0 || ar.top > 0) el.style.bottom = `${bottomOffset(br, ar)}px`;
  };
  const onResize = () => { if (open && lastAnchor?.isConnected) place(lastAnchor); };
  return {
    el,
    open(anchor) {
      if (lastAnchor && lastAnchor !== anchor) lastAnchor.setAttribute('aria-expanded', 'false');
      lastAnchor = anchor;
      place(anchor);
      anchor?.setAttribute('aria-expanded', 'true');
      if (open) return;
      open = true;
      el.classList.add('open');
      el.removeAttribute('aria-hidden');
      window.addEventListener('resize', onResize, { passive: true });
      onOpenChange(true);
    },
    close() {
      if (!open) return;
      open = false;
      window.removeEventListener('resize', onResize);
      lastAnchor?.setAttribute('aria-expanded', 'false');
      lastAnchor = null;
      el.classList.remove('open');
      el.setAttribute('aria-hidden', 'true');
      onOpenChange(false);
    },
    isOpen: () => open,
  };
}
