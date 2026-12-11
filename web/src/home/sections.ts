import './sections.css';
import { openDetails, play, setFavourite } from '../api/actions';
import { h, icon } from '../ui/dom';
import { cached, HOME_TTL, peek } from '../api/cache';
import { backdropOf, chain, logoOf, primaryOf, sources } from '../ui/images';
import { isNewItem, subLine } from '../ui/cards';
import { toggleButton } from '../ui/toggle';
import { spotlightKicker } from './freshness';
import type { RenderedRow } from './rowView';
import type { RowContext, RowDef } from './rows';
import type { JfItem } from '../types';

function lazySection(section: HTMLElement, load: () => Promise<void>): () => void {
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      void load();
    }
  }, { rootMargin: '600px 0px' });
  io.observe(section);
  return () => io.disconnect();
}

function logoOrTitle(item: JfItem, title: string, cls: string): HTMLElement {
  const text = () => h('span', { class: `${cls} ${cls}-text` }, title);
  const img = h('img', { class: cls, alt: title, loading: 'lazy', decoding: 'async' }) as HTMLImageElement;
  return chain(img, sources([logoOf(item, 480), item.Id, 'Logo', 480]), () => img.replaceWith(text())) ? img : text();
}

// ── New this week (bento) ─────────────────────────────────────────────────────────────────────────────────────────

export function renderBento(def: RowDef, ctx: RowContext): RenderedRow {
  const grid = h('div', { class: 'tide-bento' });
  const section = h('section', { class: 'tide-row tide-row-bento', 'data-row': def.id }, h('div', { class: 'tide-row-head' }, h('h2', { class: 'tide-row-title' }, def.title(ctx))), grid);
  let disposed = false;
  const show = (list: JfItem[]) => {
    if (list.length < 3) { section.hidden = true; return; }
    grid.dataset.count = String(list.length);
    grid.replaceChildren(...list.map((item, i) => {
      const w = i === 0 ? 1280 : 720;
      const art = h('img', { class: 'tide-bento-art', alt: '', loading: 'lazy', decoding: 'async' }) as HTMLImageElement;
      const hasArt = chain(art, sources([backdropOf(item, w), item.Id, 'Backdrop/0', w], [primaryOf(item, 720), item.Id, 'Primary', 720]), () => art.remove());
      return h('a', { class: `tide-bento-tile tide-bento-${i}`, href: '#', 'data-id': item.Id, 'aria-label': item.Name,
        onclick: (e: Event) => { e.preventDefault(); void openDetails(item.Id); } },
        h('span', { class: 'tide-card-shadow', 'aria-hidden': 'true' }),
        hasArt ? art : null, logoOrTitle(item, item.Name, 'tide-bento-logo'), h('span', { class: 'tide-chip tide-chip-w tide-bento-new' }, 'NEW'));
    }));
  };
  const ready = peek<JfItem[]>(`row:${def.id}`, HOME_TTL);
  if (ready) { show(ready.v); return { el: section, dispose: () => { disposed = true; } }; }
  const stop = lazySection(section, async () => {
    try {
      const list = await cached(`row:${def.id}`, HOME_TTL, () => def.fetch(ctx));
      if (disposed) return;
      show(list);
    } catch (e) {
      console.warn('[Tide] new this week failed', e);
      section.hidden = true;
    }
  });
  return { el: section, dispose: () => { disposed = true; stop(); } };
}

// ── Mid-page Spotlight (editorial featured pick with in-place shuffle) ────────────────────────────────────────────

export function renderSpotlight(def: RowDef, ctx: RowContext): RenderedRow {
  const card = h('div', { class: 'tide-spot-card' });
  const section = h('section', { class: 'tide-row tide-row-spot', 'data-row': def.id, 'aria-label': 'Spotlight' }, card);
  let disposed = false;
  let picks: JfItem[] = [];
  let idx = 0;

  const paint = (i: number) => {
    const item = picks[i];
    if (!item) return;
    idx = i;
    const art = h('img', { class: 'tide-spot-art', alt: '', loading: 'lazy', decoding: 'async' }) as HTMLImageElement;
    const hasArt = chain(art, sources([backdropOf(item, 1280), item.Id, 'Backdrop/0', 1280], [primaryOf(item, 900), item.Id, 'Primary', 900]), () => art.remove());
    const kicker = h('div', { class: 'tide-spot-kick' },
      isNewItem(item, ctx.newDays) ? h('span', { class: 'tide-chip tide-chip-w' }, 'NEW') : null,
      h('span', {}, spotlightKicker(item, i)));
    const metaParts: (Node | string)[] = [];
    const sub = subLine(item);
    if (sub) metaParts.push(h('span', {}, sub));
    if (item.CommunityRating) {
      if (metaParts.length) metaParts.push(h('span', { class: 'tide-hero-dot', 'aria-hidden': 'true' }, '·'));
      metaParts.push(h('span', {}, icon('star', 'tide-star'), ` ${item.CommunityRating.toFixed(1)}`));
    }
    const meta = h('div', { class: 'tide-spot-meta' }, ...metaParts);
    const desc = item.Overview ? h('p', { class: 'tide-spot-desc' }, item.Overview) : null;
    const fav = toggleButton({
      icon: 'favorite', label: 'Favourite', on: !!item.UserData?.IsFavorite, cls: 'tide-fav-toggle tide-spot-ib',
      save: (on) => setFavourite(item.Id, on),
      onChange: (on) => { item.UserData = { ...item.UserData, IsFavorite: on }; },
    });
    const shuffleBtn = picks.length > 1
      ? h('button', {
        class: 'tide-ib tide-spot-ib tide-spot-next', type: 'button',
        'aria-label': 'Show another pick', title: 'Another pick',
        onclick: () => paint((idx + 1) % picks.length),
      }, icon('shuffle'))
      : null;
    const acts = h('div', { class: 'tide-spot-acts' },
      h('button', { class: 'tide-btn tide-btn-w', type: 'button', onclick: () => void play(item.Id) }, icon('play_arrow'), 'Play'),
      h('button', { class: 'tide-btn', type: 'button', onclick: () => void openDetails(item.Id) }, icon('info'), 'More info'),
      fav, shuffleBtn);
    const body = h('div', { class: 'tide-spot-body' }, kicker, logoOrTitle(item, item.Name, 'tide-spot-logo'), meta, desc, acts);
    card.replaceChildren(
      h('div', { class: 'tide-spot-bg', 'aria-hidden': 'true' }, hasArt ? art : null, h('div', { class: 'tide-spot-shade' })),
      body);
  };

  const show = (list: JfItem[]) => {
    if (!list.length) { section.hidden = true; return; }
    section.hidden = false;
    picks = list;
    paint(0);
  };

  const ready = peek<JfItem[]>(`row:${def.id}`, HOME_TTL);
  if (ready) { show(ready.v); return { el: section, dispose: () => { disposed = true; } }; }
  const stop = lazySection(section, async () => {
    try {
      const list = await cached(`row:${def.id}`, HOME_TTL, () => def.fetch(ctx));
      if (disposed) return;
      show(list);
    } catch (e) {
      console.warn('[Tide] spotlight failed', e);
      section.hidden = true;
    }
  });
  return { el: section, dispose: () => { disposed = true; stop(); } };
}
