import { initPlayLoading } from '../src/player/player';
import { isCasting } from '../src/api/stockPlayback';

vi.mock('../src/api/stockPlayback', () => ({ isCasting: vi.fn(() => false), playStock: vi.fn(async () => true), showRemote: vi.fn() }));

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
  stop = initPlayLoading({} as never);
});
afterEach(() => {
  stop();
  document.querySelector('.tide-ld')?.classList.remove('show');
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (window as any).ApiClient;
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
