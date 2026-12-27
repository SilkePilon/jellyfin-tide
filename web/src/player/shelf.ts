import { getEpisodes, getItem, getSeasons } from '../api/item';
import { renderEpisodes } from '../details/episodes';
import { sortSeasons } from '../details/logic';
import { h } from '../ui/dom';
import { focusCard } from '../home/scroller';

export interface Shelf { el: HTMLElement; open(): void; close(): void; isOpen(): boolean; setEpisode(seriesId: string, currentId: string): Promise<void>;
  /** ←/→ move between the episodes (starting at the one playing), Enter / Space play the focused one. True when used. */
  key(k: string): boolean; dispose(): void }

export function createShelf(onOpenChange: (open: boolean) => void): Shelf {
  const el = h('div', { class: 'tide-pshelf', 'aria-hidden': 'true' });
  let open = false;
  let disposeRow: (() => void) | null = null;
  let key = '';
  return {
    el,
    open() { if (open) return; open = true; el.classList.add('open'); el.removeAttribute('aria-hidden'); onOpenChange(true); },
    close() { if (!open) return; open = false; el.classList.remove('open'); el.setAttribute('aria-hidden', 'true'); onOpenChange(false); },
    isOpen: () => open,
    async setEpisode(seriesId, currentId) {
      if (key === `${seriesId}/${currentId}`) return;
      key = `${seriesId}/${currentId}`;
      const [seasons, cur] = await Promise.all([getSeasons(seriesId), getItem(currentId)]);
      const sorted = sortSeasons(seasons);
      const idx = Math.max(0, sorted.findIndex((s) => s.IndexNumber === cur.ParentIndexNumber));
      if (!sorted[idx]) return;
      const eps = await getEpisodes(seriesId, sorted[idx]!.Id);
      disposeRow?.();
      const row = renderEpisodes(seriesId, sorted, idx, null, eps, { synopsis: false, current: { id: currentId, tag: 'NOW PLAYING' } });
      disposeRow = row.dispose;
      el.replaceChildren(row.el);
    },
    key(k) {
      const cards = [...el.querySelectorAll<HTMLElement>('.tide-row-track > *')];
      const at = cards.findIndex((c) => c.contains(document.activeElement));
      if (k === 'Enter' || k === ' ') { if (at < 0) return false; (document.activeElement as HTMLElement).click(); return true; } // the card, or a button on it
      if ((k !== 'ArrowLeft' && k !== 'ArrowRight') || !cards.length) return false;
      if (at < 0) {
        const playing = cards.findIndex((c) => c.dataset.id === key.split('/')[1]);
        focusCard(cards[Math.max(0, playing)]!);
      } else {
        const next = cards[at + (k === 'ArrowRight' ? 1 : -1)];
        if (next) focusCard(next);
      }
      return true;
    },
    dispose() { disposeRow?.(); },
  };
}
