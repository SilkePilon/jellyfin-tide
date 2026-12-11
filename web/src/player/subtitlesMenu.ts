import { h, icon } from '../ui/dom';
import { createMenu, type PlayerMenu } from './menu';
import type { Track } from './tracks';

export type SubSize = 'S' | 'M' | 'L' | 'XL';
export const SIZES: SubSize[] = ['S', 'M', 'L', 'XL'];
export const TIMING_STEP = 0.1;
/** Show the filter input only when there are enough tracks that searching helps; otherwise stay compact. */
export const SEARCH_THRESHOLD = 6;

export interface SubtitlesDeps {
  tracks(): { list: Track[]; current: number | null };
  /** null = Off. */
  pick(index: number | null): void;
  size(): SubSize;
  setSize(s: SubSize): void;
  /** Stock subtitle offset (player/stockMenu.ts createSubOffset), null when not offered. */
  timing: { available(): Promise<boolean>; get(): number | null; set(seconds: number): Promise<void> } | null;
  onOpenChange(open: boolean): void;
}
export interface SubtitlesMenu extends PlayerMenu { refresh(): void }

export function filterTracks(list: Track[], q: string): Track[] {
  const s = q.trim().toLowerCase();
  return s ? list.filter((t) => `${t.label} ${t.sub}`.toLowerCase().includes(s)) : list;
}
export const fmtOffset = (s: number): string => `${s > 0 ? '+' : ''}${s.toFixed(1)} s`;

type Attrs = Record<string, string>;

export function createSubtitlesMenu(d: SubtitlesDeps): SubtitlesMenu {
  const menu = createMenu('tide-pmsub', 'Subtitles', d.onOpenChange);
  const heading = h('h6', { class: 'tide-pm-h6' }, 'SUBTITLES');
  const input = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Search languages', 'aria-label': 'Search subtitles' }) as HTMLInputElement;
  const clear = h('button', { class: 'tide-pmsub-clear', type: 'button', 'aria-label': 'Clear', hidden: true }, icon('close'));
  const searchBar = h('div', { class: 'tide-pmsub-search', hidden: true }, icon('search'), input, clear);
  const body = h('div', { class: 'tide-pm-list tide-pmsub-body' });
  const sizes = h('div', { class: 'tide-pmsub-chips' }, ...SIZES.map((s) => h('button', { type: 'button', 'data-size': s }, s)));
  const out = h('output', {}, fmtOffset(0));
  const timingRow = h('div', { class: 'tide-pmsub-row', hidden: true }, h('span', {}, 'Timing'),
    h('div', { class: 'tide-pmsub-step' },
      h('button', { type: 'button', 'data-sync': '-1', 'aria-label': 'Subtitles earlier' }, icon('remove')), out,
      h('button', { type: 'button', 'data-sync': '1', 'aria-label': 'Subtitles later' }, icon('add'))));
  const foot = h('div', { class: 'tide-pmsub-foot' }, h('div', { class: 'tide-pmsub-row' }, h('span', {}, 'Size'), sizes), timingRow);
  menu.el.append(heading, searchBar, body, foot);

  let lastKey = '';

  const row = (attrs: Attrs, label: string, sub: string, on: boolean) =>
    h('button', { class: `tide-pm-opt${on ? ' on' : ''}`, type: 'button', ...attrs },
      h('span', { class: 'tide-pm-lb' }, label, sub ? h('small', {}, sub) : null), icon('check', 'tide-pm-ck'));

  const renderBody = () => {
    const { list, current } = d.tracks();
    const showSearch = list.length > SEARCH_THRESHOLD || input.value.trim() !== '';
    searchBar.hidden = !showSearch;
    heading.hidden = showSearch;
    const q = showSearch ? input.value.trim() : '';
    clear.hidden = !q;
    const shown = filterTracks(list, q);
    const nodes: Node[] = [];
    if (!q) nodes.push(row({ 'data-sub': '-1' }, 'Off', '', current === null));
    for (const t of shown) nodes.push(row({ 'data-sub': String(t.index) }, t.label, t.sub, t.index === current));
    if (q && !shown.length) nodes.push(h('div', { class: 'tide-pm-empty' }, `No “${q}” track in this file.`));
    body.replaceChildren(...nodes);
  };
  const renderFoot = () => {
    sizes.querySelectorAll<HTMLElement>('[data-size]').forEach((b) => b.classList.toggle('on', b.dataset.size === d.size()));
    out.textContent = fmtOffset(d.timing?.get() ?? 0);
  };

  input.addEventListener('input', renderBody);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      const first = body.querySelector<HTMLElement>('.tide-pm-opt');
      if (first) { e.preventDefault(); first.focus(); }
    }
  });
  menu.el.addEventListener('keydown', (e) => {
    if (e.target === input) return;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const opts = [...body.querySelectorAll<HTMLElement>('.tide-pm-opt')];
    if (!opts.length) return;
    e.preventDefault();
    const cur = opts.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Home') { opts[0]!.focus(); return; }
    if (e.key === 'End') { opts[opts.length - 1]!.focus(); return; }
    if (e.key === 'ArrowUp' && cur <= 0 && !searchBar.hidden) { input.focus(); return; }
    const next = opts[(cur + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length];
    next?.focus();
  });
  clear.addEventListener('click', () => { input.value = ''; renderBody(); input.focus(); });
  menu.el.addEventListener('click', (e) => {
    const t = (e.target as Element).closest<HTMLElement>('[data-sub], [data-size], [data-sync]');
    if (!t) return;
    const ds = t.dataset;
    if (ds.sub !== undefined) { const i = Number(ds.sub); d.pick(i < 0 ? null : i); renderBody(); return; }
    if (ds.size) { d.setSize(ds.size as SubSize); renderFoot(); return; }
    if (ds.sync && d.timing) {
      const v = Math.round(((d.timing.get() ?? 0) + Number(ds.sync) * TIMING_STEP) * 10) / 10;
      out.textContent = fmtOffset(v);
      d.timing.set(v).then(renderFoot, () => { timingRow.hidden = true; });
    }
  });

  const key = () => JSON.stringify(d.tracks());
  return {
    el: menu.el,
    open(anchor) {
      input.value = '';
      lastKey = key();
      renderBody();
      renderFoot();
      menu.open(anchor);
      if (d.timing) d.timing.available().then((ok) => { timingRow.hidden = !ok; }, () => { timingRow.hidden = true; });
      if (!searchBar.hidden) setTimeout(() => { if (menu.isOpen() && !searchBar.hidden) input.focus(); }, 50);
    },
    close() {
      input.value = '';
      menu.close();
    },
    isOpen: menu.isOpen,
    refresh() {
      if (!menu.isOpen()) return;
      const k = key();
      if (k === lastKey) return;
      lastKey = k;
      renderBody();
    },
  };
}
