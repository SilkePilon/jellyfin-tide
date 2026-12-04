import { currentLocalVideo, findPlaybackManager, isCasting, playStock, resetStockPlayback, showRemote, stopStock } from '../src/api/stockPlayback';

type Factory = ((...a: unknown[]) => unknown) & { toString(): string };

/** Fake webpack 5 runtime: `push([[ids], modules, runtime])` calls `runtime(require)` like jsonp's callback does. */
function installWebpack(factories: Record<string, string>, exportsById: Record<string, unknown>) {
  const m: Record<string, Factory> = {};
  for (const [id, src] of Object.entries(factories)) {
    const f = (() => {}) as Factory;
    f.toString = () => src;
    m[id] = f;
  }
  const req = Object.assign((id: string) => exportsById[id], { m });
  const chunk: unknown[] = [];
  (chunk as unknown as { push: (d: unknown[]) => void }).push = (d: unknown[]) => { const rt = d[2] as ((r: typeof req) => void) | undefined; rt?.(req); };
  (self as unknown as { webpackChunk: unknown }).webpackChunk = chunk;
  return req;
}

function fakePM(local: boolean) {
  return {
    play: vi.fn().mockResolvedValue(undefined),
    getCurrentPlayer: () => ({ isLocalPlayer: local }),
    isPlayingLocally: () => false,
  };
}

const PM_SRC = 'function(e,t,n){var o=[{key:"getCurrentPlayer",value:function(){}},{key:"isPlayingLocally",value:function(){}}]}';

afterEach(() => {
  delete (self as unknown as { webpackChunk?: unknown }).webpackChunk;
  delete (window as unknown as { Emby?: unknown }).Emby;
  resetStockPlayback();
});

test('finds the playbackManager export by its factory source and memoises it', () => {
  const pm = fakePM(true);
  installWebpack({ 1: 'function(){return 1}', 42: PM_SRC }, { 1: {}, 42: { A: 'x', f: pm } });
  expect(findPlaybackManager()).toBe(pm);
  delete (self as unknown as { webpackChunk?: unknown }).webpackChunk;
  expect(findPlaybackManager()).toBe(pm); // memoised: no second walk through webpack
});

test('null without webpackChunk or without a matching factory', () => {
  expect(findPlaybackManager()).toBeNull();
  resetStockPlayback();
  installWebpack({ 1: 'function(){}' }, { 1: {} });
  expect(findPlaybackManager()).toBeNull();
});

test('a lookup that throws resolves to null', () => {
  (self as unknown as { webpackChunk: unknown }).webpackChunk = { push: () => { throw new Error('boom'); } };
  expect(findPlaybackManager()).toBeNull();
});

test('isCasting follows the current player', () => {
  installWebpack({ 7: PM_SRC }, { 7: { f: fakePM(false) } });
  expect(isCasting()).toBe(true);
  resetStockPlayback();
  installWebpack({ 7: PM_SRC }, { 7: { f: fakePM(true) } });
  expect(isCasting()).toBe(false);
  resetStockPlayback();
  delete (self as unknown as { webpackChunk?: unknown }).webpackChunk;
  expect(isCasting()).toBe(false);
});

test('playStock passes the options through, false without a manager', async () => {
  expect(await playStock({ ids: ['a'] })).toBe(false);
  resetStockPlayback();
  const pm = fakePM(true);
  installWebpack({ 7: PM_SRC }, { 7: { f: pm } });
  (window as any).ApiClient = { serverId: () => 'srv' };
  expect(await playStock({ ids: ['a'], startPositionTicks: 5, subtitleStreamIndex: 3 })).toBe(true);
  expect(pm.play).toHaveBeenCalledWith({ ids: ['a'], startPositionTicks: 5, subtitleStreamIndex: 3, serverId: 'srv' });
  delete (window as any).ApiClient;
});

test('showRemote opens the stock now-playing page', () => {
  const showNowPlaying = vi.fn();
  (window as any).Emby = { Page: { showNowPlaying } };
  showRemote();
  expect(showNowPlaying).toHaveBeenCalled();
});

test('currentLocalVideo: the manager item when it plays locally, {} for a stock <video> still starting, else null', () => {
  const pm = { ...fakePM(true), isPlayingLocally: vi.fn(() => false), currentItem: vi.fn(() => ({ Id: 'm' })) };
  installWebpack({ 7: PM_SRC }, { 7: { f: pm } });
  expect(currentLocalVideo()).toBeNull();
  const box = document.createElement('div');
  box.className = 'videoPlayerContainer';
  const v = document.createElement('video');
  box.append(v);
  document.body.append(box);
  expect(currentLocalVideo()).toBeNull(); // paused
  Object.defineProperty(v, 'paused', { value: false });
  expect(currentLocalVideo()).toEqual({});
  pm.isPlayingLocally.mockReturnValue(true);
  expect(currentLocalVideo()).toEqual({ Id: 'm' });
  box.remove();
});

test('stopStock stops each local video player by name (a start in flight is not the current player)', () => {
  const html = { name: 'Html Video Player', isLocalPlayer: true, canPlayMediaType: (t: string) => t === 'Video' };
  const audio = { name: 'Html Audio Player', isLocalPlayer: true, canPlayMediaType: (t: string) => t === 'Audio' };
  const cast = { name: 'Chromecast', isLocalPlayer: false };
  const pm = { ...fakePM(true), stop: vi.fn(), getPlayers: () => [html, audio, cast] };
  installWebpack({ 7: PM_SRC }, { 7: { f: pm } });
  stopStock();
  expect(pm.stop.mock.calls).toEqual([[html]]);
});
