# Tide 0.7.0: casting and a subtitle picker on detail pages

Date: 2026-12-04. Status: approved.

## Problem

1. **Casting gets stuck.** Casting from the Android app to a Chromecast leaves the phone on Tide's loading screen. The TV only sometimes plays. When it does play, the phone stays on the loading screen with no media controls and no subtitle options.
2. **No subtitle choice before playing.** On movie and episode pages you can't choose subtitles before you press Play.

## Root cause (1)

`api/actions.ts` `play()` does not start playback itself. It POSTs `PlayNow` to the browser's own session (`/Sessions/{own}/Playing`). The server forwards it over that session's websocket, and jellyfin-web plays it on the current player.

- The server sends the command only to the session's live websocket controllers. When the phone's websocket has dropped, the command is lost without any error. Through the Cloudflare tunnel the logs show frequent `WS closed`, and while casting the phone session reports `SupportsRemoteControl: false`.
- When the command does arrive and a cast target is selected, jellyfin-web plays on the Chromecast. That is why the TV "sometimes" plays.
- `initPlayLoading` shows the full-screen loading screen on `tide:play`. It hides only when a local `<video>` plays, when the route leaves `#/video`, or after 90 s. Casting never creates a local video or opens `#/video`, so the screen stays up and covers jellyfin-web's now-playing bar.

## Decisions

- **Play through jellyfin-web's own `playbackManager`.**
  - 12.4 exposes no global for it. Tide finds it through webpack: push a chunk with a runtime function onto `self.webpackChunk` to get `__webpack_require__`. The 12.4 runtime exposes the module factories (`require.m`) but not the module cache (`require.c`), so Tide picks the factory whose source defines both `getCurrentPlayer` and `isPlayingLocally`. It then `require`s that factory's id; the module is already loaded, so this returns the live instance. The match is the export that has `play`, `getCurrentPlayer` and `isPlayingLocally` methods.
  - If it is not found, Tide falls back to the current server `PlayNow` path, which already accepts `subtitleStreamIndex` and `audioStreamIndex`.
- **While casting, show jellyfin-web's stock remote page.**
  - Casting means `playbackManager.getCurrentPlayer().isLocalPlayer === false`.
  - Tide shows no loading screen. After `play()` resolves it calls `window.Emby.Page.showNowPlaying()`, which opens `#/queue` with play/pause, seek, audio, subtitles and stop.
- **Subtitle pill next to Play.**
  - Shows as `CC · English ▾`. It opens a popover with Off plus every subtitle track: language, plus Forced / SDH / External labels and the title.
  - Default selection is the media source's `DefaultSubtitleStreamIndex`, falling back to Off.
  - Hidden when the item has no subtitle streams.
  - The pick applies to Play, Resume and Play from start on that page.
  - On a series page it targets the episode that the Play button plays.

## Units

| Unit | Responsibility |
|---|---|
| `api/stockPlayback.ts` (new) | `findPlaybackManager()`: memoised webpack lookup, `null` when not found. `isCasting()`. `playStock(opts)`, which returns `false` when no manager was found. `showRemote()`. |
| `api/actions.ts` `play(id, startPositionTicks?, opts?)` | `opts` is `{ subtitleStreamIndex?, audioStreamIndex? }`. Resolves the resume point, then plays through the stock manager, falling back to a server `PlayNow` with the same indexes. Local: dispatches `tide:play`. When the player is remote after the start (asked again then): `showRemote()`. `playShuffle()` follows the same paths. |
| `player/player.ts` `initPlayLoading` | Ignores `tide:play` and stock play clicks while casting. Gives up after 20 s unless Tide's player is mounted on `#/video`. A route change before `#/video` (via `onLocationChange`: 12.4 navigates with pushState) cancels the start: the screen hides and that item's playback (or an episode of that series / season) is stopped if jellyfin-web opens it within 60 s. |
| `details/subtitles.ts` (new) | `defaultSubtitle(src)` (pure) and `subtitlePill()`, which exposes `set(src)` and `value()`; labels come from `trackLists()`, plus an External marker. |
| `details/header.ts` | Mounts the pill after Play and passes the pick to `play()`. New `setSource(src)` for the series target episode. |
| `details/details.ts` | Calls `header.setSource()` with the media source of the item or the target episode. |

## Error handling

- A failure in the stock play path (manager found, but `play` rejects) is logged. Tide then tries the server fallback once.
- The server fallback keeps today's behaviour: open the details page when the own session can't be found.

## Testing

- **vitest:**
  - Manager lookup with a fake `self.webpackChunk`: found, and not found.
  - `play()` routing: stock local, stock casting (no `tide:play`, `showRemote` called), server fallback carrying the indexes.
  - Subtitle labels and default choice.
  - The pill renders and is hidden without tracks.
  - `initPlayLoading` ignores plays while casting.
- **e2e (Playwright):**
  - The subtitled episode page shows the pill. Picking a track and pressing Play gives a session `PlayState.SubtitleStreamIndex` equal to the pick.
  - Remote target: a second browser context logs in as the same user. The first context selects it through jellyfin-web's playback manager (`trySetActivePlayer`, what the cast menu calls) as the test equivalent of "Play on"; jellyfin-web uses the same non-local player path as for a Chromecast. After Play, the first context ends up on `#/queue` and the Tide loading screen is not shown.
  - Back while a play is starting: no loading screen, and no pull into `#/video` during the 60 s cancel window.

## Out of scope

- A Tide-styled cast screen.
- Audio track selection on detail pages.
