# Viewer Photo Thumbnails Handoff

Date: 2026-12-07. Topic: make viewer photo surfaces consume the thumbnails already generated at upload.

Repo: `/Users/e/mnt/bnk/cs/lecoursville`. Branch: `main`. The working tree is dirty with the thumbnail, photo ordering, and drag work described here, plus unrelated in-flight edits (admin nav, users, calendar, navbar, app shell). Do not revert unrelated changes.

Scope note: the request said "investor" and was read as "viewer", meaning member-facing photo surfaces plus any public grid or cover. The full-screen lightbox and the slideshow main image stay on full resolution.

## Current State

Done:
- Thumbnails are generated client-side during upload, in parallel with the full file. Longest side is capped at 480px, aspect preserved, JPEG quality 0.72. `src/app/services/photos.service.ts:203-244`
- Stored at `photos/thumbs/{photoId}.jpg`. The Photo record gets `thumbPath` and `thumbUrl`. `src/app/services/photos.service.ts:234-237`
- Images already 480px or smaller get no thumbnail. Unsupported browsers and generation failures fall back to the full URL.
- Photo delete removes `thumbPath`. `src/app/services/photos.service.ts:93`
- Admin photo cards use `photo.thumbUrl || photo.url`. `src/app/components/admin-photo-albums/admin-photo-albums.component.html:176`
- Admin album covers use `cover.thumbUrl || cover.url`. `src/app/components/admin-photo-albums/admin-photo-albums.component.ts:291`
- The photo ordering and drag implementation is in the same dirty tree. Do not redo it.

In progress:
- Member album tiles still use `photo.url`. `src/app/components/photo-album-detail/photo-album-detail.component.html:39`
- Member album covers still use full URLs. `src/app/components/photo-albums/photo-albums.component.ts:104-113`
- The public callable returns only `url` and `info`, not `thumbUrl`. `functions/src/get-public-album.ts:62-66`
- Seed photos have no `thumbUrl`, so local and e2e surfaces fall back to full images. `scripts/e2e/seed.mjs:339-379`

Branch state:
- `main` is dirty. Relevant files are modified or untracked as listed above. No commit has been made for the thumbnail or ordering work.
- Discovery entry `D-20261207-01` records the admin-only thumbnail gap.

## Key Decisions

- Use `thumbUrl || url` for grid tiles and album covers. Keep `photo.url` for PhotoSwipe, the hidden gallery anchors, and the slideshow main image. A 480px thumbnail must never become the full-screen slide.
- Treat the public callable change as additive. Add optional `thumbUrl` to `PublicAlbumPhoto` and include it only when present. Existing response consumers must not need changes.
- Existing production photos without a thumb will keep loading full images. A storage backfill is out of scope for this handoff and is a separate decision.
- Keep the current 480px generation cap. If large tiles look soft on 2x displays later, raise the cap in a separate change with its own upload cost review.

## Next Actions

1. Member album grid tiles:
   - Change `src/app/components/photo-album-detail/photo-album-detail.component.html:39` to `[src]="photo.thumbUrl || photo.url"`.
   - Leave the hidden PhotoSwipe gallery anchors and images at `:76` and `:80` on `photo.url`.
   - Add a unit assertion in `src/app/components/photo-album-detail/photo-album-detail.component.spec.ts` that the tile uses `thumbUrl` and falls back to `url` when absent.

2. Member album covers:
   - In `src/app/components/photo-albums/photo-albums.component.ts:104-113`, return `cover.thumbUrl || cover.url` and `first.thumbUrl || first.url`.
   - Add the corresponding test in `src/app/components/photo-albums/photo-albums.component.spec.ts`.

3. Public callable payload:
   - Extend `StoredPhoto` in `functions/src/get-public-album.ts` with `thumbUrl?: unknown`.
   - In the response map at `:62-66`, include `thumbUrl` when `typeof photo.thumbUrl === "string" && photo.thumbUrl.length > 0`.
   - Add `thumbUrl?: string` to `PublicAlbumPhoto` in `src/app/models/photo-album.ts:10-14`.
   - Update `functions/src/get-public-album.spec.ts:76-92` for the new field and add a case proving it is carried while `path`, `uploadedBy`, and the other private fields stay stripped.
   - If a public grid or cover is added later, bind it to `thumbUrl || url`. The current public consumer is the slideshow, whose main image stays on `url`.

4. Seed fixtures:
   - Add `thumbPath` and `thumbUrl` to the seeded photo objects at `scripts/e2e/seed.mjs:339-379`.
   - Upload real small fixtures under `photos/thumbs/<id>.jpg` in the storage block near `scripts/e2e/seed.mjs:656-685`. Do not point `thumbUrl` at a non-existent file.
   - Use a fixture that differs from the full image so e2e can prove the thumbnail is selected.

5. E2E:
   - In `e2e/specs/photos.spec.ts`, assert the member album tile `src` equals the seeded `thumbUrl` rather than `url`. Extend the existing album detail test near `:105` and the thumbnail upload test near `:124-131`.
   - Assert the member album cover on `/photos` uses `thumbUrl`.
   - Keep the slideshow test asserting the main `.slideshow-image` uses full `url`, so a future change cannot silently degrade it.
   - Update `e2e/specs/photos.spec.ts:254` and `:353` only if the public payload shape changes their fixtures.

6. Do not change the upload generator, the admin drag behavior, or the action toolbar in this task.

## Verify Commands

Starting state:
- `git status --short`
- `git log -1 --oneline`
- `rg -n "thumbUrl|createThumbnail" src/app/services/photos.service.ts src/app/models/photo.ts`

Gate:
- `npm run check`
- `npm test --prefix /Users/e/mnt/bnk/cs/lecoursville/functions`
- `JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home npm run e2e:fast -- e2e/specs/photos.spec.ts`

## Open Risks

- Legacy photos have no thumbnail, so viewer surfaces still fetch originals until a backfill or reupload happens.
- Seed thumbnails must be real storage objects or the e2e proves a broken image.
- A 480px thumb can look soft on a 2x display when a member tile is large.
- The public callable only takes effect after a functions deploy.
