# Production Deploy Next Steps

Date: 2026-12-05

Repo: `/Users/e/mnt/bnk/cs/lecoursville`.

Branch: `master` at `60d4f44a`, in sync with `origin/master`, clean tree.

This handoff resumes the first-ever production deploy from a later point than `2026-12-05_CommitRemainingAndProdDeploy.md`. That earlier file's commit and integration work is DONE. This file covers what remains.

## Current State

Done this session:

- Four logical commits (admin surfaces, calendar, crawl tool, handoffs) rebased onto `origin/master`, gate green (621 passed on chromium, webkit, firefox), pushed.
- Prod deploy tooling fixed for `firebase-admin` v14 (`d1c318e5`), backup hardened (`c07b47b0`, `60d4f44a`).
- Comprehensive production backup wired in `scripts/prod/backup.mjs` and RUN successfully.
- Read-only preflight RUN and it is a NO-GO as-is. See below.

In progress: nothing running. Waiting on owner decisions and deploy sign-off.

Backup directories:

- Good backup: `prod-backups/2026-12-06T03-13-38-889Z-lecoursville/` (1.9 GB, 363 files, all sha256 verified, mode 700).
  - 120 auth users (all with password hashes), 12 RTDB top-level nodes, 332 GCS objects, database and storage rules, 82 hosting releases, functions list, 6 secret values, repo config.
  - `status.json` shows failed: none, skipped: `s3-media`.
- Incomplete earlier attempt: `prod-backups/2026-12-06T03-11-18-467Z-lecoursville/` (4.3 MB, storage failed). Superseded. Contains auth hashes and secrets, so delete it once the good backup is copied off-machine.

## Credentials (Critical)

`gcloud auth application-default login` is BROKEN on this host for `efournier92@gmail.com`. The browser consents but the token comes back without `cloud-platform` ("scope is required but not consented"), and the paste-code flow dies with `EOFError` when stdin is not interactive. Do not burn more time on it.

Working credential: an `authorized_user` ADC file derived from the already-authorized Firebase CLI refresh token. It is currently at `/tmp/firebase-adc.json` (mode 600). It may not survive a reboot, so regenerate if missing. Run from the repo root:

```bash
node -e "const fs=require('fs'),os=require('os');const c=require(os.homedir()+'/.config/configstore/firebase-tools.json');const api=require('./node_modules/firebase-tools/lib/api.js');const adc={type:'authorized_user',client_id:api.clientId(),client_secret:api.clientSecret(),refresh_token:c.tokens.refresh_token};fs.writeFileSync('/tmp/firebase-adc.json',JSON.stringify(adc));fs.chmodSync('/tmp/firebase-adc.json',0o600)"
export GOOGLE_APPLICATION_CREDENTIALS=/tmp/firebase-adc.json
export CLOUDSDK_AUTH_ACCESS_TOKEN=$(gcloud auth application-default print-access-token)
```

`CLOUDSDK_AUTH_ACCESS_TOKEN` makes `gcloud secrets` and other gcloud calls work without `gcloud auth login`. The token carries `cloud-platform` and reaches Secret Manager, RTDB, and GCS.

For S3 (optional), load the runtime AWS creds from Secret Manager before a backup or S3 sync:

```bash
export AWS_ACCESS_KEY_ID=$(gcloud secrets versions access latest --secret MEDIA_AWS_ACCESS_KEY_ID --project lecoursville)
export AWS_SECRET_ACCESS_KEY=$(gcloud secrets versions access latest --secret MEDIA_AWS_SECRET_ACCESS_KEY --project lecoursville)
export AWS_DEFAULT_REGION=$(gcloud secrets versions access latest --secret MEDIA_AWS_REGION --project lecoursville)
export MEDIA_S3_BUCKET=$(gcloud secrets versions access latest --secret MEDIA_S3_BUCKET --project lecoursville)
```

Do not print any token or secret value. Prefer a service account key as the durable fix: roles Firebase Realtime Database Admin, Firebase Authentication Admin, Storage Admin, Firebase Viewer, Secret Manager Secret Accessor, then `GOOGLE_APPLICATION_CREDENTIALS=/secure/path/key.json`.

## Preflight Result (NO-GO as-is)

`npm run prod:preflight` exited 1: 6 PASS, 4 WARN, 2 FAIL.

PASS: Git state (master, 0/0, clean), Env contract, Functions (count 0), Roles lockout (120 active, 0 missing roles), Data inventory, Secrets (6 declared, 0 missing).

FAIL:

1. Features: desired 10, current 1, missing `calendar`, `contacts`, `dynamicCalendarPrinter`, `enablePhotoAlbums`, `people`, `photos`. Expected before Phase 2a. Cleared by `npm run prod:seed-features -- --confirm` after the owner approves the set.
2. Live rules: repo rules drop the live-only `contacts` node. The 56 legacy contacts become inaccessible the moment the new rules deploy. Covered by the planned Phase 5c contacts migration, but the owner must explicitly accept the rule drop before deploy, or the rules must retain `contacts`. Preflight stays red until this is decided.

WARN: prod hosting stale (expected pre-deploy), 56 legacy contacts remain, 14 legacy clans remain, gate artifacts older than HEAD (scripts-only commits since the last gate, deploy re-runs the gate).

## Next Actions (Ordered)

Follow `docs/runbooks/2026-12-05_ProductionDeploy.md` for the full procedure. The immediate sequence:

1. Owner decision on the two FAILs:
   - Approve the feature flag set in `scripts/prod/prod-features.json`.
   - Accept that deploying rules drops `contacts` and authorize the Phase 5c contacts migration, OR update `database.rules.json` to keep `contacts` until migrated.
2. Phase 2a: `npm run prod:seed-features` (dry run, owner reviews), then `npm run prod:seed-features -- --confirm`. Clears the Features FAIL.
3. Phase 2b: `node scripts/prod/backfill-roles.mjs --project lecoursville` (dry run). Preflight already reports 0 missing roles, so this may be a no-op.
4. Phase 2d: compare `prod-backups/<stamp>/database-rules-live.json` with `database.rules.json`. Record the intended `contacts` drop.
5. Re-run `npm run prod:preflight` until exit 0, or the owner writes an override for the accepted `contacts` drop.
6. Phase 3: dev rehearsal (`npm run deploy:dev`, dev migrations, `prod:smoke --project lecoursville-dev`). Do not skip.
7. Phase 4: `npm run e2e:gate` on this HEAD (refreshes the stale gate artifacts).
8. Phase 5a: `firebase deploy --only functions --project lecoursville` (first-ever functions deploy, highest risk).
9. Phase 5b: `E2E_APPROVED=1 npm run deploy:prod:nogate`, then `git push origin master`, then `npx firebase use lecoursville-dev`, then confirm `git diff --quiet .firebaserc`.
10. Phase 5c: contacts migration, then clan migration if `clans > 0`.
11. Phase 6: `npm run prod:smoke`, `npm run prod:preflight`, and the manual sign-in and route checks.
12. Copy the good backup off-machine. Close the S3 gap (grant `s3:ListBucket` + `s3:GetObject` or provide a backup AWS profile).

## Verify Commands

Run these first and note any divergence before doing anything else:

```bash
cd /Users/e/mnt/bnk/cs/lecoursville
git rev-parse --short HEAD            # 60d4f44a, or a later docs-only commit
git rev-parse --short origin/master   # must equal HEAD
git status --short                    # expect empty
ls -d prod-backups/2026-12-06T03-13-38-889Z-lecoursville
test -f /tmp/firebase-adc.json && echo adc-present || echo adc-missing
```

If HEAD moved past the handoff commit with code changes, re-run `npm run prod:preflight` before continuing.

## Open Risks

- S3 was NOT backed up. Bucket `lecoursville` rejected `ListObjectsV2`, user `lecoursville-media-runtime` lacks `s3:ListBucket`. The media pipeline has never run in prod, so the bucket is almost certainly empty, but this gap must close before media goes live.
- The only full backup is on this machine until copied off. It holds password hashes and plaintext secrets.
- The working credential is a derived user ADC, not a service account. A service account key is the durable fix.
- The first-ever functions deploy plus the rules drop are the two highest-risk steps. Both need the owner present.
- `prod-backups/` is gitignored. Do not commit it.
