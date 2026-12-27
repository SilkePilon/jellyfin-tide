import { api, getSession, jfApiClient } from './client';
import { ROUTES } from '../router/selectors';
import { invalidate } from './cache';
import { isCasting, isNativeVideoPlayer, playStock, showRemote } from './stockPlayback';

export function openDetails(id: string): void {
  location.hash = ROUTES.details(id).replace(/^#/, '');
}

/** This browser's own Jellyfin session id (the session registered for ApiClient.deviceId()). */
async function ownSessionId(): Promise<string | null> {
  const deviceId = jfApiClient()?.deviceId?.();
  if (!deviceId) return null;
  const sessions = await api<{ Id: string; DeviceId?: string }[]>('/Sessions', { query: { deviceId } });
  return sessions.find((x) => x.DeviceId === deviceId)?.Id ?? sessions[0]?.Id ?? null;
}

async function resumeTicks(id: string): Promise<number> {
  try {
    const ud = await api<{ PlaybackPositionTicks?: number; Played?: boolean }>(`/UserItems/${id}/UserData`, { query: { userId: getSession()?.userId } });
    return !ud?.Played && ud?.PlaybackPositionTicks ? ud.PlaybackPositionTicks : 0;
  } catch {
    return 0;
  }
}

export interface PlayOptions { subtitleStreamIndex?: number; audioStreamIndex?: number }

/** The old path: a PlayNow command to this browser's own session, delivered back over its websocket. */
async function playViaServer(id: string, ticks: number, opts: PlayOptions): Promise<void> {
  const sessionId = await ownSessionId();
  if (!sessionId) throw new Error('own session not found');
  await api(`/Sessions/${sessionId}/Playing`, {
    method: 'POST',
    query: {
      playCommand: 'PlayNow', itemIds: id, startPositionTicks: ticks > 0 ? ticks : undefined,
      subtitleStreamIndex: opts.subtitleStreamIndex, audioStreamIndex: opts.audioStreamIndex,
    },
  });
}

/**
 * Start playback on the current player: this browser, or the cast target the user picked. Resumable items start at
 * their saved position. Plays through jellyfin-web's own playbackManager (api/stockPlayback.ts); when it can't be
 * found, falls back to a server PlayNow to this browser's own session. While casting there is no Tide loading
 * screen: the stock remote page opens instead. Falls back to the details page when nothing works.
 */
export async function play(id: string, startPositionTicks?: number, opts: PlayOptions = {}): Promise<void> {
  invalidate();
  if (!isCasting() && !isNativeVideoPlayer()) window.dispatchEvent(new CustomEvent('tide:play', { detail: { id } }));
  try {
    const ticks = startPositionTicks ?? (await resumeTicks(id));
    let started = false;
    try {
      started = await playStock({
        ids: [id], startPositionTicks: ticks > 0 ? ticks : undefined,
        subtitleStreamIndex: opts.subtitleStreamIndex, audioStreamIndex: opts.audioStreamIndex,
      });
    } catch (e) {
      console.warn('[Tide] stock play failed, asking the server instead', e);
    }
    if (!started) await playViaServer(id, ticks, opts);
    if (isNativeVideoPlayer()) window.dispatchEvent(new Event('tide:playend'));
    showRemoteIfCasting();
  } catch (e) {
    console.warn('[Tide] play failed, opening details', e);
    window.dispatchEvent(new Event('tide:playend'));
    openDetails(id);
  }
}

/**
 * Asked again after the play started: the player can have turned remote in the meantime. The remote page's route
 * change also takes down a loading screen that went up while the player was still local.
 */
function showRemoteIfCasting(): void {
  if (isCasting()) showRemote();
}

/** Cached data is dropped before and after: anything fetched while the change is on its way may still hold the old state. */
async function change(path: string, on: boolean): Promise<void> {
  invalidate();
  try { await api(path, { method: on ? 'POST' : 'DELETE', query: { userId: getSession()?.userId } }); } finally { invalidate(); }
}

export async function setWatched(id: string, on: boolean): Promise<void> {
  await change(`/UserPlayedItems/${id}`, on);
}

export async function setFavourite(id: string, on: boolean): Promise<void> {
  await change(`/UserFavoriteItems/${id}`, on);
}
/** Shuffle-play a series / collection on the current player (same paths as play()). */
export async function playShuffle(id: string): Promise<void> {
  invalidate();
  try {
    if (await playStock({ ids: [id], shuffle: true })) { showRemoteIfCasting(); return; }
  } catch (e) {
    console.warn('[Tide] stock shuffle failed, asking the server instead', e);
  }
  try {
    const sessionId = await ownSessionId();
    if (!sessionId) throw new Error('own session not found');
    await api(`/Sessions/${sessionId}/Playing`, { method: 'POST', query: { playCommand: 'PlayShuffle', itemIds: id } });
    showRemoteIfCasting();
  } catch (e) {
    console.warn('[Tide] shuffle failed', e);
  }
}

export async function refreshItem(id: string): Promise<void> {
  await api(`/Items/${id}/Refresh`, { method: 'POST', query: { Recursive: true, MetadataRefreshMode: 'Default', ImageRefreshMode: 'Default' } });
  invalidate();
}
