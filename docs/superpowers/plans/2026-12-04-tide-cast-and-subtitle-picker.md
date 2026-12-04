# Tide 0.7.0: casting fix and subtitle picker, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Casting from Tide starts playback on the selected cast target and shows jellyfin-web's remote page instead of a stuck loading screen. Detail pages get a subtitle picker whose choice is passed to playback.

**Architecture:** A new `api/stockPlayback.ts` finds jellyfin-web's `playbackManager` through the webpack runtime (`self.webpackChunk`, using the module factories `require.m`). `play()` uses it first and falls back to the old server `PlayNow` path. The pure subtitle helpers and the pill live in `details/subtitles.ts`, and the header wires the pill to `play()`.

**Tech Stack:** TypeScript, Vite (iife bundle), vitest + jsdom, Playwright e2e against `jellyfin/jellyfin:12.4.20261026-211555`.

Spec: `docs/superpowers/specs/2026-12-04-tide-cast-and-subtitle-picker-design.md`

## Global Constraints

- Target jellyfin-web 12.4 (Modern layout). No new runtime dependencies.
- Any failure in the stock lookup falls back to the server `PlayNow` path. It must never throw into the UI.
- UI copy is English, matching existing Tide strings ("Off", "Subtitles").
- Version bump 0.6.4 to 0.7.0 in `web/package.json` and the plugin csproj, then release via a `v0.7.0` tag.

---

### Task 1: `api/stockPlayback.ts`, the stock playbackManager bridge

**Files:**
- Create: `web/src/api/stockPlayback.ts`
- Test: `web/test/stockPlayback.test.ts`

**Interfaces:**
- Produces:
  - `findPlaybackManager(): StockPM | null` (memoised; `resetStockPlayback()` for tests)
  - `isCasting(): boolean`
  - `playStock(o: StockPlayOptions): Promise<boolean>`
  - `showRemote(): void`
  - `StockPlayOptions = { ids: string[]; startPositionTicks?: number; subtitleStreamIndex?: number; audioStreamIndex?: number; mediaSourceId?: string; shuffle?: boolean }` (`serverId` is added internally)

**Steps:**
- [ ] Write the tests. Each one installs a fake `self.webpackChunk` whose `push` calls the runtime callback with a fake `require` (with `m` factories), then checks:
  - the manager is found by factory source and is memoised;
  - it returns `null` without `webpackChunk`;
  - it returns `null` when no factory matches;
  - `isCasting` reads `getCurrentPlayer().isLocalPlayer === false`;
  - `playStock` returns `false` without a manager and calls `pm.play` with the options;
  - `showRemote` calls `Emby.Page.showNowPlaying`.
- [ ] Run `cd web && npx vitest run test/stockPlayback.test.ts` and confirm it fails (module missing).
- [ ] Implement the module.
- [ ] Run the tests again and confirm they pass.
- [ ] Commit `feat(play): find jellyfin-web's playbackManager through webpack`.

### Task 2: route `play()` through the stock manager

**Files:**
- Modify: `web/src/api/actions.ts`
- Test: `web/test/actions.test.ts` (extend)

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces: `play(id: string, startPositionTicks?: number, opts?: { subtitleStreamIndex?: number; audioStreamIndex?: number }): Promise<void>`. The second parameter stays positional for existing callers.

**Behaviour:**
- With a manager and a local player: dispatch `tide:play`, then call `playStock` with the resume ticks and the indexes.
- With a manager while casting: no `tide:play`. Call `playStock`, then `showRemote()`.
- When `playStock` returns `false` or rejects: use the server `PlayNow` path and add `subtitleStreamIndex` / `audioStreamIndex` query params when they are set.

**Steps:**
- [ ] Write the tests: the three branches above, plus that the old server tests still pass when there is no `webpackChunk`.
- [ ] Run them and confirm they fail.
- [ ] Implement.
- [ ] Run them and confirm they pass.
- [ ] Commit `fix(play): play through the stock player so casting works`.

### Task 3: loading screen guard

**Files:**
- Modify: `web/src/player/player.ts` (`initPlayLoading`)
- Test: `web/test/playerLoading.test.ts` (extend)

**Behaviour:**
- Ignore `tide:play` and stock-play clicks while `isCasting()`.
- The safety timeout is 20 s instead of 90 s. When it fires and the route is not `#/video`, hide the loading screen.

**Steps:**
- [ ] Write the tests: casting means no show; the 20 s safety timeout hides the screen.
- [ ] Run them, confirm they fail, implement, confirm they pass.
- [ ] Commit `fix(player): no loading screen while casting; 20 s safety`.

### Task 4: subtitle helpers and pill

**Files:**
- Create: `web/src/details/subtitles.ts`
- Modify: `web/src/api/item.ts` (add `DefaultSubtitleStreamIndex?: number` to `JfSource`), `web/src/details/details.css`
- Test: `web/test/detailsSubtitles.test.ts`

**Interfaces:**
- Produces:
  - `defaultSubtitle(src?: JfSource): number` (-1 means Off)
  - `subtitlePill(): { el: HTMLElement; set(src: JfSource | undefined): void; value(): number | undefined }`
  - `value()` returns `undefined` while no source is set, so the server default applies.
- Labels come from `trackLists()` in `player/tracks.ts`.

**Steps:**
- [ ] Write the tests:
  - default index: the default is used when present, otherwise -1;
  - the pill is hidden without subtitle tracks;
  - the pill shows `CC · English`;
  - picking from the popover updates the label and `value()`;
  - Off gives -1.
- [ ] Run them, confirm they fail, implement, confirm they pass.
- [ ] Commit `feat(details): subtitle picker pill`.

### Task 5: wire the pill into the header and details

**Files:**
- Modify: `web/src/details/header.ts`, `web/src/details/details.ts`
- Test: `web/test/detailsHeader.test.ts` (extend)

**Behaviour:**
- The header appends the pill after the primary button. For Movie and Episode it calls `pill.set(item.MediaSources?.[0])`.
- New `Header.setSource(src)`. For a series, `details.ts` calls it with the target episode's full item source (it already loads `full`).
- Primary, Resume and Play from start call `play(target, ticks, { subtitleStreamIndex: pill.value() })`.

**Steps:**
- [ ] Write the tests: a movie with subtitles shows the pill; primary click passes the picked index; a movie without subtitles has no pill.
- [ ] Run them, confirm they fail, implement, confirm they pass.
- [ ] Commit `feat(details): pass the picked subtitle to playback`.

### Task 6: e2e and release

**Files:**
- Modify: `e2e/tests/cast.spec.ts` (new), `e2e/tests/player.spec.ts`
- Bump versions in `web/package.json` and `server/Jellyfin.Plugin.Tide/*.csproj`

**e2e:**
- On the episode page for Blender Shorts S01E01 (it has `.en.srt`), the pill is visible. Pick English, press Play, and poll `/Sessions` until `PlayState.SubtitleStreamIndex` equals the srt stream index.
- Remote: context B logs in and stays on home. Context A picks B in the cast menu (`.headerCastButton`, then the device). A presses Play on a movie. A ends on `#/queue`, `.tide-ld.show` is absent, and B's session has a `NowPlayingItem`.

**Steps:**
- [ ] Run `cd web && npm test && npm run typecheck`.
- [ ] Build the web bundle, publish the plugin, restart e2e, run `npx playwright test`.
- [ ] Commit, push the branch, open a PR, merge, tag `v0.7.0`.
- [ ] Update the plugin on the NAS and verify the version in `/Plugins`.
