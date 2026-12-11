import { invalidate } from '../src/api/cache';
import { renderBento, renderSpotlight } from '../src/home/sections';
import { ROWS } from '../src/home/rows';
import { rotateHero, tieredRotate, dailyRng } from '../src/home/freshness';
import type { HeroItem, JfItem, UserPrefs } from '../src/types';

const prefs: UserPrefs = { rowOrder: [], hidden: [], genres: {}, edited: false };
const ctx = (becauseOf: JfItem | null = null) => ({ userId: 'u', prefs, newDays: 14, genres: [], becauseOf });
const item = (id: string, genre = 'Drama'): JfItem => ({ Id: id, Name: id.toUpperCase(), Type: 'Movie', Genres: [genre], ImageTags: { Primary: 't' } });

beforeEach(() => {
  (window as any).ApiClient = { serverAddress: () => 'http://jf', accessToken: () => 't', getCurrentUserId: () => 'u' };
  (globalThis as any).IntersectionObserver = class {
    constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
    observe() { this.cb([{ isIntersecting: true }]); }
    disconnect() {}
  };
});
afterEach(() => vi.restoreAllMocks());

test('bento hides with fewer than 3 new items and shows NEW tiles otherwise', async () => {
  const few = { ...ROWS.newThisWeek, fetch: async () => [item('a'), item('b')] };
  const { el: hidden } = renderBento(few, ctx());
  await vi.waitFor(() => expect(hidden.hidden).toBe(true));
  invalidate(); // a later visit, after the row cache expired
  const many = { ...ROWS.newThisWeek, fetch: async () => [item('a'), item('b'), item('c'), item('d'), item('e')] };
  const { el } = renderBento(many, ctx());
  await vi.waitFor(() => expect(el.querySelectorAll('.tide-bento-tile')).toHaveLength(5));
  expect(el.querySelector('.tide-bento')?.getAttribute('data-count')).toBe('5');
  expect(el.querySelectorAll('.tide-bento-new')).toHaveLength(5);
});

test('spotlight renders editorial featured pick and cycles picks with shuffle button', async () => {
  invalidate();
  const picks: JfItem[] = [
    { Id: 'sp1', Name: 'Arrival', Type: 'Movie', ProductionYear: 2016, Genres: ['Sci-Fi'], CommunityRating: 8.4, Overview: 'A linguist works with the military.', BackdropImageTags: ['b1'] },
    { Id: 'sp2', Name: 'Severance', Type: 'Series', ProductionYear: 2022, Genres: ['Thriller'], CommunityRating: 8.7, Overview: 'Mark leads a team of office workers.', BackdropImageTags: ['b2'] },
  ];
  const { el } = renderSpotlight({ ...ROWS.spotlight, fetch: async () => picks }, ctx());
  await vi.waitFor(() => expect(el.querySelector('.tide-spot-desc')?.textContent).toContain('linguist'));
  expect(el.querySelector('.tide-spot-kick')?.textContent).toBeTruthy();
  el.querySelector<HTMLButtonElement>('.tide-spot-next')!.click();
  expect(el.querySelector('.tide-spot-desc')?.textContent).toContain('office workers');
});

test('freshness: rotateHero preserves resume lead while rotating discovery slides daily', () => {
  const mk = (id: string, reason: HeroItem['reason']): HeroItem => ({
    id, type: 'Movie', reason, name: id, genres: [], overview: '', hasLogo: false, hasThumb: false, isFavorite: false, youtube: [], playTargetId: id,
  });
  const withResume = [mk('r1', 'resume'), mk('d1', 'new'), mk('d2', 'topRated'), mk('d3', 'topRated')];
  const rotated = rotateHero(withResume, 'u1', new Date('2026-12-11T12:00:00Z'));
  expect(rotated[0]!.id).toBe('r1');
  expect(rotated.map((x) => x.id).sort()).toEqual(['d1', 'd2', 'd3', 'r1']);

  const ranked = Array.from({ length: 16 }, (_, i) => i);
  const t1 = tieredRotate(ranked, dailyRng('u1', 'topRated', new Date('2026-12-11T12:00:00Z')), 6);
  const t2 = tieredRotate(ranked, dailyRng('u1', 'topRated', new Date('2026-12-12T12:00:00Z')), 6);
  expect(t1.slice(0, 6).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
  expect(t1).not.toEqual(t2);
});
