# Prod Backup Media Overhead

Date: 2026-12-28. Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `main`. Working tree contains the implemented backup changes and this handoff.

## Current State

- Done: `scripts/prod/backup.mjs` now defaults to manifest-only media sections.
  - Default `storage` lists GCS objects and writes `storage-manifest.json` without downloading bytes.
  - Default `s3-media` lists S3 objects and writes `s3-manifest.json` without running `aws s3 sync`.
  - Opt-in byte copies use `--include-media` (GCS and S3), `--include-storage` (GCS only), or `--include-s3` (S3 only).
  - `--skip-storage` and `--skip-s3` skip the whole section, manifest included, and conflict with the matching include flags.
  - `--emulator` rehearsal skips CLI and cloud-only sections cleanly.
- Done: `scripts/prod/README.md` documents the manifest-only default, opt-in media flags, expected sizes, and updated restore notes.
- Done: `docs/runbooks/2026-12-05_ProductionDeploy.md` documents the manifest-only Phase 0 default, opt-in full media command, expected files, and unchanged rollback snapshots.
- Done: markdown lint is clean on `scripts/prod/README.md`, `docs/runbooks/2026-12-05_ProductionDeploy.md`, and this handoff.
- Not done: no real production backup was run in this change.
- Not done: no deploy occurred and no files were committed.

## Verification

- `node --check scripts/prod/backup.mjs`: pass.
- `node scripts/prod/backup.mjs --help`: pass, help lists `--include-media`, `--include-storage`, `--include-s3`, `--skip-storage`, `--skip-s3`, and manifest-only default text.
- Conflict checks: pass, both `--skip-storage --include-storage` and `--skip-s3 --include-media` exited nonzero with code 2 and usage errors.
- Emulator rehearsal: pass with `firebase emulators:exec --project lecoursville-dev --only auth,database,storage "node scripts/prod/backup.mjs --project lecoursville-dev --emulator --out /tmp/lecoursville-backup-manifest-test"`.
  - Output left at `/tmp/lecoursville-backup-manifest-test`.
  - `storage-manifest.json` exists, `storage/` and `s3/` directories are absent, and `status.json` has `failed: []`.
  - `rtdb`, `auth`, `storage`, and `repo-config` reported OK.
  - `s3-media`, `database-rules`, `storage-rules`, `hosting`, `functions`, and `secrets` reported SKIPPED with clean emulator/skip notes.
- `npm run check`: pass (hosting tests, e2e build/stage, 135 unit files and 1221 unit tests).
- Markdown lint: clean on the three listed docs.

## Key Decisions And Why

- Per-deploy backup covers state that cannot be recovered elsewhere: RTDB, auth export, live rules, config, hosting and functions lists, secrets metadata, plus GCS and S3 object listings.
- Media byte copies are opt-in and reserved for operations that can delete or overwrite objects: migrations, bucket cleanups, upload-path changes, lifecycle or rules work that can affect deletion.
- Long-term media recovery should lean on bucket versioning (GCS and S3) or an incremental persistent mirror, not a fresh full download each deploy. Object versioning is still open as H4 in `docs/runbooks/2026-12-05_ProductionDeploy.md`.
- No discovery entry was appended. Consider one when the change ships.

## Next Actions

1. Review the uncommitted backup edits and ship them through the normal commit and deploy path when approved.
2. If a real metadata-only prod backup is desired, run it with ADC and Firebase CLI auth available and confirm `status.json` has no FAILED sections. This handoff does not claim that run happened.
3. Keep the S3 versioning or persistent mirror decision tracked as H4 before relying on media byte backups.

## Open Risks And Blockers

- Running any real prod backup needs Admin SDK ADC and `firebase` auth export. The implementer did not assume credentials or touch production.
- S3 still has no complete off-machine byte backup. Only the partial 6.1 GB copy inside `2026-12-24T17-54-03-791Z.zip` exists. Enabling S3 versioning or a persistent mirror is a separate owner decision.
- `scripts/prod/rollback.sh` only looks for rules snapshots, so metadata-only backups remain sufficient for rollback flows. Do not break its `prod-backups/<stamp>/database-rules-live.json` path assumption.
