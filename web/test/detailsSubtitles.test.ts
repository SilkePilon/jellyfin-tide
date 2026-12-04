import { defaultSubtitle, subtitlePill } from '../src/details/subtitles';
import type { JfSource } from '../src/api/item';

const src: JfSource = {
  Id: 's1', DefaultSubtitleStreamIndex: 3,
  MediaStreams: [
    { Type: 'Video', Index: 0 },
    { Type: 'Audio', Index: 1, DisplayTitle: 'English - AAC - Stereo' },
    { Type: 'Subtitle', Index: 2, Language: 'dut', DisplayTitle: 'Dutch - SRT', Codec: 'srt' },
    { Type: 'Subtitle', Index: 3, Language: 'eng', DisplayTitle: 'English - SRT - Default', Codec: 'srt', IsDefault: true },
    { Type: 'Subtitle', Index: 4, Language: 'eng', DisplayTitle: 'English - SRT - External', Codec: 'srt', IsExternal: true, IsHearingImpaired: true },
  ],
};

afterEach(() => { document.body.replaceChildren(); });

test('default subtitle: the source default, else Off (-1)', () => {
  expect(defaultSubtitle(src)).toBe(3);
  expect(defaultSubtitle({ ...src, DefaultSubtitleStreamIndex: undefined })).toBe(-1);
  expect(defaultSubtitle(undefined)).toBe(-1);
});

test('hidden until a source with subtitles is set; value is undefined until then', () => {
  const p = subtitlePill();
  document.body.append(p.el);
  expect(p.el.hidden).toBe(true);
  expect(p.value()).toBeUndefined();
  p.set({ Id: 'x', MediaStreams: [{ Type: 'Video', Index: 0 }] });
  expect(p.el.hidden).toBe(true);
  expect(p.value()).toBeUndefined();
  p.set(src);
  expect(p.el.hidden).toBe(false);
  expect(p.value()).toBe(3);
  expect(p.el.textContent).toContain('English');
  expect(p.el.querySelector('button')!.getAttribute('aria-label')).toMatch(/^Subtitles: English/);
});

test('picking a track or Off updates the label and the value', () => {
  const p = subtitlePill();
  const wrap = document.createElement('div');
  wrap.append(p.el);
  document.body.append(wrap);
  p.set(src);
  const btn = p.el.querySelector('button')!;
  btn.click();
  const items = [...document.querySelectorAll<HTMLElement>('.tide-pop [role=menuitem]')];
  expect(items.map((i) => i.querySelector('.tide-pop-label')!.textContent)).toEqual(['Off', 'Dutch', 'English', 'English']);
  expect(items[2]!.getAttribute('aria-current')).toBe('true');
  expect(items[3]!.textContent).toContain('SDH');
  expect(items[3]!.textContent).toContain('External');
  expect(items[2]!.textContent).not.toContain('External');
  items[1]!.click();
  expect(p.value()).toBe(2);
  expect(btn.textContent).toContain('Dutch');
  expect(document.querySelector('.tide-pop')).toBeNull();
  btn.click();
  document.querySelector<HTMLElement>('.tide-pop [role=menuitem]')!.click();
  expect(p.value()).toBe(-1);
  expect(btn.textContent).toContain('Off');
});

test('a new source resets the pick to its default', () => {
  const p = subtitlePill();
  document.body.append(p.el);
  p.set(src);
  p.el.querySelector('button')!.click();
  document.querySelectorAll<HTMLElement>('.tide-pop [role=menuitem]')[1]!.click();
  expect(p.value()).toBe(2);
  p.set({ ...src, Id: 'other' });
  expect(p.value()).toBe(3);
});
