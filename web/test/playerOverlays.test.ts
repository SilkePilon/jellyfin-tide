import { createEndCard, COUNTDOWN_S } from '../src/player/endCard';
import { createPausedScreen, PAUSE_MS } from '../src/player/paused';

beforeEach(() => { (window as any).ApiClient = { serverAddress: () => 'http://jf', accessToken: () => 't', getCurrentUserId: () => 'u' }; });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

test('paused screen appears after 3 s paused, not when blocked, and dismisses', () => {
  expect(PAUSE_MS).toBe(3000);
  vi.useFakeTimers();
  const host = document.createElement('div');
  const pz = createPausedScreen(host);
  host.append(pz.el);
  const onNext = vi.fn();
  pz.setItem({ posterId: 'ser', logoId: 'ser', line: 'S3 · E1 · Who Are You?', meta: '2026 · 51m · 38m left', overview: 'x', next: { id: 'e2', label: '2. It’s All Good', runtime: '51m' } }, onNext);
  pz.arm(true, false);
  vi.advanceTimersByTime(PAUSE_MS - 10);
  expect(pz.isOn()).toBe(false);
  vi.advanceTimersByTime(20);
  expect(pz.isOn()).toBe(true);
  expect(host.classList.contains('tide-pz-on')).toBe(true);
  expect(pz.el.querySelector('.tide-pz-line')?.textContent).toBe('S3 · E1 · Who Are You?');
  pz.el.querySelector<HTMLElement>('[data-pz-next]')!.click();
  expect(onNext).toHaveBeenCalled();
  pz.dismiss();
  expect(pz.isOn()).toBe(false);
  pz.arm(true, true);
  vi.advanceTimersByTime(PAUSE_MS * 2);
  expect(pz.isOn()).toBe(false);
});

test('end card: shows at credits, counts down only while playing with autoplay, plays next once', () => {
  const next = vi.fn();
  const c = createEndCard(next);
  document.body.append(c.el);
  c.setNext({ id: 'e2', title: '2. It’s All Good', runtime: '51m', stillId: 'e2' }, true);
  const card = c.el.querySelector('.tide-end-card')!;
  c.update(100, 2900, true, 0.1);
  expect(c.isShowing()).toBe(false);
  c.update(2900, 2900, true, 0.1);
  expect(c.isShowing()).toBe(true);
  expect(c.el.querySelector('.tide-end-cd')?.textContent).toBe('Next episode in 10s');
  c.update(2901, 2900, false, 0.2); // paused now
  c.update(2901, 2900, true, 30); // resumed 30 s later: the paused time does not count
  expect(c.el.querySelector('.tide-end-cd')?.textContent).toBe('Next episode in 10s');
  for (let i = 0; i < 12; i++) c.update(2902 + i, 2900, true, 1);
  expect(next).toHaveBeenCalledTimes(1);
  expect(c.el.querySelector('.tide-end-card')).toBe(card); // built once
});

test('end card ring: drawn every frame between position updates; never runs ahead through a stall or a pause', () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  const next = vi.fn();
  const c = createEndCard(next);
  document.body.append(c.el);
  c.setNext({ id: 'e2', title: 'T', runtime: '1m', stillId: 'e2' }, true);
  const arc = c.el.querySelector<SVGCircleElement>('.tide-end-ar')!;
  const fill = () => Math.round((100 - parseFloat(arc.getAttribute('stroke-dashoffset')!)) * 10) / 10; // % of the ring
  expect(arc.getAttribute('pathLength')).toBe('100');
  c.update(2900, 2900, true, 0.4); // shows: starts empty (time before showing is not counted)
  expect(fill()).toBe(0);
  vi.advanceTimersByTime(500);
  expect(fill()).toBeCloseTo(5, 0); // 0.5 s of 10 s, with no position update yet
  vi.advanceTimersByTime(500);
  c.update(2901, 2900, true, 1);
  expect(fill()).toBeCloseTo(10, 0); // the update lands where the drawing already was
  vi.advanceTimersByTime(3000); // stalled: no updates
  expect(fill()).toBeCloseTo(25, 0); // at most 1.5 s past the last update
  c.update(2902, 2900, true, 3);
  expect(fill()).toBeCloseTo(25, 0); // the stall counts 1.5 s, matching the drawing
  c.update(2902, 2900, false, 0.2);
  vi.advanceTimersByTime(2000);
  expect(fill()).toBeCloseTo(27, 0); // paused: holds
  c.update(2902, 2900, true, 2);
  expect(fill()).toBeCloseTo(27, 0);
  expect(c.el.querySelector('.tide-end-cd')?.textContent).toBe('Next episode in 8s');
  expect(next).not.toHaveBeenCalled();
});

test('end card: Watch credits dismisses; no autoplay = no countdown', () => {
  const next = vi.fn();
  const c = createEndCard(next);
  c.setNext({ id: 'e2', title: 'T', runtime: '1m', stillId: 'e2' }, false);
  c.update(10, 5, true, 20);
  expect(c.isShowing()).toBe(true);
  expect(c.el.querySelector('.tide-end-cd')?.textContent).toBe('Up next');
  expect(next).not.toHaveBeenCalled();
  c.el.querySelector<HTMLElement>('.tide-end-wc')!.click();
  c.update(11, 5, true, 1);
  expect(c.isShowing()).toBe(false);
  expect(COUNTDOWN_S).toBe(10);
});

test('paused screen: repeated arm while still paused (buffer/position updates) does not restart the 3 s timer', () => {
  vi.useFakeTimers();
  const host = document.createElement('div');
  const pz = createPausedScreen(host);
  pz.setItem({ posterId: 's', logoId: 's', line: 'x', meta: '', overview: '', next: null }, () => {});
  pz.arm(true, false);
  for (let i = 0; i < 8; i++) { vi.advanceTimersByTime(500); pz.arm(true, false); }
  expect(pz.isOn()).toBe(true);
  pz.arm(false, false);
  expect(pz.isOn()).toBe(false);
  pz.arm(true, true);
  vi.advanceTimersByTime(PAUSE_MS * 2);
  expect(pz.isOn()).toBe(false);
});

test('paused screen always exposes a Back button that exits without resuming', () => {
  const host = document.createElement('div');
  const onBack = vi.fn();
  const pz = createPausedScreen(host, onBack);
  host.append(pz.el);
  const rootClick = vi.fn();
  host.addEventListener('click', rootClick);
  // Present even before setItem resolves, and preserved afterwards.
  pz.el.querySelector<HTMLButtonElement>('[data-pz-back]')!.click();
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(rootClick).not.toHaveBeenCalled();
  pz.setItem({ posterId: 's', logoId: 's', line: 'Movie', meta: '2026', overview: '', next: null }, () => {});
  pz.el.querySelector<HTMLButtonElement>('[data-pz-back]')!.click();
  expect(onBack).toHaveBeenCalledTimes(2);
  expect(rootClick).not.toHaveBeenCalled();
});
