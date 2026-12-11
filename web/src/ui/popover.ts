import './overlays.css';
import { h, icon } from './dom';

const VIEW_PAD = 12;
const GAP = 8;
let seq = 0;

/** Active popover (one open at a time) so opening a new menu or re-clicking the same anchor toggles cleanly. */
let activePop: { anchor: HTMLElement; close: () => void } | null = null;

export function menuItem(label: string, iconName: string | null, run: () => void, extra: HTMLElement | null = null): HTMLElement {
  return h('button', { class: 'tide-pop-item', type: 'button', role: 'menuitem', 'data-run': '1', onclick: (e: Event) => { e.preventDefault(); (e.currentTarget as HTMLElement).dispatchEvent(new CustomEvent('tide-pick', { bubbles: true })); run(); } },
    iconName ? icon(iconName) : null, h('span', { class: 'tide-pop-label' }, label), extra);
}

/** Position a fixed popover relative to `anchor`, flipping above when cramped below and clamping inside the viewport. */
export function placePopover(pop: HTMLElement, anchor: HTMLElement, align: 'left' | 'right' = 'left'): void {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  const ar = anchor.getBoundingClientRect();
  const pr = pop.getBoundingClientRect();
  const pw = pr.width || pop.offsetWidth || 224;
  const ph = pr.height || pop.offsetHeight || 200;

  const spaceBelow = vh - ar.bottom - GAP - VIEW_PAD;
  const spaceAbove = ar.top - GAP - VIEW_PAD;
  const up = spaceBelow < Math.min(ph, 220) && spaceAbove > spaceBelow;
  pop.classList.toggle('tide-pop-up', up);

  const availH = Math.max(120, Math.floor(up ? spaceAbove : spaceBelow));
  pop.style.maxHeight = `${Math.min(420, availH)}px`;

  const top = up
    ? Math.max(VIEW_PAD, Math.round(ar.top - GAP - Math.min(ph, availH)))
    : Math.max(VIEW_PAD, Math.round(ar.bottom + GAP));
  const rawLeft = align === 'right' ? ar.right - pw : ar.left;
  const left = Math.max(VIEW_PAD, Math.min(vw - VIEW_PAD - pw, Math.round(rawLeft)));

  pop.style.top = `${top}px`;
  pop.style.left = `${left}px`;
}

export function openPopover(anchor: HTMLElement, content: HTMLElement, opts: { align?: 'left' | 'right'; onClose?: () => void } = {}): () => void {
  // Re-clicking the same open anchor toggles it closed instead of stacking duplicate menus.
  if (activePop) {
    const same = activePop.anchor === anchor;
    activePop.close();
    if (same) return () => {};
  }

  const align = opts.align ?? 'left';
  const id = `tide-pop-${++seq}`;
  const pop = h('div', { id, class: `tide-pop tide-pop-${align}`, role: 'menu' }, content);
  document.body.append(pop);
  anchor.setAttribute('aria-expanded', 'true');
  anchor.setAttribute('aria-controls', id);

  placePopover(pop, anchor, align);

  const items = () => [...pop.querySelectorAll<HTMLElement>('[role=menuitem]:not([disabled])')];
  let closed = false;
  let typeBuf = '';
  let typeTimer: ReturnType<typeof setTimeout> | undefined;

  const close = (restoreFocus = true) => {
    if (closed) return;
    closed = true;
    if (activePop?.anchor === anchor) activePop = null;
    if (typeTimer !== undefined) clearTimeout(typeTimer);
    pop.remove();
    anchor.setAttribute('aria-expanded', 'false');
    anchor.removeAttribute('aria-controls');
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('scroll', onScroll, true);
    opts.onClose?.();
    if (restoreFocus && anchor.isConnected) anchor.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    if (e.key === 'Tab') { close(false); return; }
    const list = items();
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length];
      if (next) { e.preventDefault(); next.focus(); }
      return;
    }
    if (e.key === 'Home') { e.preventDefault(); list[0]!.focus(); return; }
    if (e.key === 'End') { e.preventDefault(); list[list.length - 1]!.focus(); return; }
    // Typeahead: typing letters jumps to the next matching menu item.
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      typeBuf += e.key.toLowerCase();
      if (typeTimer !== undefined) clearTimeout(typeTimer);
      typeTimer = setTimeout(() => { typeBuf = ''; }, 500);
      const start = i >= 0 ? i + 1 : 0;
      const ordered = [...list.slice(start), ...list.slice(0, start)];
      const match = ordered.find((el) => (el.textContent ?? '').trim().toLowerCase().startsWith(typeBuf));
      if (match) match.focus();
    }
  };
  const onDown = (e: Event) => {
    const t = e.target as Node;
    if (!pop.contains(t) && !anchor.contains(t)) close(false);
  };
  const onResize = () => {
    if (!anchor.isConnected) { close(false); return; }
    placePopover(pop, anchor, align);
  };
  const onScroll = (e: Event) => {
    if (pop.contains(e.target as Node)) return;
    close(false);
  };

  // Prevent wheel events inside a scrollable popover from reaching stock videoosd volume handlers.
  pop.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  pop.addEventListener('click', (e) => e.stopPropagation());
  pop.addEventListener('tide-pick', () => close(true));
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onDown, true);
  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('scroll', onScroll, { capture: true, passive: true });

  activePop = { anchor, close: () => close(false) };
  (pop.querySelector<HTMLElement>('[role=menuitem][aria-current="true"]') ?? items()[0])?.focus();
  return () => close(true);
}
