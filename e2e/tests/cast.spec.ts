import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { login } from './auth';

const CLIENT = 'MediaBrowser Client="e2e", Device="e2e", DeviceId="e2e", Version="1"';
test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

async function auth(request: APIRequestContext) {
  const r = await request.post('/Users/AuthenticateByName', { headers: { Authorization: CLIENT }, data: { Username: 'tide', Pw: 'tide' } });
  const j = await r.json();
  return { headers: { Authorization: `${CLIENT}, Token="${j.AccessToken}"` }, userId: j.User.Id as string };
}
/** Blender Shorts S01E01: the fixture with an English .srt next to it. */
async function subtitledEpisode(request: APIRequestContext) {
  const a = await auth(request);
  const r = await request.get(`/Items?userId=${a.userId}&Recursive=true&IncludeItemTypes=Episode&SortBy=ParentIndexNumber,IndexNumber&Fields=MediaStreams`, { headers: a.headers });
  const ep = (await r.json()).Items[0];
  const sub = (ep.MediaStreams ?? []).find((s: { Type: string }) => s.Type === 'Subtitle');
  return { id: ep.Id as string, subIndex: sub?.Index as number };
}
async function sessionOf(page: Page, request: APIRequestContext) {
  const a = await auth(request);
  const deviceId = await page.evaluate(() => (window as unknown as { ApiClient: { deviceId(): string } }).ApiClient.deviceId());
  const r = await request.get(`/Sessions?deviceId=${encodeURIComponent(deviceId)}`, { headers: a.headers });
  return (await r.json())[0];
}

test('the subtitle picked on the details page is the one that plays', async ({ page, request }) => {
  const { id, subIndex } = await subtitledEpisode(request);
  expect(subIndex).toBeGreaterThanOrEqual(0);
  await login(page);
  await page.goto(`/web/#/details?id=${id}`);
  const pill = page.locator('#itemDetailPage:not(.hide) .tide-dh-subs');
  await expect(pill).toBeVisible();
  await pill.click();
  await page.locator('.tide-dh-subswrap .tide-pop [role=menuitem]', { hasText: 'English' }).first().click();
  await expect(pill).toContainText('English');
  await page.locator('#itemDetailPage:not(.hide) .tide-dh-primary').click();
  await page.waitForFunction(() => { const v = document.querySelector('video'); return !!v && v.currentTime > 0.5; }, null, { timeout: 60_000 });
  await expect.poll(async () => (await sessionOf(page, request))?.PlayState?.SubtitleStreamIndex, { timeout: 30_000 }).toBe(subIndex);
});

test('casting: playback starts on the remote player and the phone shows the stock remote, not the loading screen', async ({ browser, request }, info) => {
  test.skip(info.project.name === 'phone', 'one run is enough: the flow is the same');
  const { id } = await subtitledEpisode(request);
  // The "TV": a second jellyfin-web session that accepts remote control, like a Chromecast receiver does.
  const tvCtx = await browser.newContext({ locale: 'en-US' });
  const tv = await tvCtx.newPage();
  await login(tv);
  // Remote Control targets are identified by session id.
  await expect.poll(async () => (await sessionOf(tv, request))?.Id, { timeout: 30_000 }).toBeTruthy();
  const tvSession = (await sessionOf(tv, request)).Id as string;

  const phone = await (await browser.newContext({ locale: 'en-US' })).newPage();
  await login(phone);
  // Pick the TV as the current player, as the cast menu does (playerSelectionMenu -> trySetActivePlayer).
  await expect.poll(() => phone.evaluate(async (sid) => {
    let req: any = null;
    (self as any).webpackChunk.push([[`e2e-${Math.random()}`], {}, (r: any) => { req = r; }]);
    const id = Object.keys(req.m).find((k) => { const s = String(req.m[k]); return s.includes('getCurrentPlayer') && s.includes('isPlayingLocally'); })!;
    const pm: any = Object.values(req(id)).find((v: any) => v && typeof v.getTargets === 'function');
    const targets = await pm.getTargets();
    const t = targets.find((x: any) => x.id === sid);
    if (!t) return false;
    await pm.trySetActivePlayer(t.playerName, t);
    return pm.getCurrentPlayer()?.isLocalPlayer === false;
  }, tvSession), { timeout: 30_000 }).toBe(true);

  await phone.goto(`/web/#/details?id=${id}`);
  await phone.locator('#itemDetailPage:not(.hide) .tide-dh-primary').click();
  await expect(phone).toHaveURL(/#\/queue/, { timeout: 30_000 });
  await expect(phone.locator('.tide-ld.show')).toHaveCount(0);
  await expect.poll(async () => (await sessionOf(tv, request))?.NowPlayingItem?.Id, { timeout: 60_000 }).toBe(id);
  await tvCtx.close();
});
