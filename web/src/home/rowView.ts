import { h, icon } from '../ui/dom';
import { cached, HOME_TTL, peek } from '../api/cache';
import { posterCard, squareCard, wideCard } from '../ui/cards';
import { createScroller } from './scroller';
import { renderBento, renderSpotlight } from './sections';
import type { RowContext, RowDef } from './rows';
import type { JfItem } from '../types';

function card(def: RowDef, item: JfItem, ctx: RowContext): HTMLElement {
  if (def.kind === 'poster') return posterCard(item, { newDays: ctx.newDays });
  if (def.kind === 'square') return squareCard(item);
  if (def.kind === 'round') return squareCard(item, true);
  return wideCard(item, {
    newDays: ctx.newDays,
    context: def.id === 'continue' || def.id === 'nextUp',
  });
}

/** Cache key of a row's items. Keyed by title too: genre rows change genre between visits unless pinned. */
export function rowKey(def: RowDef, ctx: RowContext): string {
  return def.kind === 'custom' ? `row:${def.id}` : `row:${def.id}:${def.title(ctx)}`;
}

/** Fetch a row's items before it is rendered (same cache entry): it then appears complete, with no skeleton. */
export function warmRow(def: RowDef, ctx: RowContext): void {
  if (def.title(ctx)) void cached(rowKey(def, ctx), HOME_TTL, () => def.fetch(ctx)).catch(() => {});
}

const SKELETONS = 6;

export interface RenderedRow { el: HTMLElement; dispose(): void }

/** Renders a lazy section. `dispose` disconnects its observers (call before rebuilding / on unmount). */
export function renderRow(def: RowDef, ctx: RowContext): RenderedRow {
  if (def.id === 'newThisWeek') return renderBento(def, ctx);
  if (def.id === 'spotlight') return renderSpotlight(def, ctx);

  const titleText = def.title(ctx);
  const scroller = createScroller(`tide-row-${def.kind}`);
  const { track } = scroller;
  const header = h('div', { class: 'tide-row-head' },
    def.link ? h('a', { class: 'tide-row-title', href: def.link }, titleText, icon('chevron_right')) : h('h2', { class: 'tide-row-title' }, titleText));
  const section = h('section', { class: `tide-row tide-row-kind-${def.kind}`, 'data-row': def.id }, header, scroller.el);
  if (!titleText) section.hidden = true;
  let disposed = false;

  const key = rowKey(def, ctx);
  const show = (list: JfItem[]) => {
    if (!list.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    track.replaceChildren(...list.map((i) => card(def, i, ctx)));
    scroller.sync();
  };
  const load = async () => {
    const skCls = def.kind === 'poster' ? 'tide-row-skeleton tide-row-skeleton-poster' : 'tide-row-skeleton';
    track.replaceChildren(...Array.from({ length: SKELETONS }, () => h('div', { class: skCls, 'aria-hidden': 'true' })));
    try {
      const list = await cached(key, HOME_TTL, () => def.fetch(ctx));
      if (disposed) return;
      show(list);
    } catch (e) {
      console.warn(`[Tide] row ${def.id} failed`, e);
      track.replaceChildren(h('div', { class: 'tide-row-error' }, "Couldn't load · ", h('button', { onclick: () => void load() }, 'Retry')));
    }
  };

  // Data still cached from a moment ago (back from a details page): render now, no skeleton frame, no observer.
  const ready = titleText ? peek<JfItem[]>(key, HOME_TTL) : null;
  if (ready) {
    show(ready.v);
    return { el: section, dispose: () => { disposed = true; scroller.dispose(); } };
  }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      void load();
    }
  }, { rootMargin: '600px 0px' });
  io.observe(section);
  return {
    el: section,
    dispose: () => {
      disposed = true;
      io.disconnect();
      scroller.dispose();
    },
  };
}
