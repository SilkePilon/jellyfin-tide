import { h, icon } from '../ui/dom';
import { createMenu, type PlayerMenu } from './menu';
import type { StockMenu, StockOption } from './stockMenu';
import type { Track } from './tracks';

export const ROW_ICONS: Record<string, string> = {
  audio: 'graphic_eq', aspectratio: 'aspect_ratio', playbackrate: 'speed', quality: 'high_quality', repeatmode: 'repeat', stats: 'info',
};
/** Stock rows Tide shows elsewhere: the subtitle offset is "Timing" in the subtitles menu. */
export const HIDDEN_ROWS = new Set(['suboffset']);
export const BACK_MS = 180;

export interface SettingsDeps {
  stock: StockMenu;
  audio(): { tracks: Track[]; current: number | null };
  pickAudio(index: number): void;
  /** Whether the stock Playback info overlay (`.playerStats`) is showing. */
  statsOn(): boolean;
  /** Fallback: the visible stock settings dialog. */
  openStock(): void;
  onOpenChange(open: boolean): void;
}
export interface SettingsMenu extends PlayerMenu {
  /** Leave a submenu (Esc). False when already at the main list. */
  back(): boolean;
  /** Clear cached stock rows/options (call when the playing item changes). */
  reset(): void;
}

type Attrs = Record<string, string>;

export function createSettingsMenu(d: SettingsDeps): SettingsMenu {
  const menu = createMenu('tide-pmset', 'Playback settings', d.onOpenChange);
  const mainList = h('div', { class: 'tide-pm-list' });
  const main = h('div', { class: 'tide-pmset-pane tide-pmset-main' }, h('h6', { class: 'tide-pm-h6' }, 'SETTINGS'), mainList);
  const subTitle = h('b', {});
  const subList = h('div', { class: 'tide-pm-list' });
  const backBtn = h('button', { class: 'tide-pmset-back', type: 'button', 'aria-label': 'Back' }, icon('chevron_left'));
  const sub = h('div', { class: 'tide-pmset-pane tide-pmset-sub' }, h('div', { class: 'tide-pmset-subhd' }, backBtn, subTitle), subList);
  const panes = h('div', { class: 'tide-pmset-panes' }, main, sub);
  menu.el.append(panes);

  let rows: StockOption[] = [];
  let loaded = false;
  let dirty = false;
  let failed = false;
  let drilled: string | null = null;
  let gen = 0;
  let subGen = 0;
  let backTimer: ReturnType<typeof setTimeout> | undefined;
  let statsBusy = false;
  let statsOptimistic: boolean | null = null;
  const optionCache = new Map<string, StockOption[]>();

  const clearBackTimer = () => {
    if (backTimer !== undefined) { clearTimeout(backTimer); backTimer = undefined; }
  };
  const opt = (attrs: Attrs, iconName: string | null, label: string, small: string, right: Node[], on = false) =>
    h('button', { class: `tide-pm-opt${on ? ' on' : ''}`, type: 'button', ...attrs },
      iconName ? icon(iconName, 'tide-pm-ic') : null,
      h('span', { class: 'tide-pm-lb' }, label, small ? h('small', {}, small) : null), ...right);
  const chevron = () => icon('chevron_right', 'tide-pm-chev');
  const check = () => icon('check', 'tide-pm-ck');
  const audioValue = () => {
    const a = d.audio();
    const t = a.tracks.find((x) => x.index === a.current);
    return t ? [t.label, t.sub.split(' · ').pop()].filter(Boolean).join(' · ') : '';
  };
  const renderMain = () => {
    const items: HTMLElement[] = [];
    if (d.audio().tracks.length) items.push(opt({ 'data-go': 'audio' }, ROW_ICONS.audio!, 'Audio', '', [h('span', { class: 'tide-pm-val' }, audioValue()), chevron()]));
    for (const r of rows) {
      if (HIDDEN_ROWS.has(r.id)) continue;
      if (r.id === 'stats') {
        const on = statsOptimistic ?? d.statsOn();
        items.push(opt({ 'data-toggle': 'stats', role: 'switch', 'aria-checked': String(on) }, ROW_ICONS.stats!, r.text, '', [h('span', { class: 'tide-pm-toggle' }, h('i', {}))], on));
        continue;
      }
      items.push(opt({ 'data-go': r.id }, ROW_ICONS[r.id] ?? 'tune', r.text, '', [h('span', { class: 'tide-pm-val' }, r.aside), chevron()]));
    }
    if (!loaded && !failed) items.push(h('div', { class: 'tide-pm-wait' }, h('span', { class: 'tide-pm-spin' })));
    if (failed) items.push(opt({ 'data-stock': '' }, 'open_in_new', 'Open default menu', '', []));
    mainList.replaceChildren(...items);
  };
  const refresh = async () => {
    const g = ++gen;
    try {
      const r = await d.stock.rows();
      if (g !== gen) return;
      rows = r.map((x) => ({ ...x }));
      loaded = true;
      dirty = false;
      failed = false;
    } catch {
      if (g !== gen) return;
      failed = true;
    }
    renderMain();
  };
  const showSub = (title: string, nodes: HTMLElement[]) => { subTitle.textContent = title; subList.replaceChildren(...nodes); };
  const renderSubOptions = (title: string, options: StockOption[]) => {
    showSub(title, options.map((o) => opt({ 'data-pick': o.id, 'data-label': o.text }, null, o.text, o.aside, [check()], o.selected)));
  };
  const back = (): boolean => {
    clearBackTimer();
    subGen++;
    if (!drilled) return false;
    drilled = null;
    menu.el.classList.remove('drill');
    return true;
  };
  const drill = async (id: string) => {
    clearBackTimer();
    drilled = id;
    menu.el.classList.add('drill');
    const sg = ++subGen;
    if (id === 'audio') {
      const a = d.audio();
      showSub('Audio', a.tracks.map((t) => opt({ 'data-pick': String(t.index) }, null, t.label, t.sub, [check()], t.index === a.current)));
      return;
    }
    const title = rows.find((r) => r.id === id)?.text ?? '';
    const cached = optionCache.get(id);
    if (cached) {
      renderSubOptions(title, cached);
      return;
    }
    showSub(title, [h('div', { class: 'tide-pm-wait' }, h('span', { class: 'tide-pm-spin' }))]);
    try {
      const options = (await d.stock.options(id)).map((o) => ({ ...o }));
      optionCache.set(id, options);
      if (sg !== subGen || drilled !== id) return;
      renderSubOptions(title, options);
    } catch {
      if (sg !== subGen || drilled !== id) return;
      failed = true;
      back();
      renderMain();
    }
  };
  const reset = () => {
    clearBackTimer();
    rows = [];
    loaded = false;
    dirty = false;
    failed = false;
    statsBusy = false;
    statsOptimistic = null;
    optionCache.clear();
    gen++;
    subGen++;
    back();
  };

  menu.el.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' && drilled) { e.preventDefault(); back(); mainList.querySelector<HTMLElement>('.tide-pm-opt')?.focus(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const container = drilled ? subList : mainList;
    const opts = [...container.querySelectorAll<HTMLElement>('.tide-pm-opt')];
    if (!opts.length) return;
    e.preventDefault();
    const cur = opts.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Home') { opts[0]!.focus(); return; }
    if (e.key === 'End') { opts[opts.length - 1]!.focus(); return; }
    const next = opts[(cur + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length];
    next?.focus();
  });

  menu.el.addEventListener('click', (e) => {
    const t = (e.target as Element).closest<HTMLElement>('[data-go], [data-pick], [data-toggle], [data-stock], .tide-pmset-back');
    if (!t) return;
    if (t.matches('.tide-pmset-back')) { back(); return; }
    if (t.dataset.go) { void drill(t.dataset.go); return; }
    if (t.dataset.stock !== undefined) { menu.close(); reset(); d.openStock(); return; }
    if (t.dataset.toggle === 'stats') {
      if (statsBusy) return;
      statsBusy = true;
      statsOptimistic = t.getAttribute('aria-checked') !== 'true';
      renderMain();
      d.stock.run('stats').then(
        () => { setTimeout(() => { statsBusy = false; statsOptimistic = null; renderMain(); }, 150); },
        () => { statsBusy = false; statsOptimistic = null; failed = true; renderMain(); },
      );
      return;
    }
    const id = drilled;
    const pick = t.dataset.pick;
    if (!id || pick === undefined) return;
    clearBackTimer();
    subList.querySelectorAll('.tide-pm-opt').forEach((x) => x.classList.toggle('on', x === t));
    if (id === 'audio') {
      d.pickAudio(Number(pick));
    } else {
      const label = t.dataset.label ?? '';
      const cached = optionCache.get(id);
      if (cached) cached.forEach((o) => { o.selected = o.id === pick; });
      const row = rows.find((r) => r.id === id);
      if (row && label) row.aside = label;
      d.stock.pick(id, pick).then(
        () => {
          if (id === 'quality') {
            dirty = true;
            if (menu.isOpen()) void refresh();
          }
        },
        () => {
          failed = true;
          loaded = false;
          optionCache.delete(id);
          renderMain();
        },
      );
    }
    renderMain();
    backTimer = setTimeout(() => { backTimer = undefined; if (drilled === id) back(); }, BACK_MS);
  });

  return {
    el: menu.el,
    open(anchor) {
      back();
      renderMain();
      menu.open(anchor);
      if (!loaded || dirty || failed) void refresh();
    },
    close() { clearBackTimer(); menu.close(); back(); },
    isOpen: menu.isOpen,
    back,
    reset,
  };
}
