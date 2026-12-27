import { getEpisodes, getItem } from '../src/api/item';
import { setWatched } from '../src/api/actions';
import { initLiveData } from '../src/api/live';
import { DWELL_MS, initWarmOnHover, warmDetails } from '../src/details/warm';

let calls: string[] = [];
let push: (() => void) | null = null;
beforeEach(() => {
  calls = [];
  push = null;
  (window as any).ApiClient = {
    serverAddress: () => 'http://jf', accessToken: () => 't', getCurrentUserId: () => 'u',
    subscribe: (types: string[], cb: () => void) => { expect(types).toEqual(['UserDataChanged', 'LibraryChanged']); push = cb; return () => { push = null; }; },
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    calls.push(`${init?.method ?? 'GET'} ${new URL(String(url)).pathname}`);
    return new Response(JSON.stringify(String(url).includes('/Items/ser') ? { Id: 'ser', Name: 'S', Type: 'Series' } : { Id: 'm', Name: 'M', Type: 'Movie', Items: [] }));
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); document.body.innerHTML = ''; location.hash = ''; });
const count = (s: string) => calls.filter((c) => c.endsWith(s)).length;
const over = (el: Element, pointerType = 'mouse') => {
  const e = new MouseEvent('pointerover', { bubbles: true });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  el.dispatchEvent(e);
};

test('an item is fetched once for everything that shows it, and again after a change', async () => {
  await Promise.all([getItem('m'), getItem('m'), getEpisodes('ser', 's1'), getEpisodes('ser', 's1')]);
  await getItem('m');
  expect(count('/Items/m')).toBe(1);
  expect(count('/Shows/ser/Episodes')).toBe(1);
  await setWatched('m', true);
  await getItem('m');
  expect(count('/Items/m')).toBe(2);
});

test('a change reported by the server, or opening the metadata editor, drops cached data', async () => {
  const stop = initLiveData();
  await getItem('m');
  push!();
  await getItem('m');
  expect(count('/Items/m')).toBe(2);
  location.hash = '#/metadata?id=m';
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await getItem('m');
  expect(count('/Items/m')).toBe(3);
  stop();
  expect(push).toBeNull();
});

test('live data: an ApiClient without subscribe is fine', () => {
  delete (window as any).ApiClient.subscribe;
  expect(() => initLiveData()()).not.toThrow();
});

test('warming a series loads its item, seasons, next up, resume point and quality', async () => {
  await warmDetails('ser');
  for (const p of ['/Items/ser', '/Shows/ser/Seasons', '/Shows/NextUp', '/UserItems/Resume', '/Tide/Quality']) expect(count(p)).toBe(1);
});

test('hover: only a mouse resting on a card loads it, not one passing over or a finger', async () => {
  vi.useFakeTimers();
  document.body.innerHTML = '<a class="tide-card" data-id="m"><i></i></a><a class="tide-card" data-id="n"></a><a class="tide-card tide-wide-epmode" data-id="ep"></a><p></p>';
  const [m, n, ep] = [...document.querySelectorAll('.tide-card')];
  const stop = initWarmOnHover();
  over(m!);
  await vi.advanceTimersByTimeAsync(DWELL_MS - 20);
  over(document.querySelector('p')!); // passed by
  over(n!, 'touch');
  over(ep!); // plays, opens no page
  await vi.advanceTimersByTimeAsync(DWELL_MS * 2);
  expect(calls).toEqual([]);
  over(m!);
  over(m!.querySelector('i')!); // moving within the card does not restart the wait
  await vi.advanceTimersByTimeAsync(DWELL_MS + 5);
  expect(calls).toEqual(['GET /Items/m']);
  stop();
});
