import { play, playShuffle } from '../src/api/actions';
import { isCasting, isNativeVideoPlayer, playStock, showRemote } from '../src/api/stockPlayback';

vi.mock('../src/api/stockPlayback', () => ({ isCasting: vi.fn(() => false), isNativeVideoPlayer: vi.fn(() => false), playStock: vi.fn(async () => true), showRemote: vi.fn() }));

const events: string[] = [];
const endEvents: number[] = [];
const onPlay = (e: Event) => events.push((e as CustomEvent<{ id: string }>).detail.id);
const onPlayEnd = () => endEvents.push(1);

beforeEach(() => {
  (window as any).ApiClient = { serverAddress: () => 'http://jf', accessToken: () => 't', getCurrentUserId: () => 'u', deviceId: () => 'dev1' };
  location.hash = '#/home';
  events.length = 0;
  endEvents.length = 0;
  window.addEventListener('tide:play', onPlay);
  window.addEventListener('tide:playend', onPlayEnd);
  vi.mocked(isCasting).mockReturnValue(false);
  vi.mocked(isNativeVideoPlayer).mockReturnValue(false);
  vi.mocked(playStock).mockResolvedValue(true);
  vi.mocked(showRemote).mockClear();
  vi.mocked(playStock).mockClear();
});
afterEach(() => {
  window.removeEventListener('tide:play', onPlay);
  window.removeEventListener('tide:playend', onPlayEnd);
  delete (window as any).ApiClient;
  vi.restoreAllMocks();
});

function route(userData: unknown = { PlaybackPositionTicks: 0 }) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const u = String(url);
    if (u.includes('/Sessions?')) return new Response(JSON.stringify([{ Id: 'sess1', DeviceId: 'dev1' }]));
    if (u.includes('/UserData')) return new Response(JSON.stringify(userData));
    if (u.includes('/Playing')) return new Response(null, { status: 204 });
    return new Response('nope', { status: 404 });
  });
}

test('local: plays through the stock manager with resume point and subtitle, shows the loading screen', async () => {
  const f = route({ PlaybackPositionTicks: 777, Played: false });
  await play('item1', undefined, { subtitleStreamIndex: 3 });
  expect(playStock).toHaveBeenCalledWith({ ids: ['item1'], startPositionTicks: 777, subtitleStreamIndex: 3, audioStreamIndex: undefined });
  expect(events).toEqual(['item1']);
  expect(showRemote).not.toHaveBeenCalled();
  expect(f.mock.calls.some(([u]) => String(u).includes('/Playing'))).toBe(false);
});

test('casting: no loading screen, opens the remote page after starting', async () => {
  route();
  vi.mocked(isCasting).mockReturnValue(true);
  await play('item1', 0);
  expect(playStock).toHaveBeenCalledWith({ ids: ['item1'], startPositionTicks: undefined, subtitleStreamIndex: undefined, audioStreamIndex: undefined });
  expect(events).toEqual([]);
  expect(showRemote).toHaveBeenCalled();
});

test('falls back to the server PlayNow with the subtitle index when the stock manager is missing', async () => {
  const f = route({ PlaybackPositionTicks: 0 });
  vi.mocked(playStock).mockResolvedValue(false);
  await play('item1', undefined, { subtitleStreamIndex: -1, audioStreamIndex: 2 });
  const post = f.mock.calls.map(([u]) => String(u)).find((u) => u.includes('/Playing'))!;
  expect(post).toBe('http://jf/Sessions/sess1/Playing?playCommand=PlayNow&itemIds=item1&subtitleStreamIndex=-1&audioStreamIndex=2');
});

test('a stock play that throws also falls back to the server', async () => {
  const f = route();
  vi.mocked(playStock).mockRejectedValue(new Error('boom'));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await play('item1');
  expect(f.mock.calls.some(([u]) => String(u).includes('/Sessions/sess1/Playing?playCommand=PlayNow&itemIds=item1'))).toBe(true);
});

test('shuffle goes through the stock manager too', async () => {
  const f = route();
  await playShuffle('series1');
  expect(playStock).toHaveBeenCalledWith({ ids: ['series1'], shuffle: true });
  expect(f.mock.calls.some(([u]) => String(u).includes('/Playing'))).toBe(false);
});

test('casting: the server fallback also opens the remote page', async () => {
  route();
  vi.mocked(isCasting).mockReturnValue(true);
  vi.mocked(playStock).mockResolvedValue(false);
  await play('item1', 0);
  expect(showRemote).toHaveBeenCalledTimes(1);
  vi.mocked(showRemote).mockClear();
  await playShuffle('series1');
  expect(showRemote).toHaveBeenCalledTimes(1);
});

test('a player that turns remote while the play starts still gets the remote page', async () => {
  route();
  vi.mocked(isCasting).mockReturnValueOnce(false).mockReturnValue(true);
  await play('item1', 0);
  expect(events).toEqual(['item1']); // K1 went up (local at the time); the remote page's route change takes it down
  expect(showRemote).toHaveBeenCalledTimes(1);
});

test('native mobile player: no loading screen dispatched, playback still goes through stock manager', async () => {
  route();
  vi.mocked(isNativeVideoPlayer).mockReturnValue(true);
  await play('item1', 0);
  expect(playStock).toHaveBeenCalledWith({ ids: ['item1'], startPositionTicks: undefined, subtitleStreamIndex: undefined, audioStreamIndex: undefined });
  expect(events).toEqual([]);
  expect(showRemote).not.toHaveBeenCalled();
});

test('a player that resolves to a native video player dismisses the loading screen via tide:playend', async () => {
  route();
  vi.mocked(isNativeVideoPlayer).mockReturnValueOnce(false).mockReturnValue(true);
  await play('item1', 0);
  expect(events).toEqual(['item1']);
  expect(endEvents).toHaveLength(1);
});
