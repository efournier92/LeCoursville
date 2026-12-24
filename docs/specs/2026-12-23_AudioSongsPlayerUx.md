# Audio Songs Player UX Spec

Branch context: `2026-12-13_ProdPolishes`. Handoff: `docs/handoffs/2026-12-23_AudioSongsPlayerUx.md`. Discovery entry: D-20261223-06. This spec covers only the distinct All-Songs player for `/media/audio` Songs view. The working tree contains unrelated dirty files from concurrent work. Keep edits scoped to the audio and media explorer files named here.

## Context And Motivation

The Audio page (`/media/audio`) now has an Albums view and a Songs table view. Albums is the default. Clicking a song row in Songs currently selects the parent album and reuses the existing album player. That makes the Songs table a launcher into album playback instead of a distinct listening surface.

The album player is album-oriented. It renders a large album cover, an album track list, and album-level Download and Share actions (`src/app/components/audio-player/audio-player.component.ts:181-199`, `media-explorer.component.html:117-128`). It does not model a cross-album queue, previous/next track controls, a stripped now-playing title, or per-track actions.

This spec defines a distinct All-Songs player that plays a snapshot of the current Songs table, moves across album boundaries, keeps the table as the visible queue, targets per-track Download and Share, and leaves Albums playback unchanged.

## Glossary

Link to `docs/GLOSSARY.md` for shared domain terms. The term `Song` in that glossary is the songbook entry at `/songs` and is unrelated to this feature.

**Audio Song**

One playable `audio-track` row in the Audio Songs view, derived from a non-hidden `audio-album` record and a non-hidden `audio-track` entry in its `listing`. Display fields are the stripped title, year, and parent album title. It is not the songbook `Song`.

**All Songs View**

The `/media/audio` Songs toggle state defined in D-20261223-06. It shows the Audio Songs table with search and sort, and its toggle is in `.audio-nav-row` below the page toolbar (`src/app/components/media-audio/media-audio.component.html:7-21`).

**Songs Player**

The new `AudioSongsPlayerComponent` rendered in the left column of the media explorer while playback is active from the All Songs View. It owns the snapshot queue cursor, transport, now-playing metadata, error state, and per-track actions.

**Snapshot Queue**

The ordered list of `AudioQueueItem` values copied from `AudioSongsComponent.visibleSongs` when an Audio Song is selected. Search, sort, and library changes after selection do not modify the snapshot. Clicking any Audio Song replaces the snapshot with a fresh one.

**Track Change**

A move of the Songs Player current track to another queue index through Previous, Next, auto-advance, or a failed selection. Initial playback from `startTrackId` is not a Track Change.

**Track Share Link**

The URL `${location.origin}${location.pathname}?id=<trackId>` copied by the Songs Player Share action. On `/media/audio` it opens Songs playback on that track.

## Current State

- `/media/audio` is lazy-loaded through `MediaFeatureModule` (`src/app/components/media/media.module.ts:26-43`). `MediaAudioComponent.viewMode` defaults to `'albums'` (`src/app/components/media-audio/media-audio.component.ts:18`). The Albums/Songs toggle renders as projected subnav inside `MediaExplorerComponent` (`src/app/components/media-audio/media-audio.component.html:1-22`) and is hidden while a detail item is selected (`src/app/components/media-explorer/media-explorer.component.html:2-15`).
- `AudioSongsComponent` derives `allSongs` from non-hidden `audio-album` records and their non-hidden `audio-track` listing entries (`src/app/components/audio-songs/audio-songs.component.ts:120-156`). Display, search, and sorting strip leading track-number prefixes through `displayTitle` (`audio-songs.component.ts:35-39`). Default sort is title ascending with title and track id tie-breakers (`audio-songs.component.ts:158-191`).
- The Songs table emits `songSelect` with only `{ album, track }` (`audio-songs.component.ts:58-61`, `:104-107`). The selected row is highlighted from the `selectedTrackId` input (`audio-songs.component.html:73-75`).
- `MediaExplorerComponent.onAudioSongSelect` sets `audioStartTrackId` and calls `selectMedia(selection.album)` (`src/app/components/media-explorer/media-explorer.component.ts:102-105`). `selectMedia` requires `selectedMedia.urls.download` and `selectedMedia.type` (`:284-301`), logs `media_select` with the album (`:123-128`), and clears query params when signed in (`:292-294`).
- The media explorer renders a `col-lg-7` player column only when `selectedMedia?.id` is set (`media-explorer.component.html:17-130`). The left column owns the back button, heading, meta, and Download/Share actions (`:23-66`). Audio albums render `app-audio-player` with `[album]="selectedMedia"` and `[startTrackId]="audioStartTrackId"` (`:117-128`). The right rail is `col-lg-5` with a sticky scroll on desktop and renders `app-audio-songs` when `audioViewMode === 'songs'` (`:132-166`, `media-explorer.component.scss:174-195`).
- `AudioPlayerComponent` is album-oriented: its inputs are `album` and `startTrackId` (`src/app/components/audio-player/audio-player.component.ts:25-26`). It builds tracks from `album.listing` and skips entries without an id or download URL (`:181-199`). On ended it advances within the album track list or stops paused at elapsed 0 (`:103-117`). It assigns `audio.src` imperatively instead of a template `[src]` per D-20261117-12 (`:201-209`) and treats a rejected `play()` promise as expected autoplay rejection (`:211-221`). Its markup includes the album heading, album cover hero, transport, volume controls, and album track list (`src/app/components/audio-player/audio-player.component.html:1-107`).
- `MediaExplorerComponent` currently owns album Download and Share: `getShareableLink` appends `?id=` to `location.href` (`media-explorer.component.ts:150-163`), `downloadSelectedMedia` navigates to `selectedMedia.urls.download` (`:192-201`), and `shouldShowDownloadButton` requires a `.zip` URL for audio albums (`:223-229`, `:265-267`).
- Query-param deep links resolve through `loadMediaByQueryId` and `mediaService.getMediaById` (`media-explorer.component.ts:370-390`). There is no track-specific landing and no hidden-record check in that method. `MediaService` reads private `media` for approved users and `publicMedia` otherwise (`src/app/services/media.service.ts:42-57`). `getMediaById` returns undefined when no list is loaded (`:79-85`).
- `backLabel` returns `All Songs` when `audioViewMode === 'songs'` (`media-explorer.component.ts:133-141`). `resetSelection` clears `audioStartTrackId`, selection, query params, and scrolls to top (`:143-148`).
- Existing album e2e contracts live in `e2e/specs/media.spec.ts:1005-1019`, `:1095-1118`, `:1120-1162`, `:1164-1189`, `:1191-1237`, and `:1239-1259`. The existing music action-position test `media.spec.ts:981-1003` asserts actions above the track list, which conflicts with `docs/specs/2026-11-08_MediaPlaybackAndActions.md:37` and `:74`. That contradiction predates this work and is out of scope.
- `e2e/specs/media-audio.spec.ts:234-265` asserts the current interim behavior: clicking `E2E Track Two` shows `.audio-player-container`, the album player title, `fixture-2.wav`, and an `All Songs` back that removes `.audio-player-container`. The same file covers default view, search, sort, 390px toggle, prefix stripping, and nav-row parity.
- Seed audio data is `scripts/e2e/seed.mjs:454-475`: album `media-audio` lists `media-track-1` (`fixture.wav`, title `E2E Track`) then `media-track-2` (`fixture-2.wav`, title `E2E Track Two`). Distinct WAV files allow source assertions. Seed fixtures are written at `scripts/e2e/seed.mjs:684-690`.
- `AudioPlayerComponent` unit coverage is `src/app/components/audio-player/audio-player.component.spec.ts`. There is no `AudioSongsComponent` unit or e2e coverage beyond `media-audio.spec.ts`.
- The current in-tree check failure is the pre-existing initial bundle budget overage of 2.71 MB against the 2.70 MB error budget in `angular.json:98-109` and `:134-145`. Verification of this spec required temporarily raising both error budgets to 2.8 MB, running the focused e2e, restoring `angular.json` exactly, and confirming `git diff -- angular.json` was empty. The focused media audio e2e passed 7 of 7 tests. Unit suite passed 133 files and 1200 tests. Theme check and PII canary were clean.

## Goals

- Play an Audio Song from the All Songs table in a distinct Songs Player that owns now-playing metadata, transport, error state, and per-track actions.
- Use the filtered and sorted table rows visible at click time as a frozen Snapshot Queue, including songs across multiple albums.
- Support Previous, Next, automatic advance on track end, and stop-at-end behavior without shuffle or repeat.
- Keep the Songs table visible and searchable during playback while table changes never alter the active queue.
- Make track share links land in Songs playback on the shared track with a deterministic all-songs title-ascending queue.
- Leave Albums playback and `AudioPlayerComponent` untouched so existing album contracts do not regress.
- Ship deterministic unit and Playwright coverage in the same change per `AGENTS.md` and `docs/testing/TEST_POLICY.md`.

## User Stories

1. As a signed-in listener, I want clicking a song row in All Songs to open a Songs Player on that track, so that I do not get dropped into album playback.
2. As a listener, I want the player to show the stripped track title without a leading track number, so that the now-playing heading matches the table title.
3. As a listener, I want the player to show artist, album title, year, and album cover when available, so that I know the track context across albums.
4. As a listener, I want Previous and Next controls inside my queue, so that I can move across adjacent table rows including rows from different albums.
5. As a listener, I want the next track to play automatically when the current track ends, so that listening continues through my filtered table.
6. As a listener, I want playback to stop paused at 0:00 at the end of the last track, so that the queue does not loop unexpectedly.
7. As a listener, I want Previous disabled on the first queue track and Next disabled on the last queue track, so that boundary behavior is visible and predictable.
8. As a listener, I want no shuffle or repeat controls, so that playback follows the table order I chose.
9. As a listener, I want search and sort to stay usable while a song is playing, so that I can explore the library without interrupting the song.
10. As a listener, I want changing search or sort during playback to leave the active queue untouched, so that playback does not jump or stop unexpectedly.
11. As a listener, I want the selected row highlight to follow the currently playing track only while that row is visible, so that the table reflects playback accurately.
12. As a listener, I want clicking any row while playing to start a new snapshot queue from the current filtered and sorted table, so that I can redirect playback immediately.
13. As a listener, I want clicking the currently playing row to restart that track from the beginning, so that the row click has a predictable restart action.
14. As a listener, I want the `All Songs` back button and route navigation to stop playback and return me to the songs table, so that audio never continues in the background.
15. As a listener, I want the player to show a short in-player error when the current track has no download URL or fails to load, so that I understand why sound is missing.
16. As a listener, I want Next and other rows to remain usable after a track error, so that one bad track does not strand me.
17. As a listener, I want a blocked autoplay to leave the player paused without an error, so that I can press Play when I choose.
18. As a listener, I want a track with unknown or zero duration to show 0:00 without breaking the seek control, so that live or malformed metadata does not break the player.
19. As a listener, I want Download and Share actions to target the currently playing track, so that I can save or share the song I am hearing.
20. As a listener, I want Share to copy a link containing the current track id and Show the existing Thanks for Sharing dialog, so that sharing matches the rest of the app.
21. As a recipient, I want a track Share Link to open `/media/audio` in Songs playback on that track with the all-songs queue in title ascending order, so that the shared song plays immediately.
22. As a recipient, I want an unavailable, hidden, or missing shared track to show `This song isn't available.` without revealing hidden titles, so that stale or restricted links do not leak content.
23. As a mobile listener at 390px, I want a compact Songs Player above the table with no horizontal overflow, so that the player is usable even though it was opened from a row lower in the table.
24. As a mobile listener, I want tapping a song row to scroll the player into view, so that I immediately see what started playing.
25. As a keyboard user, I want Previous, Play/Pause, Next, Seek, Mute, and Volume reachable in a predictable order with announced state, so that I can control playback without a pointer.
26. As a screen reader user, I want the player region, now-playing heading, action labels, current row state, and error alerts announced, so that playback state is perceivable.
27. As an admin or frequent listener, I want Albums view and the album player to behave exactly as before, so that existing album playback and actions are not disturbed.
28. As an analyst, I want distinct track-level select, advance, download, and share events, so that Songs Player usage can be separated from album usage.

## Non-Goals

- No change to Albums view, `AudioPlayerComponent`, its markup, styles, classes, or tracklist behavior.
- No change to album Download or Share behavior, including the existing `.zip` rule for audio albums.
- No backend, Cloud Function, RTDB rules, schema, or migration changes.
- No new npm dependencies and no bundle budget increases.
- No shuffle, repeat, queue reordering, drag and drop, or user-editable queues.
- No persistent mini-player, bottom dock, route-level player, or background playback across navigation or reload.
- No persistence of `viewMode`, search, or sort across reloads.
- No redesign of the media explorer for video, documents, photo albums, or the general media list.
- No link between songbook `Song` entries at `/songs` and audio tracks.
- No change to hidden-content data visibility. Hidden records remain governed by the existing `media` versus `publicMedia` subscription.
- No resolution of the pre-existing action-position contradiction in `e2e/specs/media.spec.ts:981-1003`.

## Prerequisites

- D-20261223-06 is implemented in the dirty working tree: Songs table, toggle, search, sort, prefix stripping, and interim album-player reuse.
- `AudioPlayerComponent` and `AudioSongsComponent` are declared in `MediaFeatureModule` (`src/app/components/media/media.module.ts:45-71`).
- Material modules needed by the explorer are already imported through `MaterialModule`, `MatTableModule`, `MatSortModule`, `FormsModule`, and `SharedModule` (`media.module.ts:59-71`).
- Verification requires `JAVA_HOME` set to the OpenJDK 21 path in `AGENTS.md` for the emulator e2e run.
- The existing initial bundle budget overage in the dirty tree must be handled temporarily for the e2e build as described in the handoff. Restore `angular.json` exactly afterward and never commit a budget change.

## Design Principles

- Distinct does not mean separate route. The Songs Player replaces the album player in the existing left column while Songs playback is active, and the table remains the queue in the right rail.
- The table is the queue view. Do not build a second track list inside the Songs Player.
- Freeze what the user chose to play. Queue membership and order come from the table at selection time. Search and sort after that only change the table view.
- Keep the album player isolated. Build a new component rather than adding modes to `AudioPlayerComponent`.
- Reuse derived row rules. Extract the Audio Songs derivation, stripping, filtering, and sorting helpers so deep-link resolution and the table cannot drift.
- Use existing theme tokens only. No literal colors, no dark-mode overrides, no new visual system.
- Preserve existing accessibility patterns: native controls, dynamic `aria-label`, `aria-pressed`, `aria-current`, `role="alert"`, and `aria-valuetext`.
- Keep the diff minimal. Do not refactor album player internals or unrelated media explorer branches.

## Backend Requirements

- No schema, API, RTDB rule, callable, or index changes.
- No backfill or migration.
- No server-side queue state or playback session.
- No analytics backend changes. Client `AnalyticsService.logEvent` calls only.
- Share links are plain URLs handled client-side on `/media/audio` by `MediaExplorerComponent`. Visibility remains enforced by `MediaService` reading `media` for approved users and `publicMedia` for everyone else (`src/app/services/media.service.ts:42-57`). The UI must not bypass that and must not duplicate hidden records into the queue.

## Frontend And UI Requirements

### Data Model And Shared Derivation

Create `src/app/models/media/audio-queue-item.ts` with these exported interfaces.

```ts
import { UploadableMedia } from './media';

export interface AudioQueueItem {
  album: UploadableMedia;
  track: UploadableMedia;
  title: string;
  year: string;
  albumTitle: string;
}

export interface AudioTrackChange {
  item: AudioQueueItem;
  index: number;
  reason: 'previous' | 'next' | 'ended' | 'error';
}
```

Create `src/app/components/audio-songs/audio-song-rows.ts` as the single derivation source. Move these existing behaviors out of `audio-songs.component.ts` unchanged: `fold`, `displayTitle`, `formatYear`, `buildSongRows`, filtering by `searchQuery` across stripped title, year, and album title, and sorting with title ascending as default plus title and track id tie-breakers (`audio-songs.component.ts:29-46`, `:120-191`). Export:

- `AudioSongRow`, extending `AudioQueueItem` with `titleFold`, `albumFold`, and `yearValue`.
- `buildSongRows(mediaList: UploadableMedia[]): AudioSongRow[]`, preserving the non-hidden album and non-hidden track rules at `audio-songs.component.ts:120-156`.
- `filterSongRows(rows: AudioSongRow[], searchQuery: string): AudioSongRow[]`.
- `sortSongRows(rows: AudioSongRow[], active: string, direction: 'asc' | 'desc'): AudioSongRow[]`.
- `applySongView(rows: AudioSongRow[], searchQuery: string, active: string, direction: 'asc' | 'desc'): AudioSongRow[]`.
- `toQueueItems(rows: AudioQueueItem[]): AudioQueueItem[]` returning shallow copies of `{ album, track, title, year, albumTitle }` only.

`AudioSongsComponent` must use these helpers and keep its rendered behavior, default sort, search fields, prefix stripping, loading skeleton, error, and empty states unchanged.

Change `AudioSongsComponent.songSelect` to emit `{ album, track, queue }` where `queue` is `toQueueItems(this.visibleSongs)` captured at click time in the current filter and sort order. Keep the existing `selectedTrackId` input. Keep the title button click, row click, `aria-current`, and selected-row class behavior in `audio-songs.component.html:35-76`.

### New Songs Player Component

Create `src/app/components/audio-songs-player/audio-songs-player.component.ts`, `.html`, and `.scss`, selector `app-audio-songs-player`, standalone false, declared in `MediaFeatureModule` next to `AudioPlayerComponent` and `AudioSongsComponent` (`src/app/components/media/media.module.ts:45-58`). Do not modify `AudioPlayerComponent` source or styles.

Inputs and outputs:

- `@Input() queue: AudioQueueItem[] = []`.
- `@Input() startTrackId: string | null = null`.
- `@Output() trackChange = new EventEmitter<AudioTrackChange>()` emitting only after initialization for Track Changes caused by Previous, Next, auto-advance, or a selection change after init.
- `@Output() downloadTrack = new EventEmitter<AudioQueueItem>()` emitted by the Download button.
- `@Output() shareTrack = new EventEmitter<AudioQueueItem>()` emitted by the Share button.

Behavior:

- Derive `currentIndex` from `startTrackId` in `queue`. If no item matches, use index `0` when the queue is non-empty. Keep `currentItem` and `currentTrack` derived from that index.
- On initialization or input change, assign the audio source imperatively with `audio.src = currentTrack.url`, then `audio.load()`, then `play()` per D-20261117-12. Never bind a template `[src]`.
- `play()` rejection is an expected autoplay block: set `isPlaying = false`, show no error, and leave the Play control available. Use a monotonic play token so a stale rejected promise cannot clear a newer playing state.
- `togglePlay()` pauses when playing. When paused with a usable URL, set the source if needed, load, and play, clearing any prior playback error. When the current track has no download URL, do nothing and keep the missing-URL error state.
- Previous selects `currentIndex - 1` when greater than 0, resets transport, loads, and plays. Next selects `currentIndex + 1` when less than `queue.length - 1`, resets transport, loads, and plays. Both are disabled when at their boundary.
- On audio `ended`, advance to the next queue item with reason `'ended'`. At the last item, pause, set `currentTime = 0`, set `isPlaying = false`, and set `elapsed = 0`. Do not wrap. A queue with one item has both Previous and Next disabled and stops paused at the end.
- Resetting transport clears `elapsed`, `duration`, and playback error before selecting a track. Selection from a row click is performed by the parent recreating or resetting the player input with the clicked id, which restarts that track from 0 even if it was already current.
- Time updates copy `audio.currentTime` to `elapsed` and sync finite `audio.duration` only. Non-finite or zero duration leaves duration at 0. `formatTime` returns `0:00` for non-finite or negative values and formats `m:ss`.
- Seek input sets `audio.currentTime`. Volume input sets `audio.volume` and sets `audio.muted = value === 0`. Mute toggles `audio.muted`. Keep values in component state for template binding.
- When the current queue item has no `track.urls?.download`, selecting it pauses any current audio, resets transport, sets `playError = "Couldn't play this song."`, and does not assign a source or call play. The Play/Pause toggle is disabled while the current track has no URL. Previous, Next, and the table remain usable.
- On the audio element `error` event, set `playError = "Couldn't play this song."`, set `isPlaying = false`, increment the play token, and do not auto-advance. Play remains enabled to retry a track that has a URL.
- `ngOnDestroy` pauses the audio element, increments the play token, removes `src`, and calls `load()` so removing the player cannot leave background audio running.
- Empty queue renders `No songs to play.` in a muted empty block and no transport. The parent does not normally render the player with an empty queue.

Metadata and labels:

- Now-playing heading uses `item.title`, which is the stripped display title from the row snapshot. If that is empty, display `Untitled track`.
- Meta line uses artist, album title, and year in that order, separated by `·` with only present values shown and no leading or trailing separator. Artist falls back to `item.album.artist || ''` when `item.track.artist` is empty. Year uses `item.year`. If all three are empty, do not render the meta line.
- Album cover renders only when `item.album.urls?.icon` is a non-empty string. Use `<img>` with `alt=""` because the album title is adjacent text. Never render an image with an empty `src`. Without a cover, omit the image and do not render a broken placeholder box.

Markup and selectors:

- Root element: `<div class="audio-songs-player" data-testid="audio-songs-player" role="region" aria-label="Now playing">`.
- Cover: `.audio-songs-player-cover` with `data-testid="audio-songs-player-cover"`.
- Title: `<h1 class="audio-songs-player-title" data-testid="audio-songs-player-title">`.
- Meta: `.audio-songs-player-meta`.
- Audio element: `<audio #mediaElement class="audio-songs-player-element" data-testid="audio-songs-player-element" preload="metadata">` with bindings for `timeupdate`, `loadedmetadata`, `ended`, `volumechange`, `play`, `pause`, and `error`. No `[src]`.
- Transport order in the DOM: Previous button `.audio-songs-player-prev`, Play/Pause button `.audio-songs-player-toggle`, Next button `.audio-songs-player-next`, elapsed `.audio-songs-player-elapsed`, seek input `.audio-songs-player-seek`, total `.audio-songs-player-total`, mute `.audio-songs-player-mute`, volume input `.audio-songs-player-volume`.
- Previous has `aria-label="Previous song"` and `disabled` at index 0. It uses `mat-icon` `skip_previous`.
- Play/Pause has dynamic `aria-label` of `Play` or `Pause` and `aria-pressed` bound to `isPlaying`. It uses `mat-icon` `play_arrow` or `pause`. It is `disabled` when the current track has no download URL.
- Next has `aria-label="Next song"` and `disabled` at the last index. It uses `mat-icon` `skip_next`.
- Seek has `aria-label="Seek"`, `min="0"`, `[max]="duration || 0"`, `step="0.1"`, and `aria-valuetext` equal to `${formatTime(elapsed)} of ${formatTime(duration)}`.
- Mute has dynamic `aria-label` `Mute` or `Unmute`, `aria-pressed` bound to `muted`, and `volume_off` when muted or volume is 0 otherwise `volume_up`.
- Volume has `aria-label="Volume"`, `min="0"`, `max="1"`, and `step="0.01"`.
- Error: `<p class="audio-songs-player-error" role="alert" data-testid="audio-songs-player-error">{{ playError }}</p>` rendered only when `playError` is non-empty.
- Actions row `.audio-songs-player-actions`: Download button `data-testid="audio-songs-player-download"` then Share button `data-testid="audio-songs-player-share"`, right aligned with Share at the far right. Both are quiet text buttons using existing action button tokens. Download renders only when the current item has a non-empty download URL. Share renders for every current item. Tooltips match the explorer wording: `Downloads the current song to a file` and `Copies a shareable link to your clipboard`.

### Media Explorer Integration

Modify `MediaExplorerComponent` (`src/app/components/media-explorer/media-explorer.component.ts`) and its template and styles. Keep `selectedMedia` as the selection state for Albums, video, documents, and photo albums. Add Songs playback state:

- `AudioQueueItem[]` queue field named `audioQueue`, initially empty.
- `audioCurrentTrackId: string | null`, initially null.
- `audioUnavailable = false`.
- Existing `audioStartTrackId: string | null` remains the initial queue cursor.
- `@Output() audioViewModeChange = new EventEmitter<'albums' | 'songs'>()` for switching the parent toggle when a track share link lands.
- `isSongsSurface(): boolean` returns `this.audioQueue.length > 0 || this.audioUnavailable`.

Template rules in `media-explorer.component.html`:

- The page toolbar and projected subnav render only when `!selectedMedia?.id && !isSongsSurface()` (`media-explorer.component.html:2-15`). This hides the toggle during Songs playback and during the unavailable state.
- The left player column renders when `selectedMedia?.id || isSongsSurface()`, using the existing `#playerContainer` and `col-lg-7` (`media-explorer.component.html:18-22`).
- When `isSongsSurface()` is true, the left column renders only the back button in `.media-explorer-heading` with the existing `.media-explorer-back` selector and `backLabel` text. Do not render the album heading title or the explorer action row in this branch.
- Inside the Songs surface, if `audioUnavailable` is true render `<p class="audio-songs-unavailable" role="alert" data-testid="audio-songs-unavailable">This song isn't available.</p>` and no player. Otherwise render `<app-audio-songs-player [queue]="audioQueue" [startTrackId]="audioStartTrackId" (trackChange)="onAudioTrackChange($event)" (downloadTrack)="onAudioSongsDownload($event)" (shareTrack)="onAudioSongsShare($event)"></app-audio-songs-player>`.
- When `selectedMedia?.id` is set, keep the existing heading, title, meta, actions, and media type branches exactly as they are (`media-explorer.component.html:23-128`). Do not route Albums audio through the new component.
- The right rail gets `col-lg-5` when `selectedMedia?.id || isSongsSurface()` (`media-explorer.component.html:132`). The sign-in prompt condition becomes `(selectedMedia?.id || isSongsSurface()) && !user?.id` (`:134-147`).
- The list branch condition must treat the Songs surface as Songs view even before the parent input updates: render `app-audio-songs` when `audioViewMode === 'songs' || isSongsSurface()` (`media-explorer.component.html:150-155`). Keep `app-media-list` otherwise.
- When `isSongsSurface()` is true, render a search field above the songs table inside the right rail. It uses the same label text `Search`, `appearance="outline"`, `name="media-explorer-filter"`, `[(ngModel)]="searchQuery"`, and `(input)="onSearchInputChange($event)"` as the toolbar field, with class `.media-list-filters-input`. Only one element with `name="media-explorer-filter"` exists at a time because the toolbar is hidden during Songs playback.
- Bind the songs table as `<app-audio-songs [searchQuery]="searchQuery" [selectedTrackId]="audioCurrentTrackId || ''" (songSelect)="onAudioSongSelect($event)"></app-audio-songs>`.

State behavior in `MediaExplorerComponent`:

- `onAudioSongSelect(selection)` clears `selectedMedia` via `resetSelectedMedia()`, sets `audioUnavailable = false`, copies `audioQueue = selection.queue ?? []`, sets `audioStartTrackId` and `audioCurrentTrackId` to `selection.track?.id ?? null`, clears query params when signed in, calls `scrollToTop()`, and logs `audio_song_select` with source `table`. Do not call `selectMedia`, do not log `media_select`, and do not log `media_explorer_select` for this path. If the clicked track is already current, the new queue and same start id still restart that track from 0 inside the rebuilt player state.
- `onAudioTrackChange(change)` sets `audioCurrentTrackId = change.item.track.id` and logs `audio_song_advance` with reason from the event.
- `onAudioSongsDownload(item)` logs `audio_song_download` and navigates to `item.track.urls.download` only when the URL is non-empty.
- `onAudioSongsShare(item)` builds the Track Share Link with `${location.origin}${location.pathname}?id=${item.track.id}`, copies it through the existing `Clipboard`, logs `audio_song_shareable_link_copy` with the track id, title, album id, type `audio-track`, value, and user id, and opens the existing `PromptModalService` dialog titled `Thanks for Sharing!` with message `A shareable link has been copied to your clipboard` and a `Continue` confirm action. Update `getShareableLink` for albums to use the same origin plus pathname plus `?id=` construction with `selectedMedia?.id` so query strings never duplicate, while keeping the album clipboard and dialog behavior.
- `onMediaSelect(media)` clears `audioQueue`, `audioStartTrackId`, `audioCurrentTrackId`, and `audioUnavailable` before selecting the album or other media. `resetSelection()` also clears all Songs playback fields, clears selection, clears query params, and scrolls to top. The player is destroyed on that render, and its `ngOnDestroy` stops audio.
- `backLabel` returns `All Songs` when `mediaTypesToShow === MediaConstants.AUDIO_ALBUM.id` and either `audioViewMode === 'songs'`, `audioQueue.length > 0`, or `audioUnavailable`. Album and other labels stay unchanged.

Deep-link resolution in `loadMediaByQueryId(id)` (`media-explorer.component.ts:370-390`):

- Store the latest media list emitted by `mediaService.mediaObservable` before calling `loadMediaByQueryId` so the method can derive rows. Do not use an empty `getMediaById` fallback as the queue source.
- Keep existing behavior for an id that resolves to a findable non-track media record, including audio albums. When such a record is selected, clear Songs playback state first so the album player branch renders normally.
- On the audio explorer (`mediaTypesToShow === MediaConstants.AUDIO_ALBUM.id`), if the id resolves to an `audio-track` record, derive rows with `buildSongRows(latestMediaList)` and look for `row.track.id === id`. Found rows are already restricted to non-hidden albums and non-hidden tracks.
- When found, set `audioUnavailable = false`, clear `selectedMedia`, set `audioQueue = toQueueItems(sortSongRows(rows, 'title', 'asc'))`, set `audioStartTrackId` and `audioCurrentTrackId` to the id, emit `audioViewModeChange.emit('songs')` when the current mode is not `songs`, clear query params when signed in, call `scrollToTop()`, log `media_explorer_load_by_query_param` with the track id, type, title, and user id, and log `audio_song_select` with source `link`.
- When the id is an `audio-track` that is not in the derived rows, or the audio explorer gets an `id` that resolves to no media record, emit `audioViewModeChange.emit('songs')`, clear `selectedMedia`, set `audioQueue = []`, `audioStartTrackId = null`, `audioCurrentTrackId = null`, and `audioUnavailable = true`, clear query params when signed in, and call `scrollToTop()`. Do not render or log the hidden record title in this unavailable path. The alert text is `This song isn't available.`.
- Track landing must be idempotent. Once a query id has been handled as playing or unavailable, repeated media list emissions or query-param notifications for the same id must not rebuild the queue, restart playback, or reset the unavailable state. Reset that guard in `resetSelection` and `onMediaSelect`. Hidden title text for an unavailable target must not appear anywhere in the rendered DOM.
- `MediaAudioComponent` binds `[audioViewMode]="viewMode" (audioViewModeChange)="viewMode = $event"` on `app-media-explorer` (`src/app/components/media-audio/media-audio.component.html:2-6`) so Back from a track share link returns to the Songs list with the Songs toggle checked.

### Layout And Responsive Rules

- Desktop at widths 992px and up: keep the existing `col-lg-7` player column and `col-lg-5` sticky right rail (`media-explorer.component.scss:186-195`). The Songs Player is a compact card centered in the left column with a maximum width near 640px. Show an optional 96px square cover to the left of the title and meta. Transport uses one horizontal row in the DOM order listed above. Actions sit below the transport, right aligned, with Download before Share.
- The right rail keeps the search field at the top and the songs table below it. The rail scrolls independently on desktop.
- Phone widths at 600px and below: the player column stacks above the right rail. The Songs Player uses a compact row with a 56px square cover when a cover URL exists, a smaller title and meta type scale, and three stacked transport rows: Previous, Play/Pause, and Next centered on the first row, elapsed, Seek, and total on the second row, Mute and Volume on the third row. No control may overflow the 390px viewport. Transport and action buttons get a minimum 44px touch height, matching `media-explorer.component.scss:160-171`. The search field and songs table follow below the player.
- Selecting a row or landing on a track calls `scrollToTop()` so the player is visible at the top of `.app-container` on mobile.
- All colors, borders, radii, and shadows use existing CSS custom properties such as `--color-surface`, `--color-border`, `--color-ink`, `--color-ink-2`, `--color-error`, `--color-brand-primary`, `--radius-card`, and `--shadow-card`. No hex literals and no dark-mode overrides. `node scripts/check-theme-standardization.mjs` must pass.
- The unavailable message lives in `media-explorer.component.scss` as `.audio-songs-unavailable` using `--color-error` and readable spacing. It must not shift or overlap the right rail.

### Analytics Events

- `audio_song_select`: emitted on a table row click and successful track share landing. Payload `{ id, title, albumId, albumTitle, year, queueLength, source, userId }` where `source` is `table` or `link` and `title` is the stripped display title.
- `audio_song_advance`: emitted on Track Change. Payload `{ id, albumId, fromId, reason, userId }` where `reason` is `previous`, `next`, `ended`, or `error`.
- `audio_song_download`: payload `{ id, title, albumId, type: 'audio-track', userId }`.
- `audio_song_shareable_link_copy`: payload `{ id, title, albumId, type: 'audio-track', value, userId }`.
- Existing `media_explorer_load_by_query_param` still fires on deep-link resolution. `media_select` and `media_explorer_select` must not fire for Songs playback.

### Accessibility Requirements

- The Songs Player is a named region with `aria-label="Now playing"`.
- The now-playing title is the single page `h1` in Songs surface mode because the media explorer heading omits its title there.
- Previous, Next, Play/Pause, Mute, Seek, and Volume expose the exact labels above. Play/Pause and Mute expose `aria-pressed`. Previous and Next use native `disabled` at queue boundaries.
- Seek exposes `aria-valuetext` in `m:ss of m:ss` form and updates on time updates.
- Error and unavailable messages use `role="alert"` and visible text. Do not rely on color alone.
- Table rows keep `aria-current="true"` on the playing row and the selected-row class. Sort headers keep Material sort behavior.
- Keyboard controls are native buttons and range inputs. No key handler interception. DOM order matches the listed transport order. Focus styles use `--color-focus`.
- Opening playback does not move focus away from the table row button. Mobile visibility is handled by scrolling, not focus stealing.
- Touch targets at 600px and below meet 44px minimum height for transport and action buttons.

### Error And Edge States

- No current track: player renders `No songs to play.` and no transport. Parent hides the player instead of rendering an empty queue.
- Missing download URL on current item: player renders metadata and `Couldn't play this song.` alert, Play/Pause disabled, no source loaded, Previous and Next usable by boundary rules, Download hidden, Share still shown.
- Audio element load error: player renders `Couldn't play this song.` alert, stops playing, keeps the current item selected, does not auto-advance, and leaves Play enabled for retry and Next usable.
- Blocked autoplay: no alert, paused state, Play available.
- Unknown, zero, or non-finite duration: total reads `0:00`, seek max is 0, `aria-valuetext` reads `0:00 of 0:00`, and time update does not produce NaN in the UI.
- Empty stripped title: `Untitled track`. Missing artist, album title, or year: omit only that part and its separator. Missing cover URL: no image element.
- Queue end: stop paused at 0:00 at the last item. Single item queue: Previous and Next both disabled.
- Back and route leave: stop audio and remove player. Browser reload of a plain `/media/audio` resets Albums default. Browser reload of a track share link replays the share landing.

## Production Risks And Mitigations

- Dirty tree interference: unrelated files are modified across about 70 paths. Limit implementation to the audio/media files named here and inspect `git diff` per file before staging.
- Pre-existing bundle budget overage: `npm run check` fails in the dirty tree at the initial budget (2.71 MB against 2.70 MB). Do not raise budgets in the committed change. For e2e only, the operator may temporarily raise both budgets, run the test, restore `angular.json`, and confirm `git diff -- angular.json` is empty. Report the overage in verification.
- Album player regression: `AudioPlayerComponent` stays untouched. Existing `audio-player.component.spec.ts` and Album-view `media.spec.ts` tests must remain green. New CSS is scoped to new component classes.
- Hidden share-link leakage: derived rows exclude hidden albums and tracks, and the unavailable state shows only the generic message. Tests must assert hidden titles are absent from the DOM.
- Deep-link restart loops: repeated media list emissions with `?id=` must not rebuild or restart playback. The handled-id guard and signed-in query clearing prevent loops. Tests cover direct track landing and Back.
- Duplicate search inputs: toolbar search hides while Songs playback is active, so only the rail search with `name="media-explorer-filter"` exists. Existing search selectors remain unambiguous.
- Autoplay policy differences: browsers may reject `play()` without user activation. The player treats this as paused state. E2E tests drive play explicitly when asserting advancing audio and include a dedicated blocked-autoplay case.
- Error-path console noise: a real failing audio request would trip the e2e console and request-failure guard in `e2e/helpers/fixture.ts` and `e2e/helpers/console.ts`. E2E exercises the error UI with a synthetic `error` event on the audio element, and unit tests cover the handler. Do not add allowlist entries for this feature.
- Blocked mobile controls: adding Previous and Next can overflow 390px. The three-row phone transport prevents overflow and keeps 44px targets. Add a 390px no-horizontal-overflow assertion.
- Query-string duplication: `getShareableLink` currently appends `?id=` to `location.href` (`media-explorer.component.ts:150-152`). Both album and track links must build from origin plus pathname so existing query parameters cannot produce double question marks.
- Existing action-position contradiction: do not touch `media.spec.ts:981-1003` while implementing this feature. Place the new Songs Player actions below the transport as specified for the new component only.

## Rollout Plan

- Single commit series on `2026-12-13_ProdPolishes` scoped to the files above. No feature flag, migration, or backend deploy.
- Ship unit spec, `media-audio.spec.ts` updates, and implementation in the same change because `AGENTS.md` requires e2e coverage with every user-visible behavior change.
- Run Tier 1 `npm run check` when the dirty-tree budget issue allows, Tier 2 focused e2e during iteration, and the full `npm run e2e:gate` before release per `AGENTS.md`.
- Rollback is a revert of the feature commits. No data rollback needed.

## Test Plan

### Unit Spec: `src/app/components/audio-songs-player/audio-songs-player.component.spec.ts`

Create this new unit spec using `TestSharedModule` and `NO_ERRORS_SCHEMA` like `src/app/components/audio-player/audio-player.component.spec.ts`, with `HTMLMediaElement.prototype.play`, `pause`, and `load` mocked and reset per test. Cover these cases exactly:

1. Initializes `currentIndex` from `startTrackId`, falls back to index 0 for an unknown or null id, and exposes the matching queue item metadata.
2. Renders the stripped `item.title` in the title element and falls back to `Untitled track` when the title is empty.
3. Renders artist from track artist, falls back to album artist, omits empty artist, album title, and year parts with no stray separators, and hides meta when all parts are empty.
4. Renders no cover image when `album.urls.icon` is empty or missing, and renders a decorative `alt=""` image when an icon URL exists.
5. Assigns `audio.src` imperatively on initialization and track change, calls `load()` and `play()`, and renders no static template `src` attribute.
6. Previous and Next move within the queue, emit `trackChange` with the correct item, index, and `previous` or `next` reason, and do not emit for the initial track.
7. Previous is disabled at index 0 and Next is disabled at the last index. Calling Previous at index 0 or Next at the last index is a no-op.
8. `ended` advances to the next item with reason `ended`. `ended` on the last item pauses, resets elapsed to 0, sets `isPlaying` false, and keeps current index at last. A single-item queue stops the same way with both buttons disabled.
9. Play/Pause toggles `aria-pressed` and calls play or pause. A rejected play promise settles `isPlaying` false with no `playError`. A stale rejection after a newer play request does not clear `isPlaying`.
10. Selecting a track with no download URL sets `playError` to `Couldn't play this song.`, disables Play/Pause, does not call play, and Next to a playable track clears the error and plays with Previous and Next states updated.
11. An audio `error` event sets `playError` to `Couldn't play this song.`, sets `isPlaying` false, does not change current index, and leaves Play enabled. Clicking Play retries by assigning `src`, calling `load()`, and calling `play()`.
12. Time updates set elapsed and seek value. Seek input updates `audio.currentTime`. Volume input updates `audio.volume` and mutes at 0. Mute toggles muted and updates `aria-pressed` and icon choice.
13. Non-finite, NaN, negative, and zero durations format as `0:00`, the seek max stays 0, and `aria-valuetext` is `0:00 of 0:00`.
14. Download and Share buttons emit the current queue item. Download is hidden when the current item has no URL. Share is always shown. Actions order is Download then Share.
15. Empty queue renders `No songs to play.` and no transport controls.
16. `ngOnDestroy` pauses the audio element, removes `src`, calls `load()`, and invalidates a pending play token.
17. DOM order of focusable transport controls is Previous, Play/Pause, Next, Seek, Mute, Volume, with the exact accessible labels and pressed states.

### E2E Spec: `e2e/specs/media-audio.spec.ts`

Keep the six existing non-player tests green without weakening assertions: default Albums and Songs toggle at `:28-60`, search at `:62-87`, sort at `:89-232`, 390px toggle at `:267-276`, prefix stripping at `:277-352`, and nav row parity at `:354-387`.

Replace the interim player test at `:234-265` with a test named `clicking a song row opens the distinct Songs player on that track and Back returns to Songs`. Assert:

- `[data-testid="audio-songs-player"]` is visible, `.audio-player-container` count is 0, and `app-audio-player` count is 0.
- `.audio-songs-player-title` text is `E2E Track Two` and `.audio-songs-player-element` has `src` matching `/fixture-2\.wav$/`.
- The `E2E Track Two` song row has class `audio-song-row-selected` and `aria-current="true"`, and the `E2E Track` row does not.
- Meta text contains `E2E Artist`, `E2E Audio`, and `2026`. No cover image with an empty `src` renders for the seeded album.
- `.media-explorer-back` has accessible name `All Songs`. Clicking it removes the player, shows the songs table, and leaves the Songs toggle checked.

Add a `test.describe('audio songs player', ...)` block with these deterministic tests. Create any extra records through `writeDb` and always delete them in `finally`. Import nothing from `@playwright/test` directly, use `../helpers/fixture` and existing helpers.

1. `queue is the filtered sorted snapshot and ignores later search and sort`. Seed three albums with tracks whose title order differs from year and album order. Show Songs, search to a subset, sort by a chosen column, and click a row. Assert the player title and Next target follow that filtered sort order. Fill the rail search to exclude the playing row, then clear it. Assert playback title does not change, the selected highlight disappears while filtered out and returns when cleared, and Next still follows the original snapshot. Sort by another header while playing and assert the same. Finally click a different visible row and assert a new queue follows the current filtered sort and starts on the clicked track.

2. `previous next auto advance and end of queue follow the snapshot`. Click `E2E Track` then assert Previous disabled and Next enabled. Click Next and assert title `E2E Track Two` and source `fixture-2.wav`, then click Previous and assert title and source return to the first track. Dispatch `ended` on `.audio-songs-player-element` via `evaluate` and assert it advances to the second track. Dispatch `ended` again on the last track and assert the player stays on `E2E Track Two`, Play/Pause reports `aria-pressed="false"`, Next is disabled, elapsed is `0:00`, and the audio element is paused.

3. `track actions target the current track and copy its share link`. Click `E2E Track Two`. Assert both action buttons are visible and right aligned with Download before Share. Mock clipboard per the existing `photos.spec.ts:562` or `account-recovery.spec.ts:409-411` pattern. Click Share and assert the clipboard value is `/media/audio?id=media-track-2` built from the current origin, the `Thanks for Sharing!` dialog message appears, and Continue closes it. Assert `[data-testid="audio-songs-player-download"]` is enabled.

4. `track share link lands in Songs playback with an all-songs title ascending queue`. Seed a custom album whose listing order is the reverse of title order and place two tracks under it. Open `/media/audio?id=<custom track id>` directly. Assert the Songs player appears on that track, the toggle is not rendered during playback, and the queue matches all seeded and custom songs sorted by stripped title ascending, not album listing order. Use Next and Previous to prove the next target is title ascending. Click `All Songs` and assert the songs table appears with the Songs toggle checked.

5. `unavailable track share targets show a generic alert and no hidden title`. Seed a hidden track record with a unique title and a hidden album containing a visible track record. Visit `/media/audio?id=missing-id-and-timestamp` and assert `[data-testid="audio-songs-unavailable"]` has text `This song isn't available.`, the player is absent, and `All Songs` back returns to the songs table with Songs checked. Visit `/media/audio?id=<hidden track id>` and assert the same alert, the hidden track title is absent from the page DOM, and the player is absent. Repeat with a track whose parent album is hidden.

6. `missing audio URL shows an error and Next still plays the next track`. Seed an album with two tracks, the title-ascending first having `urls.download: ''` and the second using `fixture.wav`. Show Songs and click the missing-URL track. Assert the player title, `role="alert"` text `Couldn't play this song.`, Play/Pause disabled, Previous disabled, Next enabled, no Download button, and Share visible. Click Next and assert the playable track title, source ends with `fixture.wav`, no alert, enabled Play/Pause, and Download visible.

7. `audio error event shows an alert and does not auto advance or disable next`. Click `E2E Track`, then dispatch a synthetic `error` event on `.audio-songs-player-element` via `evaluate`. Assert the alert text `Couldn't play this song.`, the title stays `E2E Track`, Play/Pause is still enabled, and Next is enabled. Click Next and assert the next track loads and the alert clears.

8. `blocked autoplay stays paused without an error`. Before navigation patch `HTMLMediaElement.prototype.play` through `page.addInitScript` to return `Promise.reject(new Error('NotAllowedError'))`. Log in, open Songs, click a row. Assert the player appears, no alert is visible, Play/Pause has `aria-pressed="false"`, and no page error reaches the console collector. Click Play and assert it remains paused without an alert.

9. `390px shows a compact player above the searchable table with no overflow`. Set viewport 390 by 844. Seed enough extra albums and tracks to make the songs table taller than the viewport. Show Songs, scroll the last row into view, and click it. Assert the player is within the viewport after `scrollToTop()`, the player box is entirely above the songs table box, the rail search `input[name="media-explorer-filter"]` is visible above the table, and document horizontal overflow is absent (`document.documentElement.scrollWidth <= window.innerWidth` and `.audio-songs-player` scrollWidth does not exceed clientWidth). Assert Previous, Play/Pause, and Next each render as multiline-safe controls with at least 44px height and the player metadata shows the stripped title. Assert the unselected playing row class matches `audio-song-row-selected` while visible below.

10. `keyboard transport is reachable with accessible state`. Click a row, then assert DOM order of `.audio-songs-player-prev`, `.audio-songs-player-toggle`, `.audio-songs-player-next`, `.audio-songs-player-seek`, `.audio-songs-player-mute`, `.audio-songs-player-volume` matches the required order. Assert accessible names `Previous song`, `Play` or `Pause`, `Next song`, `Seek`, `Mute` or `Unmute`, and `Volume`. Assert boundary disabled attributes on the first and last tracks. Focus the toggle and press Space to prove `aria-pressed` changes both ways. Focus Seek and assert `aria-valuetext` matches `^\d+:\d{2} of \d+:\d{2}$`.

### Regression Guard

- `src/app/components/audio-player/audio-player.component.spec.ts` must pass unchanged.
- `e2e/specs/media.spec.ts` audio album and player tests at `:1005-1259`, action tests, and `:321-322`, `:415` must pass unchanged.
- `e2e/specs/dark-mode.spec.ts:773-...` audio player color test must pass unchanged.
- Theme check and PII canary must pass.

## Summary Of Changes

- [ ] Add `src/app/models/media/audio-queue-item.ts` with `AudioQueueItem` and `AudioTrackChange`.
- [ ] Add `src/app/components/audio-songs/audio-song-rows.ts` with shared derivation, filter, sort, and queue snapshot helpers. Refactor `AudioSongsComponent` to use them with unchanged behavior.
- [ ] Change `AudioSongsComponent.songSelect` payload to include the frozen `queue` snapshot of `visibleSongs`.
- [ ] Add `AudioSongsPlayerComponent` with stripped-title metadata, optional decorative cover, Previous/Play-Pause/Next transport, seek, mute, volume, per-track Download and Share actions, missing-URL and error states, autoplay rejection handling, and destroy cleanup. Declare it in `MediaFeatureModule`.
- [ ] Add Songs playback state and methods to `MediaExplorerComponent`, render the Songs Player instead of the album player for Songs surface, hide the toolbar and toggle during Songs surface, add rail search while playing, bind `selectedTrackId` to the current track, and keep album and other media branches unchanged.
- [ ] Add `audioViewModeChange` output wiring so track share links switch `MediaAudioComponent.viewMode` to `songs`, and Back returns to the Songs list.
- [ ] Implement `/media/audio?id=<trackId>` landing in `loadMediaByQueryId` with all-songs title ascending queue, idempotent handled-id guard, unavailable alert for missing or hidden targets, and generic non-leaking copy.
- [ ] Implement per-track Share link construction from origin and pathname, prompt dialog, and per-track Download, plus distinct analytics events.
- [ ] Add styles for desktop and 390px compact layout using theme tokens only, with no horizontal overflow and 44px mobile targets.
- [ ] Add `audio-songs-player.component.spec.ts` cases 1 through 17.
- [ ] Rewrite the interim row-click e2e and add the ten Songs Player e2e tests in `e2e/specs/media-audio.spec.ts`.
- [ ] Leave `AudioPlayerComponent`, album player tests, `media.spec.ts` assertions, backend code, and `angular.json` unchanged.

## Verification Steps

1. Run `git diff --name-only` and confirm only the files listed in Summary Of Changes changed for this feature.
2. Run `CI=true npm test -- --watch=false` and confirm all unit tests pass, including the new player spec.
3. Run `node scripts/check-theme-standardization.mjs` and confirm PASS.
4. Run `node scripts/check-pii-canary.mjs` and confirm clean.
5. Run `npm run check` and report the pre-existing initial budget overage if the dirty-tree baseline still fails. Do not commit a budget change.
6. With `JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home`, temporarily raise both `maximumError` entries in `angular.json` to 2.8mb, run `npm run e2e:fast -- e2e/specs/media-audio.spec.ts`, restore `angular.json` exactly, and confirm `git diff -- angular.json` is empty.
7. Run the album regression subset `npm run e2e:fast -- e2e/specs/media.spec.ts -g "audio|music|detail: audio"` and confirm unchanged album behavior passes.
8. Run the full `npm run e2e:gate` before release when the worktree and budget baseline allow.

## Open Questions

None. All product decisions were resolved with the user in three question rounds. Logged assumptions verified at sign-off: clicking the currently playing Audio Song row restarts it from 0. Empty stripped title falls back to `Untitled track`. Missing artist falls back to album artist. Mouse and touch do not force focus into the player. View mode, search, and sort persist only in session memory and reset on reload. Signed-out viewers retain existing `shouldDisplayMediaList` gating for the table while public track share links can still resolve against the `publicMedia` list.

## Revision 2026-12-23: Unified Album-Based Player (Supersedes Parts Of This Spec)

- D-20261223-10 is superseded: there is no separate `AudioSongsPlayerComponent`. One shared `app-audio-player` (`AudioPlayerComponent`) serves both Albums and Songs playback.
- Inputs are `album` (builds the queue from the album listing, preserving the old album track-skip rules), `queue` (the frozen Songs playlist snapshot), and `startTrackId`. Outputs are `trackChange`, `downloadTrack`, and `shareTrack`. `AudioTrackChange.reason` adds `'select'` for in-player queue row clicks.
- Layout is the album-view hero (large cover when present, otherwise album name and artist), now-playing title and meta, transport with Previous/Play-Pause/Next plus seek and volume, error, per-track Download and Share, then the queue tracklist. Album mode lists album tracks in listing order. Songs mode lists the frozen filtered/sorted playlist snapshot. The right-rail songs table remains the library browser.
- Deep-link/share landing, frozen queue, errors, analytics, and Back behavior from the earlier spec remain. The test matrix changes from `.audio-songs-player-*` to `.audio-player-*` plus queue tracklist assertions.

## Revision 2026-12-23: Songs Filter Label And Play Results

- In Songs view the filter input is labeled `Filter` in both the browser toolbar state and the right-rail playback state. Albums and the general media explorer keep `Search`.
- The desktop sticky right rail adds top padding on the Songs surface so the Material floating label is not clipped by the scroll container when focused.
- A right-aligned `Play` button beside the filter, with tooltip `Queue Filtered Results`, opens the current filtered and sorted rows as the playlist starting at the first result. Before playback it opens the player. During playback it replaces the active queue. It is disabled while the visible result list is empty. The action logs `audio_song_select` with source `filter`.
- The filter field and `Play` button share one 44px control height and are vertically centered in both the toolbar and rail rows.
- The vertical left border on `.media-list-container` is removed. The gutter and card surfaces already separate panes on desktop, and the class-based border rendered as a stray line when the rail stacks on mobile. `padding-left: 0` stays.
- The rail's filter/Play row gets a 12px bottom margin before the songs table, while the page toolbar row keeps its existing spacing.

## Revision 2026-12-23: Shared Rail View For Albums And Songs

- Shared presentational component `app-media-filter-row` owns the filter row used by the page toolbar, the Songs rail, and the Audio Albums rail.
- Shared `media-rail.scss` card mixin supplies the card surface for both the Songs table card `.audio-songs-scroll` and the album rail `app-media-list.media-rail-card`.
- The Audio Albums detail rail gains a `Filter` row above the compact `app-media-list` with no `Play` button and no sortable header in this phase. Album thumbnails and the selected-row accent are retained.
- `.media-rail-filtered` sticky rail top padding covers both filtered rails so the floating label is not clipped.
- The behavior components stay separate: `AudioSongsComponent` and `MediaListComponent` are not merged.
