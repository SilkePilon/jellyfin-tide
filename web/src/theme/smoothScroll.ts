import type { ClientConfig } from '../types';

export const WHEEL_MS = 320;
const LINE_PX = 40;

/** Discrete mouse-wheel notch (lines/pages, or a whole-pixel delta ≥ 50). Trackpads send small/fractional deltas. */
export function isMouseNotch(e: WheelEvent): boolean {
  if (e.deltaMode !== 0) return true;
  const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  return Math.abs(d) >= 50 && Number.isInteger(e.deltaY) && Number.isInteger(e.deltaX);
}

export function wheelPixels(e: WheelEvent, el: HTMLElement, axis: 'x' | 'y'): number {
  const raw = axis === 'y' && !e.shiftKey ? e.deltaY : (e.deltaX || e.deltaY);
  if (e.deltaMode === 1) return raw * LINE_PX;
  if (e.deltaMode === 2) return raw * (axis === 'y' ? el.clientHeight : el.clientWidth) * 0.9;
  return raw;
}

function canScroll(el: Element, axis: 'x' | 'y', dir: number): boolean {
  const h = el as HTMLElement;
  const isRoot = el === document.scrollingElement || el === document.documentElement || el === document.body;
  if (!isRoot) {
    const o = getComputedStyle(h)[axis === 'y' ? 'overflowY' : 'overflowX'];
    if (!/(auto|scroll|overlay)/.test(o)) return false;
  }
  const size = axis === 'y' ? h.scrollHeight - h.clientHeight : h.scrollWidth - h.clientWidth;
  if (size <= 1) return false;
  const pos = axis === 'y' ? h.scrollTop : h.scrollLeft;
  return dir > 0 ? pos < size - 1 : pos > 0;
}

/** Nearest ancestor (inclusive) that can scroll further in `dir`; at-limit areas pass the scroll on. */
export function scrollTarget(start: Element | null, axis: 'x' | 'y', dir: number): HTMLElement | null {
  for (let el = start; el; el = el.parentElement) {
    // body/html never scroll themselves in standards mode (12.4 gives body `overflow: auto`): use the document.
    if (el === document.body || el === document.documentElement) break;
    if (canScroll(el, axis, dir)) return el as HTMLElement;
  }
  const root = (document.scrollingElement ?? document.documentElement) as HTMLElement | null;
  return root && canScroll(root, axis, dir) ? root : null;
}

/**
 * Native browser scrolling runs on the compositor thread without blocking on JS wheel handlers.
 * Kept as a no-op entry point for backwards compatibility with older configs/callers.
 */
export function initSmoothScroll(_cfg: ClientConfig): () => void {
  document.documentElement.classList.remove('tide-smooth');
  return () => {};
}
