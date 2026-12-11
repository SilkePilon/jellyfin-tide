import { bottomOffset, createMenu, MENU_GAP, rightOffset } from '../src/player/menu';

const rect = (left: number, right: number, top = 0, bottom = 0) =>
  ({ left, right, top, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON() {} }) as DOMRect;
afterEach(() => { document.body.innerHTML = ''; });

test('rightOffset lines the menu up with the button and keeps a gutter', () => {
  expect(rightOffset(rect(0, 1400), rect(1270, 1322))).toBe(78);
  expect(rightOffset(rect(0, 1400), rect(1380, 1398))).toBe(16);
});

test('bottomOffset sits MENU_GAP (8 px, matching ui/popover.ts) above the anchor button', () => {
  expect(MENU_GAP).toBe(8);
  // Desktop: 1080p viewport, 52px button at bottom 36px -> anchor top = 992 -> bottom = 96px (8px gap).
  expect(bottomOffset(rect(0, 1920, 0, 1080), rect(1800, 1852, 992, 1044))).toBe(96);
  // Mobile: 44px button at bottom 12px -> anchor top = 744 in 800px viewport -> bottom = 64px.
  expect(bottomOffset(rect(0, 390, 0, 800), rect(300, 344, 744, 788))).toBe(64);
});

test('menu: open/close toggle classes, aria and report changes once; clicks inside do not bubble', () => {
  const changes: boolean[] = [];
  const m = createMenu('tide-x', 'X', (o) => changes.push(o));
  const host = document.createElement('div');
  const outer = vi.fn();
  host.addEventListener('click', outer);
  host.append(m.el);
  document.body.append(host);
  m.open(null);
  m.open(null);
  expect(m.isOpen()).toBe(true);
  expect(m.el.classList.contains('open')).toBe(true);
  expect(m.el.hasAttribute('aria-hidden')).toBe(false);
  m.el.click();
  expect(outer).not.toHaveBeenCalled();
  m.close();
  m.close();
  expect(m.el.getAttribute('aria-hidden')).toBe('true');
  expect(changes).toEqual([true, false]);
});

test('menu: open(anchor) sets right and bottom offsets from the anchor and updates aria-expanded', () => {
  const m = createMenu('tide-x', 'X', () => {});
  const host = document.createElement('div');
  host.getBoundingClientRect = () => rect(0, 1000, 0, 800);
  host.append(m.el);
  const btn = document.createElement('button');
  btn.getBoundingClientRect = () => rect(900, 940, 712, 764);
  m.open(btn);
  expect(m.el.style.right).toBe('60px');
  expect(m.el.style.bottom).toBe('96px');
  expect(btn.getAttribute('aria-expanded')).toBe('true');
  m.close();
  expect(btn.getAttribute('aria-expanded')).toBe('false');
});
