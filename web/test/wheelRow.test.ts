import { SETTLE_MS, settleTarget, WHEEL_IDLE_MS, wheelRow } from '../src/ui/wheelRow';

const CARD = 348;
const spans = Array.from({ length: 23 }, (_, i) => ({ start: i * CARD, end: i * CARD + 330 }));
const MAX = 23 * CARD - 18 - 1888;

function row(): HTMLElement {
  const track = document.createElement('div');
  track.className = 'tide-row-track';
  Object.defineProperty(track, 'clientWidth', { value: 1888 });
  Object.defineProperty(track, 'scrollWidth', { value: MAX + 1888 });
  let left = 0;
  // Like a browser: integers only here, so slow trackpad deltas are lost unless the gesture keeps its own position.
  Object.defineProperty(track, 'scrollLeft', { get: () => left, set: (v: number) => { left = Math.trunc(v); } });
  spans.forEach((s) => {
    const c = document.createElement('a');
    c.getBoundingClientRect = () => ({ left: s.start - left, width: 330 }) as DOMRect;
    track.append(c);
  });
  track.getBoundingClientRect = () => ({ left: 0, width: 1888 }) as DOMRect;
  document.body.append(track);
  return track;
}
const wheel = (init: WheelEventInit) => new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
const rested = () => vi.advanceTimersByTimeAsync(WHEEL_IDLE_MS + SETTLE_MS + 400);

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] }); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

test('settleTarget: commits to the next card in the scroll direction, tiny nudges return', () => {
  expect(settleTarget(100, 1, spans, MAX)).toBe(CARD);
  expect(settleTarget(10, 1, spans, MAX)).toBe(0);
  expect(settleTarget(CARD - 100, -1, spans, MAX)).toBe(0);
  expect(settleTarget(CARD - 10, -1, spans, MAX)).toBe(CARD);
  expect(settleTarget(MAX, 1, spans, MAX)).toBe(MAX);
  expect(settleTarget(50, 1, [], 0)).toBe(0);
});

test('one mouse notch moves one card and keeps it (snap stays off until the row rests on the card)', async () => {
  const track = row();
  const e = wheel({ deltaY: 100 });
  expect(wheelRow(e, track)).toBe(true);
  expect(e.defaultPrevented).toBe(true);
  expect(track.classList.contains('tide-wheeling')).toBe(true);
  await rested();
  expect(track.scrollLeft).toBe(CARD);
  expect(track.classList.contains('tide-wheeling')).toBe(false);
  wheelRow(wheel({ deltaY: -100 }), track);
  await rested();
  expect(track.scrollLeft).toBe(0);
});

test('slow trackpad: fractional steps add up and sideways drift does not replace the vertical delta', async () => {
  const track = row();
  for (let i = 0; i < 50; i++) { wheelRow(wheel({ deltaY: 4.4, deltaX: i % 2 ? 1 : -1 }), track); await vi.advanceTimersByTimeAsync(16); }
  expect(track.scrollLeft).toBeGreaterThanOrEqual(219);
  await rested();
  expect(track.scrollLeft).toBe(CARD);
});

test('sideways, shift and pinch-zoom wheels stay native', () => {
  const track = row();
  for (const init of [{ deltaX: 40, deltaY: 3 }, { deltaY: 100, shiftKey: true }, { deltaY: 100, ctrlKey: true }]) {
    const e = wheel(init);
    expect(wheelRow(e, track)).toBe(false);
    expect(e.defaultPrevented).toBe(false);
  }
  expect(track.classList.contains('tide-wheeling')).toBe(false);
});
