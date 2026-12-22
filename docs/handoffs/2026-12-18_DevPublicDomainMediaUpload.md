# Dev Public Domain Media Upload Handoff

Date: 2026-12-18. Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `main`.

## Current State

- `main` is at `72b42853` (`Release 26.12.17`). The curated dev-seed code landed in `c6fdc029` and is tracked under `scripts/dev-seed/`.
- The working tree has unrelated anti-bot changes from another thread: `M docs/handoffs/2026-12-17_AntiBotRedteam.md` and `?? docs/runbooks/2026-12-17_AppCheckReCaptchaRollout.md`. Leave them out of this work.
- 305 MB of public-domain media is staged at `/private/mnt/bnk/cs/lecoursville/tmp/public-domain-media`, which is gitignored by `/tmp` in `.gitignore` and is not in git.
- The staged set has 12 videos, 4 audio albums with 20 tracks, 4 photo albums with 28 photos, plus `MANIFEST.json`, `LICENSE_LEDGER.md`, and `.dev-seed-staging.json`.
- Staged ledger sign-off is still `PENDING HUMAN REVIEW before the first dev seed upload or run.` Tracked ledger: `scripts/dev-seed/LICENSE_LEDGER.md`. Staged ledger: `tmp/public-domain-media/LICENSE_LEDGER.md`.
- No Dev writes or uploads have run. `lecoursville-dev` data was last inspected on 2026-12-15.
- Dev people and families are fictional (102 people across 10 families such as Wembly, Dunder, Figg, and Kowalski). Dev media contains actual LeCours family material: 292 media records including 13 LeCours audio albums and real family video titles, 296 photos, 8 photo albums, 1 `publicMedia` record for a real family video, 12 `userUploads`, and 74 Storage objects under `photos/` and `userUploads/`.
- Dev already has one public-domain album: `Vintage Family Album (Public Domain)` (id `-P8294nDDFjZW3-Z2wbk`, 50 CC0 images). Its source folder remains at `tmp/Vintage Family Album (Public Domain)`.
- Staging content is 12 Prelinger Archives / Internet Archive films from 1925 to the 1950s, 20 pre-1927 Library of Congress National Jukebox / Internet Archive 78rpm tracks grouped into 4 folk albums, and 28 Cleveland Museum of Art Open Access CC0 images grouped into 4 albums. Full source URLs, licenses, attributions, and checksums are in `scripts/dev-seed/LICENSE_LEDGER.md`.

## Key Decisions

- Curate a richer set than the original seed defaults: 12 videos, 4 audio albums with 20 tracks, 4 photo albums with 28 photos.
- Keep media binaries out of the repo. Keep only `scripts/dev-seed/assets.mjs`, `scripts/dev-seed/stage.mjs`, the manifest code, and the tracked ledger. Staged binaries stay under ignored `tmp/`.
- Keep the curated catalog pinned by identifier, URL, md5 and byte length, and CC0 status. `npm run seed:dev:stage` reproduces the staging set.
- Human license sign-off gates the first Dev upload, per `docs/specs/2026-11-08_DevSeedModule.md`.
- New seed records set `isPublic: true` and write matching `publicMedia` mirrors. Public photo albums set album `isPublic: true`. GUI uploads must turn on the Public toggle on videos and audio albums, and `isPublic` in the photo album edit dialog.
- Recommended Dev cleanup: back up `lecoursville-dev`, then clear actual family media nodes and Storage (`media`, `publicMedia`, `photos`, `photoAlbums`, `videos`, `mediaUploads`, `userUploads`, plus Storage `photos/` and `userUploads/`) while keeping users and fictional people and families. This is pending owner confirmation because deletion is destructive.
- Open choice: keep the existing `Vintage Family Album (Public Domain)` or re-upload it from `tmp/Vintage Family Album (Public Domain)` after clearing.
- Open choice: upload through the Admin GUI or run `npm run seed:dev -- --confirm`.

## Next Actions

1. Get human sign-off on `tmp/public-domain-media/LICENSE_LEDGER.md` and `scripts/dev-seed/LICENSE_LEDGER.md`.
   - Expected: reviewer confirms the 12 Prelinger items are public domain, the 20 pre-1927 recordings are public domain, and the 28 Cleveland Museum of Art items are CC0.
   - If staging is missing, regenerate it with `npm run seed:dev:stage`. Pass `-- --force` only for an unmarked non-empty target.
2. Confirm the destructive Dev media cleanup scope before any deletion.
   - Recommended scope: back up, then remove actual family media only and keep the fictional people, families, and user accounts.
   - Do not delete the unrelated anti-bot working-tree changes.
3. Back up `lecoursville-dev` before any cleanup.
   - Command: `npm run prod:backup -- --project lecoursville-dev --out prod-backups/2026-12-18-dev-before-public-domain-media`
   - Expected: `status.json` and `manifest.json` show RTDB, auth, and Storage sections captured. If ADC is missing, see discovery `D-20261205-15` and `D-20261205-14` for deriving ADC from the Firebase CLI token.
4. After explicit approval, clear existing actual Dev media.
   - No repo cleanup script exists for non-`devseed-` records. Use an owner-run Admin SDK one-off or the Firebase console to delete the media nodes and Storage prefixes listed in Key Decisions.
   - If keeping `Vintage Family Album (Public Domain)`, leave its album record, its photos, and their Storage objects intact.
   - Expected: Dev has no LeCours family video, audio, or photo records and no anonymous Reunion upload objects.
5. Upload the staged set by GUI or script.
   - GUI path: upload the 12 mp4 files under Admin -> Video, create 4 audio albums from the folders under `tmp/public-domain-media/audio/`, and upload the 4 folders under `tmp/public-domain-media/photos/` as photo albums. Turn on Public for every video, audio album, and photo album.
   - Script path: run `npm run seed:dev -- --clean --confirm`, then `npm run seed:dev -- --confirm`. The seed writes fictional people, families, expressions, and songs plus all staged media under `devseed-` ids and `dev-seed/` Storage. It requires a Dev credential and refuses production.
   - Expected summary: 12 videos, 4 photo albums, 4 audio albums, 20 audio tracks, plus fictional records. `publicMedia` matches every public non-hidden media record.
   - Optional: re-upload `tmp/Vintage Family Album (Public Domain)` if the owner kept that album or wants it back.
6. Verify Dev public surfaces.
   - Check `publicMedia`, `photoAlbums` with `isPublic`, and the public album callables return the new videos, audio albums, and 4 photo albums to signed-out and pending viewers.
   - Check no LeCours actual family titles or Reunion upload paths remain in Dev RTDB or Storage.
   - Run `npm run prod:smoke -- --project lecoursville-dev --url https://lecoursville-dev.web.app`.

## Verify Commands

- `git status --short` should show no changes under `scripts/dev-seed/` or `tmp/`. Unrelated anti-bot docs edits may still be present.
- `git log -1 --oneline -- scripts/dev-seed/assets.mjs` should show `c6fdc029`.
- `find tmp/public-domain-media/videos -maxdepth 1 -type f | wc -l` should print `12`.
- `find tmp/public-domain-media/audio -type f | wc -l` should print `20`.
- `find tmp/public-domain-media/photos -type f | wc -l` should print `28`.
- `sed -n '1,8p' tmp/public-domain-media/LICENSE_LEDGER.md` should still show `PENDING HUMAN REVIEW`.
- `git check-ignore -v tmp/public-domain-media/MANIFEST.json` should print `.gitignore` `/tmp`.
- `npm run pii:check` should print `PII canary: clean`.
- `python3 /Users/e/.config/opencode/scripts/lint-markdown.py scripts/dev-seed/LICENSE_LEDGER.md tmp/public-domain-media/LICENSE_LEDGER.md` should print `markdown lint clean`.
- `npm run check` should pass before shipping any further code change.

## Open Risks And Blockers

- Human license ledger sign-off is pending. No Dev upload may start before it.
- Dev media cleanup is destructive and needs explicit owner confirmation plus a verified backup. No purpose-built cleanup script exists for live family records.
- Clearing Storage `photos/` breaks the existing `Vintage Family Album (Public Domain)` unless that album is preserved or re-uploaded from its local folder.
- `seed:dev` writes the fictional families, people, expressions, and songs in addition to media. Its `--clean` only removes `devseed-` ids and `dev-seed/` Storage objects, never existing actual family records.
- `seed:dev` requires a Dev credential. It refuses any project other than `lecoursville-dev` and requires `--confirm`.
- Media binaries live only in gitignored `tmp/`. If that directory is removed, rerun `npm run seed:dev:stage` before upload.
- Staged media was downloaded and checksum-verified on 2026-12-15. Re-run the manifest checksum check or staging command if the bytes are suspect.
- Existing actual family media on Dev was observed on 2026-12-15. Re-read Dev before cleanup if anything changed since then.
