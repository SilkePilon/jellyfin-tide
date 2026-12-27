import { expect, test, type Page, type APIRequestContext } from '@playwright/test';
import { login } from './auth';

const CLIENT = 'MediaBrowser Client="e2e", Device="e2e", DeviceId="e2e", Version="1"';
const PLUGIN_ID = '7c1d3e5a-9b2f-4c6d-8e0a-1f3b5d7e9a2c';
test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

async function auth(request: APIRequestContext) {
  const r = await request.post('/Users/AuthenticateByName', { headers: { Authorization: CLIENT }, data: { Username: 'tide', Pw: 'tide' } });
  const j = await r.json();
  return { headers: { Authorization: `${CLIENT}, Token="${j.AccessToken}"` }, userId: j.User.Id as string };
}
async function firstEpisode(request: APIRequestContext) {
  const a = await auth(request);
  const r = await request.get(`/Items?userId=${a.userId}&Recursive=true&IncludeItemTypes=Episode&SortBy=ParentIndexNumber,IndexNumber`, { headers: a.headers });
  return (await r.json()).Items[0].Id as string;
}
async function startPlayback(page: Page, id: string) {
  await page.goto(`/web/#/details?id=${id}`);
  await page.locator('#itemDetailPage:not(.hide) .tide-dh-primary').click();
  await page.waitForSelector('.tide-player .tide-pc', { timeout: 60_000 });
  await page.waitForFunction(() => { const v = document.querySelector('video'); return !!v && v.currentTime > 0.5; }, null, { timeout: 60_000 });
}

test('loading screen appears on play and fades when the video plays', async ({ page, request }) => {
  const id = await firstEpisode(request);
  await login(page);
  await page.goto(`/web/#/details?id=${id}`);
  await page.locator('#itemDetailPage:not(.hide) .tide-dh-primary').click();
  await expect(page.locator('.tide-ld.show')).toBeVisible();
  await expect(page.locator('.tide-ld-line')).toContainText('S1 · E1');
  await page.waitForFunction(() => { const v = document.querySelector('video'); return !!v && v.currentTime > 0.5; }, null, { timeout: 60_000 });
  await expect(page.locator('.tide-ld.show')).toHaveCount(0);
});

test('back while a play is still starting cancels it: no stuck loading screen, no pull into the player later', async ({ page, request }) => {
  test.setTimeout(120_000);
  const id = await firstEpisode(request);
  await login(page);
  await page.goto(`/web/#/details?id=${id}`);
  await page.locator('#itemDetailPage:not(.hide) .tide-dh-primary').click();
  await expect(page.locator('.tide-ld.show')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.tide-ld.show')).toHaveCount(0);
  // jellyfin-web still opens the stream seconds later: Tide stops it. Watch the whole 60 s cancel window.
  const playerVideoPlaying = () => page.evaluate(() => { const v = document.querySelector<HTMLVideoElement>('.videoPlayerContainer video'); return !!v && !v.paused; });
  for (let t = 0; t < 65_000; t += 5_000) {
    await page.waitForTimeout(5_000);
    expect(page.url()).not.toContain('#/video');
    expect(await playerVideoPlaying()).toBe(false);
  }
});

test('Tide controls replace the stock OSD and drive playback', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'desktop controls');
  const id = await firstEpisode(request);
  await login(page);
  await startPlayback(page, id);
  await expect(page.locator('#videoOsdPage.tide-taken .videoOsdBottom')).toHaveCSS('opacity', '0');
  await page.mouse.move(700, 450);
  await expect(page.locator('.tide-pc-ep')).toContainText('S1 · E1');
  await page.locator('.tide-pc-play').click();
  await expect.poll(() => page.evaluate(() => document.querySelector('video')!.paused)).toBe(true);
  const t0 = await page.evaluate(() => document.querySelector('video')!.currentTime);
  await page.locator('.tide-pc-fw').click();
  await expect.poll(() => page.evaluate(() => document.querySelector('video')!.currentTime)).toBeGreaterThan(t0 + 5);
  const track = await page.locator('.tide-pc-track').boundingBox();
  await page.mouse.click(track!.x + track!.width * 0.5, track!.y + track!.height / 2);
  await expect.poll(async () => page.evaluate(() => { const v = document.querySelector('video')!; return v.currentTime / v.duration; })).toBeGreaterThan(0.4);
});

test('one skip button: Tide\'s pill names each segment and Jellyfin\'s own skip button stays hidden', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'desktop controls');
  const id = await firstEpisode(request);
  // Like a server with Intro Skipper: a recap from the start, then the intro. Jellyfin's player reads the same list.
  await page.route('**/MediaSegments/**', (r) => r.fulfill({ json: { Items: [
    { Id: 'a', ItemId: id, Type: 'Recap', StartTicks: 0, EndTicks: 8e7 },
    { Id: 'b', ItemId: id, Type: 'Intro', StartTicks: 8e7, EndTicks: 20e7 }], TotalRecordCount: 2, StartIndex: 0 } }));
  // Jellyfin's player only asks for segments when the server says the media has some.
  await page.route('**/Items/*/PlaybackInfo**', async (r) => {
    const res = await r.fetch();
    const j = await res.json();
    for (const m of j.MediaSources ?? []) m.HasSegments = true;
    await r.fulfill({ response: res, json: j });
  });
  await login(page);
  await startPlayback(page, id);
  const pill = page.locator('.tide-pc-skip.show');
  await expect(pill).toContainText('Skip recap');
  await pill.locator('button').click();
  await expect(pill).toContainText('Skip intro', { timeout: 15_000 });
  // Jellyfin asks to skip intros by default, so it has made its own button by now; it never shows.
  await expect(page.locator('.skip-button-container .skip-button')).toHaveCount(1);
  await expect(page.locator('.skip-button-container')).toBeHidden();
  await pill.locator('button').click();
  await expect.poll(() => page.evaluate(() => document.querySelector('video')!.currentTime)).toBeGreaterThan(19);
  await expect(page.locator('.tide-pc-skip.show')).toHaveCount(0);
  await expect(page.locator('.skip-button-container')).toBeHidden();
});

test('controls hide after 3 s and come back on mouse move; paused screen after 3 s', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'mouse idle');
  const id = await firstEpisode(request);
  await login(page);
  await startPlayback(page, id);
  await page.mouse.move(700, 450);
  await page.waitForTimeout(3600);
  await expect(page.locator('.tide-player.tide-pc-idle')).toHaveCount(1);
  await page.mouse.move(710, 460);
  await expect(page.locator('.tide-player.tide-pc-idle')).toHaveCount(0);
  await page.keyboard.press('k');
  await page.waitForTimeout(4400);
  await expect(page.locator('.tide-player.tide-pz-on')).toHaveCount(1);
  await expect(page.locator('.tide-pz-line')).toContainText('S1 · E1');
});

test('episodes shelf plays another episode; settings lists real streams', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'desktop');
  const id = await firstEpisode(request);
  await login(page);
  await startPlayback(page, id);
  await page.mouse.move(700, 450);
  await page.keyboard.press('s');
  await expect(page.locator('.tide-pmset.open')).toBeVisible();
  await expect(page.locator('.tide-pmset [data-go="audio"]')).toBeVisible();
  await expect(page.locator('.tide-pmset [data-go="playbackrate"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('e');
  await expect(page.locator('.tide-pshelf.open [data-id]').nth(1)).toBeVisible();
  await page.locator('.tide-pshelf.open .tide-wide').nth(1).click();
  await expect(page.locator('.tide-pc-ep')).toContainText('E2', { timeout: 60_000 });
});

test('countdown card appears at the credits and starts the next episode', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'desktop');
  test.setTimeout(150_000); // plays an episode's end and starts the next
  const a = await auth(request);
  const cfgUrl = `/Plugins/${PLUGIN_ID}/Configuration`;
  const original = await (await request.get(cfgUrl, { headers: a.headers })).json();
  await request.post(cfgUrl, { headers: a.headers, data: { ...original, CreditsFallbackSeconds: 10 } });
  try {
    const id = await firstEpisode(request);
    await login(page);
    await startPlayback(page, id);
    await page.evaluate(() => { const v = document.querySelector('video')!; v.currentTime = v.duration - 8; });
    await expect(page.locator('.tide-end.show')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.tide-end-cd')).toContainText('Next episode in');
    // The ring fills every frame, not in steps at each position update.
    const fill = await page.evaluate(async () => {
      const arc = document.querySelector('.tide-end.show .tide-end-ar')!;
      const out: number[] = [];
      for (let i = 0; i < 12; i++) { out.push(parseFloat(getComputedStyle(arc).strokeDashoffset)); await new Promise((r) => setTimeout(r, 50)); }
      return out;
    });
    expect(new Set(fill).size).toBeGreaterThanOrEqual(10);
    expect(fill[fill.length - 1]).toBeLessThan(fill[0]);
    await expect(page.locator('.tide-pc-ep')).toContainText('E2', { timeout: 60_000 });
  } finally {
    await request.post(cfgUrl, { headers: (await auth(request)).headers, data: { ...original, CreditsFallbackSeconds: original.CreditsFallbackSeconds ?? 35 } });
  }
});

test('pressing a skip button over and over keeps the controls up and never pauses', async ({ page, request }, info) => {
  const id = await firstEpisode(request);
  await login(page);
  await startPlayback(page, id);
  const phone = info.project.name === 'phone';
  // Back 10 s stays near the start of the 52 s test clip however often it is pressed.
  const back = page.locator(phone ? '.tide-pc-ctr .tide-pc-b >> nth=0' : '.tide-pc-rw');
  const box = (await back.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  if (!phone) await page.mouse.move(x, y);
  // Count every pause and every hide: a press landing after the controls hid used to pause, and a later press on
  // the paused screen played again, so only the event log shows it.
  await page.evaluate(() => {
    const w = window as any; w.__pauses = 0; w.__hides = 0;
    document.querySelector('video')!.addEventListener('pause', () => w.__pauses++);
    const root = document.querySelector('.tide-player')!;
    new MutationObserver(() => { if (root.classList.contains('tide-pc-idle')) w.__hides++; }).observe(root, { attributes: true, attributeFilter: ['class'] });
  });
  // A still pointer pressing for longer than the 3 s idle delay: no pointermove ever arrives.
  for (let i = 0; i < 18; i++) {
    if (phone) await page.touchscreen.tap(x, y);
    else { await page.mouse.down(); await page.mouse.up(); }
    await page.waitForTimeout(350);
  }
  expect(await page.evaluate(() => ({ pauses: (window as any).__pauses, hides: (window as any).__hides }))).toEqual({ pauses: 0, hides: 0 });
  expect(await page.evaluate(() => document.querySelector('video')!.paused)).toBe(false);
});

test('phone: double-tap right seeks forward', async ({ page, request }, info) => {
  test.skip(info.project.name !== 'phone', 'phone only');
  const id = await firstEpisode(request);
  await login(page);
  await startPlayback(page, id);
  const t0 = await page.evaluate(() => document.querySelector('video')!.currentTime);
  const vp = page.viewportSize()!;
  await page.touchscreen.tap(vp.width * 0.85, vp.height / 2);
  await page.touchscreen.tap(vp.width * 0.85, vp.height / 2);
  await expect.poll(() => page.evaluate(() => document.querySelector('video')!.currentTime)).toBeGreaterThan(t0 + 5);
});

test('enablePlayer=false keeps the stock OSD', async ({ page, request }) => {
  const a = await auth(request);
  const cfgUrl = `/Plugins/${PLUGIN_ID}/Configuration`;
  const original = await (await request.get(cfgUrl, { headers: a.headers })).json();
  await request.post(cfgUrl, { headers: a.headers, data: { ...original, EnablePlayer: false } });
  try {
    const id = await firstEpisode(request);
    await login(page);
    await page.goto(`/web/#/details?id=${id}`);
    await page.locator('#itemDetailPage:not(.hide) .tide-dh-primary').click();
    await page.waitForSelector('#videoOsdPage:not(.hide)', { timeout: 60_000 });
    await page.waitForTimeout(1500);
    await expect(page.locator('.tide-player')).toHaveCount(0);
  } finally {
    await request.post(cfgUrl, { headers: (await auth(request)).headers, data: { ...original, EnablePlayer: true } });
  }
});

test('episode detail page renders for an Episode id', async ({ page, request }) => {
  const id = await firstEpisode(request);
  await login(page);
  await page.goto(`/web/#/details?id=${id}`);
  await expect(page.locator('#itemDetailPage:not(.hide) .tide-dh-kick')).toContainText('SEASON 1 · EPISODE 1');
  await expect(page.locator('.tide-dh-back')).toBeVisible();
  await expect(page.locator('[data-id] .tide-wide-tag', { hasText: 'NOW VIEWING' })).toBeVisible();
});

test('shelf keeps full-size cards in long seasons; back button leaves the player', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'desktop');
  const id = await firstEpisode(request);
  await login(page);
  await startPlayback(page, id);
  await page.mouse.move(700, 450);
  await page.keyboard.press('e');
  await expect(page.locator('.tide-pshelf.open .tide-wide').first()).toBeVisible();
  // Simulate a 22-episode season: the cards must not shrink to fit.
  await page.evaluate(() => { const t = document.querySelector('.tide-pshelf .tide-row-track')!; const c = t.firstElementChild!; for (let i = 0; i < 20; i++) t.append(c.cloneNode(true)); });
  const w = await page.locator('.tide-pshelf .tide-wide').first().evaluate((e) => e.getBoundingClientRect().width);
  expect(w).toBeGreaterThan(300);
  await page.keyboard.press('Escape');
  await page.mouse.move(705, 455);
  await page.locator('.tide-pc-back').click();
  await expect(page).toHaveURL(/#\/details\?id=/);
  await expect(page.locator('.tide-player')).toHaveCount(0);
});

test('vertical wheel over the episode shelf moves card by card and never touches the volume', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'desktop');
  const id = await firstEpisode(request);
  await login(page);
  await startPlayback(page, id);
  await page.mouse.move(700, 450);
  await page.keyboard.press('e');
  await expect(page.locator('.tide-pshelf.open .tide-wide').first()).toBeVisible();
  await page.evaluate(() => { const t = document.querySelector('.tide-pshelf .tide-row-track')!; const c = t.firstElementChild!; for (let i = 0; i < 20; i++) t.append(c.cloneNode(true)); });
  await page.waitForTimeout(700); // the shelf slides up
  const track = page.locator('.tide-pshelf .tide-row-track');
  // Card edges the row may rest on, and where it is now, in cards.
  const at = () => track.evaluate((t) => t.scrollLeft / ((t.children[1] as HTMLElement).offsetLeft - (t.children[0] as HTMLElement).offsetLeft));
  const volume = () => page.evaluate(() => document.querySelector('video')!.volume);
  const v0 = await volume();
  const start = await at();
  const box = (await track.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // A mouse, one notch at a time: used to be snapped straight back after every notch.
  let last = start;
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(700);
    const now = await at();
    expect(now).toBeGreaterThan(last + 0.9);
    expect(Math.abs(now - Math.round(now))).toBeLessThan(0.02);
    last = now;
  }
  // A trackpad: many small steps, then at rest on a card.
  for (let i = 0; i < 20; i++) { await page.mouse.wheel(0, -12); await page.waitForTimeout(16); }
  await page.waitForTimeout(700);
  const back = await at();
  expect(back).toBeLessThan(last - 0.9);
  expect(Math.abs(back - Math.round(back))).toBeLessThan(0.02);
  expect(await volume()).toBe(v0);
});

test('movies: no Episodes or Next episode buttons in the player', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'desktop');
  const a = await auth(request);
  const r = await request.get(`/Items?userId=${a.userId}&Recursive=true&IncludeItemTypes=Movie&SearchTerm=Sintel`, { headers: a.headers });
  const id = (await r.json()).Items[0].Id as string;
  await login(page);
  await startPlayback(page, id);
  await page.mouse.move(700, 450);
  await expect(page.locator('.tide-pc-play')).toBeVisible();
  await expect(page.locator('.tide-pc-epbtn')).toBeHidden();
  await expect(page.locator('.tide-pc-next')).toBeHidden();
});

test('settings menu drives the default player: speed, aspect ratio, playback info; stock sheets stay hidden', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'desktop');
  const id = await firstEpisode(request);
  await login(page);
  await startPlayback(page, id);
  await page.mouse.move(700, 450);
  await page.locator('.tide-pc-set').click();
  await expect(page.locator('.tide-pmset.open [data-go="playbackrate"]')).toBeVisible();
  await expect(page.locator('.tide-pmset [data-go="suboffset"]')).toHaveCount(0);
  const visibleSheet = () => page.evaluate(() => [...document.querySelectorAll('.actionSheet')].some((s) => getComputedStyle(s.closest('.dialogContainer') ?? s).opacity !== '0'));
  await page.locator('.tide-pmset [data-go="playbackrate"]').click();
  expect(await visibleSheet()).toBe(false);
  await page.locator('.tide-pmset-sub [data-pick="1.5"]').click();
  await expect.poll(() => page.evaluate(() => document.querySelector('video')!.playbackRate)).toBe(1.5);
  await expect(page.locator('.tide-pmset [data-go="playbackrate"] .tide-pm-val')).toHaveText('1.5x');
  await page.locator('.tide-pmset [data-go="aspectratio"]').click();
  await page.locator('.tide-pmset-sub [data-pick="cover"]').click();
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('video')!).objectFit)).toBe('cover');
  await page.locator('.tide-pmset [data-toggle="stats"]').click();
  await expect(page.locator('.playerStats:not(.hide)')).toBeVisible();
  expect(page.url()).toContain('#/video');
  await expect(page.locator('.actionSheet.opened')).toHaveCount(0);
});

test('subtitles menu: pick, Timing drives the stock offset', async ({ page, request }, info) => {
  test.skip(info.project.name === 'phone', 'desktop');
  const id = await firstEpisode(request);
  await login(page);
  await startPlayback(page, id);
  await page.mouse.move(700, 450);
  await page.keyboard.press('c');
  const menu = page.locator('.tide-pmsub.open');
  await expect(menu).toBeVisible();
  await expect(menu.locator('[data-sub]').nth(1)).toBeVisible();
  await expect(menu.locator('.tide-pmsub-search')).toBeHidden(); // only with many tracks
  await menu.locator('[data-sub]').nth(1).click();
  await expect(menu.locator('[data-sub]').nth(1)).toHaveClass(/\bon\b/);
  await menu.locator('[data-sync="1"]').click();
  await expect.poll(() => page.evaluate(() => (document.querySelector('.subtitleSyncSlider') as HTMLInputElement | null)?.value)).toBe('0.1');
  await expect(menu.locator('output')).toHaveText('+0.1 s');
  await expect(page.locator('.actionSheet.opened')).toHaveCount(0);
});

test.describe('phone held sideways (short screen)', () => {
  // A landscape phone with the browser bars showing leaves about 760 × 250 CSS px.
  test.use({ viewport: { width: 760, height: 250 } });
  test('controls, menus and the episode shelf fit without overlapping', async ({ page, request }, info) => {
    test.skip(info.project.name !== 'phone', 'touch landscape');
    const id = await firstEpisode(request);
    await login(page);
    await startPlayback(page, id);
    const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
    const hd = await box('.tide-pc-hd'), ctr = await box('.tide-pc-ctr'), scr = await box('.tide-pc-scr'), row = await box('.tide-pc-row');
    expect(hd.y).toBeGreaterThanOrEqual(0);
    expect(hd.y + hd.height).toBeLessThanOrEqual(ctr.y);
    expect(ctr.y + ctr.height).toBeLessThanOrEqual(scr.y);
    expect(scr.y + scr.height).toBeLessThanOrEqual(row.y);
    expect(row.y + row.height).toBeLessThanOrEqual(250);

    const fits = async (sel: string) => {
      const m = await box(sel);
      expect(m.y).toBeGreaterThanOrEqual(0);
      expect(m.y + m.height).toBeLessThanOrEqual(row.y);
      expect(m.height).toBeGreaterThanOrEqual(140);
    };
    await page.locator('.tide-pc-set').tap();
    await expect(page.locator('.tide-pmset.open [data-go="playbackrate"]')).toBeVisible();
    await fits('.tide-pmset');
    await page.locator('.tide-pc-set').tap();
    await expect(page.locator('.tide-pmset.open')).toHaveCount(0);

    await page.locator('.tide-pc-subs').tap();
    await expect(page.locator('.tide-pmsub.open')).toHaveCount(1);
    await fits('.tide-pmsub');
    await page.locator('.tide-pc-subs').tap();
    await expect(page.locator('.tide-pmsub.open')).toHaveCount(0);

    await page.locator('.tide-pc-epbtn').tap();
    await expect(page.locator('.tide-pshelf.open')).toHaveCount(1);
    await page.waitForTimeout(700); // the shelf slides up
    const sh = await box('.tide-pshelf .tide-eps');
    expect(sh.y).toBeGreaterThanOrEqual(0);
    expect(sh.y + sh.height).toBeLessThanOrEqual(scr.y);
  });
});
