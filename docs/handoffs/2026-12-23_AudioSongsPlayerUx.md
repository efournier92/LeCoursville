# Handoff: Audio Songs Player UX

## Follow-Up (2026-12-23): Unified Album-Based Player

- Consolidated `AudioSongsPlayerComponent` into `AudioPlayerComponent` (`app-audio-player`). One queue-driven player now serves both Albums and Songs playback: `album` builds the queue from the album listing, `queue` is the frozen Songs playlist snapshot, and `startTrackId` selects the initial track. `AudioTrackChange.reason` adds `'select'` for in-player queue row clicks.
- Layout follows the album view: large hero cover (or album name/artist fallback), now-playing title/meta, transport with Previous/Play-Pause/Next + seek/volume, error, per-track Download/Share, then a queue tracklist. Albums list album tracks, Songs list the frozen filtered/sorted playlist. The right-rail songs table stays as the library browser.
- Removed `src/app/components/audio-songs-player/` and its `MediaFeatureModule` declaration. Media Explorer renders `app-audio-player` in both the Songs surface and the album branch.
- Verification: unit suite 134 files / 1213 tests passed. `node scripts/check-theme-standardization.mjs` PASS. `node scripts/check-pii-canary.mjs` clean. Focused chromium e2e: `media-audio.spec.ts` 18 passed, `media.spec.ts -g "audio|music|detail: audio"` 10 passed, `dark-mode.spec.ts -g "audio play control"` 1 passed. `angular.json` restored and `git diff -- angular.json` empty. Pre-existing initial bundle budget overage still blocks `npm run check`/`e2e:gate` until the baseline allows.
- Spec revision appended to `docs/specs/2026-12-23_AudioSongsPlayerUx.md`, discovery entry D-20261223-11 supersedes D-20261223-10. The older planning snapshot below is historical.

## Implementation Result (2026-12-23)

- Implemented `docs/specs/2026-12-23_AudioSongsPlayerUx.md` on `2026-12-13_ProdPolishes`. Changes are uncommitted for review. Only the feature files and discovery entries were touched. Unrelated dirty files remain untouched.
- Added the shared row helpers, `AudioSongsPlayerComponent` and its 17-case unit spec, the Media Explorer Songs playback integration, per-track actions and analytics, deep-link landing with unavailable handling, and the rewritten `e2e/specs/media-audio.spec.ts` with all 10 new tests. `AudioPlayerComponent`, `audio-player.component.spec.ts`, `media.spec.ts`, and `angular.json` are unchanged.
- Indexed load-bearing decisions D-20261223-07 through D-20261223-10 in `docs/discovery/DISCOVERY.md`, pointing at the spec.
- Verification: unit suite 134 files and 1217 tests passed. Theme check passed. PII canary clean. Focused `e2e/specs/media-audio.spec.ts` 17 passed with a temporary `angular.json` 2.8 MB budget that was restored exactly. Album regression subset 10 passed.
- `npm run check` and `npm run e2e:gate` stop at the pre-existing initial bundle budget overage: 2.71 MB against the 2.70 MB error by 9.24 kB.
- Next: review per-file diffs before staging, commit the feature with the spec, and run the full `npm run e2e:gate` when the bundle baseline allows. The planning notes below are superseded.

## Current State (Planning Snapshot)

- Branch `2026-12-13_ProdPolishes`. The working tree already has many unrelated dirty files from prior and concurrent work (including admin/UI click-to-open dialogs). Do not revert or stage unrelated changes. This session's work is uncommitted:
  - Modified: `src/app/components/media-audio/media-audio.component.html|ts|scss`, `src/app/components/media-explorer/media-explorer.component.html|ts`, `src/app/components/audio-player/audio-player.component.ts`, `src/app/components/media/media.module.ts`.
  - Untracked: `src/app/components/audio-songs/`, `e2e/specs/media-audio.spec.ts`.
  - Discovery entry: D-20261223-06.
- Implemented and verified for `/media/audio`:
  - Albums remains the default view. Albums/Songs `mat-button-toggle-group` sits in `.audio-nav-row` below `app-page-toolbar` with calendar margin parity (`src/app/components/media-audio/media-audio.component.html:7-21`, `.scss:2-8`). Hidden while a detail item is selected (`src/app/components/media-explorer/media-explorer.component.html:2-15`).
  - Songs table is `AudioSongsComponent` (`src/app/components/audio-songs/audio-songs.component.ts/.html/.scss`): Angular Material table + sort, Title/Year/Album columns, search by title/year/album, title ascending default, clickable sort headers, loading/error/empty states, leading `N - ` prefix stripped for Songs presentation only (`audio-songs.component.ts:35-39`).
  - Clicking a song row currently calls `MediaExplorerComponent.onAudioSongSelect` (`media-explorer.component.ts:102`), selects the parent album as `selectedMedia`, preselects the clicked track via `AudioPlayerComponent.startTrackId` (`audio-player.component.ts:26,197`), and reuses the existing album player at `media-explorer.component.html:121-126` with the full album tracklist and album Download/Share actions. The right column keeps the Songs table (`media-explorer.component.html:151-155`). Back label is `All Songs` (`media-explorer.component.ts:133-139`).
  - E2E `e2e/specs/media-audio.spec.ts` has 7 passing tests. They currently assert the shared album player when a song row is clicked (`.audio-player-container`, `.audio-player-track-title`, `.audio-player-element`, selected-row class, `All Songs` back).
- Verification run this session: focused chromium e2e 7 passed, full unit suite passed, `theme:check PASS`, `PII canary: clean`. `npm run check` stops on the pre-existing dirty-tree initial bundle budget (2.71 MB vs 2.70 MB error budget. Baseline before audio work was already 9.84 kB over per D-20261223-05). `angular.json` is unchanged from HEAD.
- **The distinct player UX is not designed or implemented.** The user's request for this handoff is: "we need a distinct player interface when playing from the all-songs menu. handoff to help me spec out the UX."

## Key Decisions (Current Implementation, Not Future UX)

- Albums is the default view. The toggle lives in a subnav row directly below the top toolbar, right-aligned, with `margin: var(--page-gap) 0` parity to `.calendar-nav-row`. It stays visible on mobile.
- Songs derive from non-hidden `audio-album` records and their non-hidden `audio-track` listing entries. Leading `\d+\s*-\s*` track-number prefixes are stripped for table display, search, and title sorting, but not in stored data or the existing audio player.
- Table/sort Material modules are imported only in the lazy `MediaFeatureModule`. No new dependencies and no budget bumps.
- Current behavior intentionally reuses the album player for now. A distinct Songs player is the next design decision, not an established contract.

## Next Actions (Ordered)

1. Verify the workspace state first with the commands below. Read `src/app/components/audio-songs/audio-songs.component.ts/.html`, `src/app/components/media-explorer/media-explorer.component.ts/.html`, `src/app/components/audio-player/audio-player.component.ts/.html`, and `e2e/specs/media-audio.spec.ts`.
2. Load the `create-spec` skill and resolve the product decisions with the user before writing code. Suggested questions/options to put in the spec:
   - **Queue scope**: when playing from All Songs, is the queue the currently filtered and sorted `visibleSongs` table, or the clicked song's album listing? Decide next/previous, auto-advance, repeat/shuffle if any, and what happens when search or sort changes during playback or a row is clicked mid-queue.
   - **Presentation surface**: compare replacing the shared album player in the left region, adding a persistent mini-player bar, an inline expanding row, a separate route, or a mobile bottom sheet. Account for the existing two-column layout (`media-explorer.component.html:17-160`: player `col-lg-7`, right rail `col-lg-5`) and 390px mobile behavior. Decide whether the Songs table stays visible while playing and whether selected-row state remains.
   - **Metadata and actions**: decide whether the player shows stripped or raw title, album title/year/artist/cover, and whether album-level Download/Share stays, moves, or becomes per-song. Existing share link uses `selectedMedia` (the album) at `media-explorer.component.ts:145-160`.
   - **Continuity and states**: navigating away/back, switching Albums/Songs, browser autoplay rejection, missing audio URL, load error, zero-duration/live/unknown duration, end of queue, missing artist/title, hidden album/track, and keyboard/focus behavior. Existing player notes: forced `audio.src` assignment instead of template `[src]` (D-20261117-12) and autoplay rejection is expected.
   - **Component/data boundary**: decide whether to generalize `AudioPlayerComponent` (currently album-oriented `@Input() album`, builds `tracks` from `album.listing`) or add a dedicated Songs queue/player component. `AudioSongsComponent` already emits `{ album, track }` on `songSelect`. `MediaExplorerComponent` owns selection and the `All Songs` back affordance. Keep the Albums-view player unchanged unless the spec explicitly changes it.
   - **Tests and analytics**: specify which existing media-audio assertions change, add deterministic Playwright coverage for the chosen UX (including mobile 390px and keyboard/a11y), and name any analytics events. Follow `docs/testing/TEST_POLICY.md` and `AGENTS.md` (e2e mandatory in the same change).
3. Write an implementation-ready spec, suggested path `docs/specs/2026-12-23_AudioSongsPlayerUx.md`, with: chosen UX and rejected alternatives, layout/responsive rules, all states, component/data contracts, accessibility, analytics, and an exact e2e test matrix. Stop for user review before implementing.
4. After approval, implement the minimal diff, update `e2e/specs/media-audio.spec.ts` and any affected album-player tests intentionally, then run the verification commands. Do not weaken existing album-view assertions without an equivalent replacement.

## Verify Commands

```bash
cd /private/mnt/bnk/cs/lecoursville
git branch --show-current
git status --short
CI=true npm test -- --watch=false
node scripts/check-theme-standardization.mjs
node scripts/check-pii-canary.mjs
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
npm run e2e:fast -- e2e/specs/media-audio.spec.ts
```

- `npm run check` currently stops at the pre-existing initial bundle budget overage in the dirty tree (2.71 MB vs 2.70 MB). If still present when running e2e, temporarily raise budgets only for the build, then restore `angular.json` exactly and confirm `git diff -- angular.json` is empty.
- Existing album-view regression subset: `npm run e2e:fast -- e2e/specs/media.spec.ts -g "audio|music|detail: audio"`.

## Open Risks / Blockers

- Concurrent dirty work exists across ~70 files. Keep edits scoped to audio/media files and inspect `git diff` per file before staging.
- Existing `e2e/specs/media-audio.spec.ts` rows test the shared album player. Changing to a distinct player requires updating those assertions deliberately (do not delete coverage).
- Current player is album-oriented with no queue/context model. The product decisions above are user-facing and should not be guessed in code.
- The pre-existing bundle-budget overage blocks a clean `npm run check` build in the dirty tree. It is unrelated to this feature but must be reported when verifying.
