/**
 * jellyfin-web's own playbackManager, reached through the webpack runtime (12.4 has no global for it).
 *
 * Playing through it instead of a server `PlayNow` round trip means playback starts on whatever player the user has
 * picked, including a Chromecast, and does not depend on this browser's websocket being connected. The 12.4 runtime
 * exposes the module factories (`require.m`), not the module cache, so the module is found by its factory source and
 * then `require`d: it is loaded at app start, so that returns the live instance. See
 * docs/superpowers/specs/2026-12-04-tide-cast-and-subtitle-picker-design.md.
 */
export interface StockPlayer {
  id?: string;
  name?: string;
  isLocalPlayer?: boolean;
  priority?: number;
  canPlayMediaType?(t: string): boolean;
}
export interface StockPM {
  play(options: Record<string, unknown>): Promise<unknown> | unknown;
  getCurrentPlayer(): StockPlayer | null | undefined;
  isPlayingLocally(mediaTypes?: string[]): boolean;
  stop?(player?: unknown): unknown;
  currentItem?(player: unknown): unknown;
  getPlayers?(): StockPlayer[];
}
export interface StockPlayOptions {
  ids: string[]; startPositionTicks?: number; subtitleStreamIndex?: number; audioStreamIndex?: number; mediaSourceId?: string; shuffle?: boolean;
}

type WebpackRequire = ((id: string) => unknown) & { m?: Record<string, { toString(): string }> };

let cached: StockPM | null | undefined;

const isPM = (v: unknown): v is StockPM => {
  const o = v as Partial<StockPM> | null;
  return !!o && typeof o === 'object' && typeof o.play === 'function' && typeof o.getCurrentPlayer === 'function' && typeof o.isPlayingLocally === 'function';
};

function lookup(): StockPM | null {
  const chunks = (self as unknown as { webpackChunk?: { push(d: unknown[]): unknown } }).webpackChunk;
  if (!chunks || typeof chunks.push !== 'function') return null;
  let req: WebpackRequire | null = null;
  chunks.push([[`tide-${Date.now()}-${Math.random()}`], {}, (r: WebpackRequire) => { req = r; }]);
  const r = req as WebpackRequire | null;
  if (!r?.m) return null;
  for (const id of Object.keys(r.m)) {
    let src = '';
    try { src = String(r.m[id]); } catch { continue; }
    if (!src.includes('getCurrentPlayer') || !src.includes('isPlayingLocally')) continue;
    let exp: unknown;
    try { exp = r(id); } catch { continue; }
    if (isPM(exp)) return exp;
    if (exp && typeof exp === 'object') {
      const hit = Object.values(exp as Record<string, unknown>).find(isPM);
      if (hit) return hit;
    }
  }
  return null;
}

/** The stock playbackManager, or null when it can't be found (another jellyfin-web build). Memoised once found. */
export function findPlaybackManager(): StockPM | null {
  if (cached) return cached;
  try { cached = lookup(); } catch { cached = null; }
  const found = cached;
  if (!found) cached = undefined; // retry next time: the app may still be starting
  return found ?? null;
}

/** Test hook. */
export function resetStockPlayback(): void { cached = undefined; }

/** True when the current player is a remote one (Chromecast, another session via "Play on"). */
export function isCasting(): boolean {
  try { return findPlaybackManager()?.getCurrentPlayer()?.isLocalPlayer === false; } catch { return false; }
}

interface NativeBridge { isEnabled?: boolean | (() => unknown) }

function readBridgeEnabled(b: unknown): boolean | null {
  if (!b || typeof b !== 'object') return null;
  const e = (b as NativeBridge).isEnabled;
  if (typeof e === 'function') {
    try { return !!(e as () => unknown)(); } catch { return null; }
  }
  return typeof e === 'boolean' ? e : null;
}

const WEB_OSD_ID = /^(htmlvideoplayer|mpvvideoplayer)$/i;
const IGNORED_ID = /^(youtubeplayer)$/i;
const NON_VIDEO_RE = /audio|photo|book|comic|pdf/i;

/** True when a local video player plugin renders its own native UI instead of jellyfin-web's `#/video` OSD. */
function isNativeLocalVideoPlayer(
  p: StockPlayer | null | undefined,
  nativeBridge: boolean | null,
  externalBridge: boolean | null,
): boolean {
  if (!p || p.isLocalPlayer !== true) return false;
  if (p.canPlayMediaType && !p.canPlayMediaType('Video')) return false;
  const id = (p.id ?? '').trim();
  const name = (p.name ?? '').trim();
  if (!id && !name) return false;
  // Android keeps its bridge objects on window even when the user chose the web player: honour isEnabled() === false.
  if (nativeBridge === false && (/^(exoplayer|nativeplayer)$/i.test(id) || /exo\s*player|native\s*player/i.test(name))) return false;
  if (externalBridge === false && (/^externalplayer$/i.test(id) || /external\s*player/i.test(name))) return false;
  if (id) {
    if (WEB_OSD_ID.test(id) || IGNORED_ID.test(id) || NON_VIDEO_RE.test(id)) return false;
    return true;
  }
  if (/html\s*video|mpv|youtube/i.test(name) || NON_VIDEO_RE.test(name)) return false;
  return true;
}

/**
 * True when local video playback is handled by a native / external mobile app player (Android ExoPlayer or External
 * player, iOS Native Video Player, etc.) rather than a player that opens `#/video` (HTML video or Desktop mpv).
 * Those players render on top of the WebView without navigating to `#/video`, so Tide's player never mounts and
 * Tide's loading screen would stay stuck behind them when the user goes back.
 */
export function isNativeVideoPlayer(): boolean {
  if (isCasting()) return false;
  let nativeBridge: boolean | null = null;
  let externalBridge: boolean | null = null;
  try {
    const w = window as unknown as { NativePlayer?: unknown; ExternalPlayer?: unknown };
    nativeBridge = readBridgeEnabled(w.NativePlayer);
    externalBridge = readBridgeEnabled(w.ExternalPlayer);
    if (nativeBridge === true || externalBridge === true) return true;
  } catch { /* ignore */ }
  try {
    const pm = findPlaybackManager();
    if (!pm) return false;
    if (isNativeLocalVideoPlayer(pm.getCurrentPlayer(), nativeBridge, externalBridge)) return true;
    const players = pm.getPlayers?.() ?? [];
    return players.some((p) => p.canPlayMediaType?.('Video') === true && isNativeLocalVideoPlayer(p, nativeBridge, externalBridge));
  } catch { return false; }
}

/** Play on the current player. Resolves false when the stock manager is not available. */
export async function playStock(o: StockPlayOptions): Promise<boolean> {
  const pm = findPlaybackManager();
  if (!pm) return false;
  const serverId = (window as unknown as { ApiClient?: { serverId?(): string } }).ApiClient?.serverId?.();
  const opts: Record<string, unknown> = { ...o };
  for (const k of Object.keys(opts)) if (opts[k] === undefined) delete opts[k];
  if (serverId) opts.serverId = serverId;
  await pm.play(opts);
  return true;
}

/** jellyfin-web's remote control page (#/queue): play/pause, seek, audio, subtitles, stop. */
export function showRemote(): void {
  const page = (window as unknown as { Emby?: { Page?: { showNowPlaying?(): unknown } } }).Emby?.Page;
  if (page?.showNowPlaying) void page.showNowPlaying();
  else location.hash = '#/queue';
}

export interface PlayingItem { Id?: string; SeriesId?: string; SeasonId?: string; ParentId?: string }

/**
 * The video starting or playing in this browser (not on a cast target): its item when the manager knows it, `{}` when
 * it doesn't yet, null when nothing plays. While a start is in flight the manager has no current player, but the stock
 * `<video>` already plays (an MSE blob, so its src names no item).
 */
export function currentLocalVideo(): PlayingItem | null {
  try {
    const pm = findPlaybackManager();
    if (pm?.isPlayingLocally(['Video'])) return (pm.currentItem?.(pm.getCurrentPlayer()) as PlayingItem | null | undefined) ?? {};
    const v = document.querySelector<HTMLVideoElement>('.videoPlayerContainer video');
    return v && !v.paused ? {} : null;
  } catch { return null; }
}

/**
 * Stop local video playback (used to cancel a start the user walked away from). Stops each local video player by
 * name: a start still in flight is not the current player yet, so a bare `stop()` would not reach it.
 */
export function stopStock(): void {
  try {
    const pm = findPlaybackManager();
    if (!pm?.stop) return;
    const local = (pm.getPlayers?.() ?? []).filter((p) => p.isLocalPlayer && (p.canPlayMediaType?.('Video') ?? true));
    if (!local.length) { void pm.stop(); return; }
    for (const p of local) { try { void pm.stop(p); } catch { /* next */ } }
  } catch { /* nothing to stop */ }
}
