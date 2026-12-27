import { getItem, getNextUp, getResumeEpisode, getSeasons } from '../api/item';
import { getQuality } from '../api/tide';
import { pageBackdrops } from '../ui/images';

/** A pointer resting on a card this long probably means a click is coming. */
export const DWELL_MS = 65;
const CARDS = '.tide-card[data-id]:not(.tide-wide-epmode), .tide-bento-tile[data-id]';

/** Start everything a details page needs. All of it is cached (api/item.ts), so the page picks up the same requests. */
export async function warmDetails(id: string, full = true): Promise<void> {
  try {
    if (full) void getQuality([id]).catch(() => {});
    const item = await getItem(id);
    const bg = pageBackdrops(item)[0];
    if (bg) new Image().src = bg;
    if (!full || item.Type !== 'Series') return;
    await Promise.allSettled([getResumeEpisode(id), getNextUp(id), getSeasons(id)]);
  } catch { /* the page itself reports errors */ }
}

/**
 * Mouse only: resting on a card loads its item and backdrop, pressing it loads the rest, so the page is ready when the
 * click lands. Touch has no such hint (every swipe starts with a press); there the route change starts the loading.
 */
export function initWarmOnHover(): () => void {
  const c = (navigator as unknown as { connection?: { saveData?: boolean } }).connection;
  if (c?.saveData) return () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over: string | null = null;
  const idAt = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>(CARDS)?.dataset.id ?? null;
  const onOver = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const id = idAt(e);
    if (id === over) return;
    over = id;
    if (timer) clearTimeout(timer);
    timer = id ? setTimeout(() => void warmDetails(id, false), DWELL_MS) : undefined;
  };
  const onDown = (e: PointerEvent) => {
    const id = e.pointerType === 'mouse' && e.button === 0 ? idAt(e) : null;
    if (id && !(e.target as Element).closest('button, [role="button"]')) void warmDetails(id);
  };
  document.addEventListener('pointerover', onOver, { passive: true });
  document.addEventListener('pointerdown', onDown, { passive: true });
  return () => {
    if (timer) clearTimeout(timer);
    document.removeEventListener('pointerover', onOver);
    document.removeEventListener('pointerdown', onDown);
  };
}
