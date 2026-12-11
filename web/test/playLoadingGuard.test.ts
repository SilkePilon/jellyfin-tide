import { initPlayLoading } from '../src/player/player';
import { currentLocalVideo, isCasting, isNativeVideoPlayer, stopStock } from '../src/api/stockPlayback';

vi.mock('../src/api/stockPlayback', () => ({ isCasting: vi.fn(() => false), isNativeVideoPlayer: vi.fn(() => false), playStock: vi.fn(async () => true), showRemote: vi.fn(), currentLocalVideo: vi.fn(() => null), stopStock: vi.fn() }));

const shown = () => !!document.querySelector('.tide-ld.show');
let stop: () => void = () => {};

// Set the route before any listener exists: jsdom fires hashchange later, and Tide's route listener would start its
// own (unrelated) 15 s hide timer.
beforeAll(async () => {
  location.hash = '#/details?id=m';
  await new Promise((r) => setTimeout(r, 0));
});
beforeEach(() => {
  (window as any).ApiClient = { serverAddress: () => 'http://jf', accessToken: () => 't', getCurrentUserId: () => 'u' };
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
  vi.useFakeTimers();
  vi.mocked(isCasting).mockReturnValue(false);
  vi.mocked(isNativeVideoPlayer).mockReturnValue(false);
  vi.mocked(currentLocalVideo).mockReturnValue(null);
  vi.mocked(stopStock).mockClear();
  stop = initPlayLoading({} as never);
});
afterEach(() => {
  stop();
  document.querySelector('.tide-ld')?.classList.remove('show');
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (window as any).ApiClient;
});

test('the 20 s give-up also covers #/video without a mounted Tide player', async () => {
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  go('#/video'); // reached, but no .tide-player-anchor (takeover failed to mount)
  await vi.advanceTimersByTimeAsync(20_500);
  expect(shown()).toBe(false);
  go('#/details?id=m');
});

test('a play shows the loading screen; it gives up after 20 s when the player never opens', async () => {
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  expect(shown()).toBe(true);
  await vi.advanceTimersByTimeAsync(19_000);
  expect(shown()).toBe(true);
  await vi.advanceTimersByTimeAsync(1_500);
  expect(shown()).toBe(false);
});

test('no loading screen while casting (Tide plays and stock play buttons)', () => {
  vi.mocked(isCasting).mockReturnValue(true);
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  expect(shown()).toBe(false);
  const btn = document.createElement('button');
  btn.className = 'btnPlay';
  btn.dataset.id = 'm';
  document.body.append(btn);
  btn.click();
  expect(shown()).toBe(false);
  btn.remove();
});

const go = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};

test('leaving the page while a play starts (back button) cancels it: screen goes, playback is stopped once it starts', async () => {
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  go('#/home');
  expect(shown()).toBe(false);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(stopStock).not.toHaveBeenCalled();
  vi.mocked(currentLocalVideo).mockReturnValue({ Id: 'm' }); // jellyfin-web starts the stream anyway, seconds later
  await vi.advanceTimersByTimeAsync(500);
  expect(stopStock).toHaveBeenCalled();
  go('#/details?id=m');
});

test('reaching the player is not a cancel; a new play ends a pending cancel', async () => {
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  go('#/video');
  expect(shown()).toBe(true);
  go('#/details?id=m');
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } })); // the previous one finished: a fresh start
  go('#/home');
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'n' } })); // the user starts something else
  vi.mocked(currentLocalVideo).mockReturnValue({ Id: 'm' });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(stopStock).not.toHaveBeenCalled();
  go('#/details?id=m');
});

test('router navigation (pushState, no hashchange) also cancels', async () => {
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  history.pushState(null, '', '#/home');
  expect(shown()).toBe(false);
  vi.mocked(currentLocalVideo).mockReturnValue({ Id: 'm' });
  await vi.advanceTimersByTimeAsync(500);
  expect(stopStock).toHaveBeenCalled();
  go('#/details?id=m');
});

test('the cancel watch stops only the cancelled item (or its episode), nothing else that plays', async () => {
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'series1' } }));
  go('#/home');
  vi.mocked(currentLocalVideo).mockReturnValue({ Id: 'other', SeriesId: 'series9' }); // e.g. started from another device
  await vi.advanceTimersByTimeAsync(2_000);
  expect(stopStock).not.toHaveBeenCalled();
  vi.mocked(currentLocalVideo).mockReturnValue({ Id: 'ep3', SeriesId: 'series1' }); // the cancelled series' episode
  await vi.advanceTimersByTimeAsync(500);
  expect(stopStock).toHaveBeenCalled();
  go('#/details?id=m');
});

test('a start still in flight (no item known yet) counts as the cancelled one; a pull into #/video is undone', async () => {
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  go('#/home');
  vi.mocked(currentLocalVideo).mockReturnValue({}); // the stock <video> plays, the manager has no player yet
  await vi.advanceTimersByTimeAsync(300);
  expect(stopStock).toHaveBeenCalled();
  const back = vi.spyOn(history, 'back').mockImplementation(() => {});
  expect(back).not.toHaveBeenCalled();
  vi.mocked(currentLocalVideo).mockReturnValue({ Id: 'm' }); // the manager finishes the start and opens the player
  history.pushState(null, '', '#/video');
  await vi.advanceTimersByTimeAsync(300);
  expect(back).toHaveBeenCalled();
  back.mockRestore();
  go('#/details?id=m');
});

test('switching to a cast target while K1 is up just hides it (no cancel watch)', async () => {
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  vi.mocked(isCasting).mockReturnValue(true);
  go('#/queue');
  expect(shown()).toBe(false);
  vi.mocked(currentLocalVideo).mockReturnValue({ Id: 'm' });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(stopStock).not.toHaveBeenCalled();
  go('#/details?id=m');
});

test('no loading screen when playing on a native mobile / external player (Tide plays and stock play buttons)', () => {
  vi.mocked(isNativeVideoPlayer).mockReturnValue(true);
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  expect(shown()).toBe(false);
  const btn = document.createElement('button');
  btn.className = 'btnPlay';
  btn.dataset.id = 'm';
  document.body.append(btn);
  btn.click();
  expect(shown()).toBe(false);
  btn.remove();
});

test('tide:playend dismisses the loading screen when off #/video', () => {
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  expect(shown()).toBe(true);
  window.dispatchEvent(new Event('tide:playend'));
  expect(shown()).toBe(false);
});

test('returning to the WebView after a native player hid or blurred it drops K1 instead of getting stuck', () => {
  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  expect(shown()).toBe(true);
  const vis = vi.spyOn(document, 'visibilityState', 'get');
  vis.mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
  expect(shown()).toBe(true);
  vis.mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  expect(shown()).toBe(false);
  vis.mockRestore();

  window.dispatchEvent(new CustomEvent('tide:play', { detail: { id: 'm' } }));
  expect(shown()).toBe(true);
  window.dispatchEvent(new Event('blur'));
  window.dispatchEvent(new Event('focus'));
  expect(shown()).toBe(false);
});
