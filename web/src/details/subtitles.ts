import type { JfDetail, JfSource } from '../api/item';
import { trackLists, type Track } from '../player/tracks';
import { h, icon } from '../ui/dom';
import { menuItem, openPopover } from '../ui/popover';

/** Index of the subtitle the server would pick for this user (their language / mode settings), -1 = Off. */
export function defaultSubtitle(src: JfSource | undefined): number {
  const i = src?.DefaultSubtitleStreamIndex;
  return i === undefined || i === null || i < 0 ? -1 : i;
}

export interface SubtitlePill {
  el: HTMLElement;
  /** The file whose subtitles to offer (the movie / episode, or a series' target episode). */
  set(src: JfSource | undefined): void;
  /** The picked stream index (-1 = Off); undefined when nothing is offered, so the server default applies. */
  value(): number | undefined;
}

/** "CC · English ▾" next to Play: pick the subtitles before playback starts. Hidden when the file has none. */
export function subtitlePill(): SubtitlePill {
  const label = h('span', { class: 'tide-dh-subs-l' });
  const btn = h('button', { class: 'tide-btn tide-btn-lg tide-dh-subs', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Subtitles' },
    icon('subtitles'), label, icon('expand_more', 'tide-dh-subs-chev')) as HTMLButtonElement;
  const el = h('span', { class: 'tide-dh-subswrap', hidden: true }, btn);
  let tracks: Track[] = [];
  let current: number | undefined;
  const paint = () => {
    const t = tracks.find((x) => x.index === current);
    label.textContent = t ? t.label : 'Off';
    btn.title = t?.sub ? `${t.label} · ${t.sub}` : label.textContent;
    btn.setAttribute('aria-label', `Subtitles: ${btn.title}`);
  };
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    const row = (index: number, text: string, sub: string) => {
      const item = menuItem(text, null, () => { current = index; paint(); }, sub ? h('small', { class: 'tide-dh-subs-sub' }, sub) : null);
      if (index === current) item.setAttribute('aria-current', 'true');
      return item;
    };
    const list = h('div', { class: 'tide-dh-subs-menu' }, row(-1, 'Off', ''), ...tracks.map((t) => row(t.index, t.label, t.sub)));
    btn.classList.add('open');
    openPopover(btn, list, { align: 'left', onClose: () => btn.classList.remove('open') });
  });
  return {
    el,
    set(src) {
      const external = new Set((src?.MediaStreams ?? []).filter((x) => x.Type === 'Subtitle' && x.IsExternal).map((x) => x.Index));
      // The player's labels drop "External"; here it helps tell a downloaded .srt from the one inside the file.
      tracks = trackLists(src ? ({ MediaSources: [src] } as JfDetail) : null).subtitles
        .map((t) => (external.has(t.index) && !/\bExternal\b/.test(t.sub) ? { ...t, sub: t.sub ? `${t.sub} · External` : 'External' } : t));
      el.hidden = tracks.length === 0;
      current = tracks.length ? defaultSubtitle(src) : undefined;
      if (current !== undefined && current >= 0 && !tracks.some((t) => t.index === current)) current = -1;
      paint();
    },
    value: () => current,
  };
}
