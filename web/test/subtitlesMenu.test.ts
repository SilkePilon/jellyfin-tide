import { createSubtitlesMenu, filterTracks, fmtOffset, SEARCH_THRESHOLD, type SubSize } from '../src/player/subtitlesMenu';
import type { Track } from '../src/player/tracks';

const TRACKS: Track[] = [
  { index: 3, label: 'English', sub: 'PGS' },
  { index: 4, label: 'English', sub: 'Forced · PGS' },
  { index: 5, label: 'Dutch', sub: 'PGS' },
];
const MANY_TRACKS: Track[] = [
  ...TRACKS,
  { index: 6, label: 'French', sub: 'SRT' },
  { index: 7, label: 'German', sub: 'SRT' },
  { index: 8, label: 'Spanish', sub: 'SRT' },
  { index: 9, label: 'Japanese', sub: 'ASS' },
];
function setup(opts: { list?: Track[]; timingOk?: boolean } = {}) {
  const list = opts.list ?? TRACKS;
  let current: number | null = 4;
  let size: SubSize = 'M';
  let offset: number | null = null;
  const deps = {
    tracks: () => ({ list: [...list], current }),
    pick: vi.fn((i: number | null) => { current = i; }),
    size: () => size, setSize: vi.fn((s: SubSize) => { size = s; }),
    timing: { available: vi.fn(async () => opts.timingOk ?? true), get: () => offset, set: vi.fn(async (s: number) => { offset = s; }) },
    onOpenChange: vi.fn(),
  };
  const m = createSubtitlesMenu(deps);
  document.body.append(m.el);
  m.open(null);
  const input = m.el.querySelector<HTMLInputElement>('.tide-pmsub-search input')!;
  const type = (v: string) => { input.value = v; input.dispatchEvent(new Event('input')); };
  const ids = () => [...m.el.querySelectorAll<HTMLElement>('[data-sub]')].map((e) => e.dataset.sub);
  return { m, deps, input, type, ids };
}
const flush = () => new Promise((r) => setTimeout(r, 0));
afterEach(() => { document.body.innerHTML = ''; });

test('helpers', () => {
  expect(filterTracks(TRACKS, 'forced').map((t) => t.index)).toEqual([4]);
  expect(filterTracks(TRACKS, '  ').length).toBe(3);
  expect(fmtOffset(0)).toBe('0.0 s');
  expect(fmtOffset(1.5)).toBe('+1.5 s');
  expect(fmtOffset(-0.2)).toBe('-0.2 s');
});

test('compact list for few tracks: shows SUBTITLES heading, hides search bar, no online lookup controls', () => {
  const { m, ids } = setup();
  expect(ids()).toEqual(['-1', '3', '4', '5']);
  expect(m.el.querySelector('[data-sub="4"]')!.classList.contains('on')).toBe(true);
  expect(m.el.querySelector<HTMLElement>('.tide-pm-h6')!.hidden).toBe(false);
  expect(m.el.querySelector<HTMLElement>('.tide-pmsub-search')!.hidden).toBe(true);
  expect(m.el.querySelector('[data-col], [data-find], [data-dl]')).toBeNull();
});

test('shows compact search input when tracks exceed SEARCH_THRESHOLD and filters cleanly', () => {
  expect(MANY_TRACKS.length).toBeGreaterThan(SEARCH_THRESHOLD);
  const { m, type, ids } = setup({ list: MANY_TRACKS });
  expect(m.el.querySelector<HTMLElement>('.tide-pmsub-search')!.hidden).toBe(false);
  expect(m.el.querySelector<HTMLElement>('.tide-pm-h6')!.hidden).toBe(true);
  expect(m.el.querySelector<HTMLInputElement>('input')!.placeholder).toBe('Search languages');
  type('dutch');
  expect(ids()).toEqual(['5']);
  type('zzz');
  expect(m.el.querySelector('.tide-pm-empty')?.textContent).toBe('No “zzz” track in this file.');
});

test('picking a track or Off calls pick and moves the check', () => {
  const { m, deps } = setup();
  m.el.querySelector<HTMLElement>('[data-sub="5"]')!.click();
  expect(deps.pick).toHaveBeenLastCalledWith(5);
  expect(m.el.querySelector('[data-sub="5"]')!.classList.contains('on')).toBe(true);
  m.el.querySelector<HTMLElement>('[data-sub="-1"]')!.click();
  expect(deps.pick).toHaveBeenLastCalledWith(null);
});

test('footer: size chips and Timing steps of 0.1 s; Timing hidden when not available', async () => {
  const { m, deps } = setup();
  m.el.querySelector<HTMLElement>('[data-size="XL"]')!.click();
  expect(deps.setSize).toHaveBeenCalledWith('XL');
  expect(m.el.querySelector('[data-size="XL"]')!.classList.contains('on')).toBe(true);
  await flush();
  const timing = m.el.querySelector<HTMLElement>('output')!.closest<HTMLElement>('.tide-pmsub-row')!;
  expect(timing.hidden).toBe(false);
  m.el.querySelector<HTMLElement>('[data-sync="1"]')!.click();
  await flush();
  expect(deps.timing.set).toHaveBeenCalledWith(0.1);
  expect(m.el.querySelector('output')!.textContent).toBe('+0.1 s');
  const off = setup({ timingOk: false });
  await flush();
  expect(off.m.el.querySelector('output')!.closest<HTMLElement>('.tide-pmsub-row')!.hidden).toBe(true);
});

test('refresh() re-renders only when the tracks or the current pick changed', () => {
  const { m } = setup();
  const before = m.el.querySelector('[data-sub="3"]');
  m.refresh();
  expect(m.el.querySelector('[data-sub="3"]')).toBe(before);
});
