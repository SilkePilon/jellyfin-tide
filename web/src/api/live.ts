import { invalidate } from './cache';
import { jfApiClient } from './client';
import { onLocationChange } from '../router/location';

/**
 * Drop cached Home / details data the moment the server reports a change: something watched or favourited on another
 * device or in jellyfin-web's own pages, or new media in a library. Without the live connection (blocked websocket, an
 * older ApiClient) the caches just run out by age.
 * The server reports metadata edits half a minute late, so opening jellyfin-web's metadata editor drops them as well.
 */
export function initLiveData(): () => void {
  const offRoute = onLocationChange(() => { if (location.hash.startsWith('#/metadata')) invalidate(); });
  let stop: unknown;
  try {
    const c = jfApiClient() as unknown as { subscribe?(types: string[], cb: () => void): unknown } | null;
    stop = c?.subscribe?.(['UserDataChanged', 'LibraryChanged'], () => invalidate());
  } catch { /* no live connection */ }
  return () => { offRoute(); if (typeof stop === 'function') stop(); };
}
