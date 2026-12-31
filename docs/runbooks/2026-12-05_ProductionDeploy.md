# Production Deploy Runbook

Date: 2026-12-05. Target project: `lecoursville`. Prepared from `master` at `e7964e07`.

This is a major release, not a feature deploy. Production was last deployed on 2026-06-01 (tag `26.06.01`). Since then `master` carries 150 commits and 844 changed files. Production currently has no deployed Cloud Functions, only one RTDB feature flag, and console-managed database rules. Read this whole document before running anything.

## Ground Rules

- A human owns the release. An agent may prepare, verify, and rehearse, but does not run the production deploy or any destructive migration without explicit approval.
- Back up before any destructive step. No backup, no delete.
- Dev before prod for rules, functions, migrations, feature flags, and smoke tests.
- Never run `npm run seed:dev` against production.
- Record every command, timestamp, and result in the deploy log at the end of this file.
- One deployer at a time. Do not deploy while another session has the tree open.

## Current Production State (Verified 2026-12-05)

| Surface | State |
|---|---|
| Hosting | 2026-06-01 build, `main.eead6797788cff8c.js`, `https://lecoursville.com` |
| Functions | None deployed (`firebase functions:list --project lecoursville` reports none) |
| RTDB rules | Console-managed. Last known live baseline is the `database-rules/2026-10-04/before.json` export |
| RTDB `features` | `{"chat":{"enabled":false}}` only |
| RTDB `promotedRoute` | `/people` |
| RTDB `promotedRoutePending` | Absent or unreadable |
| Storage | Live rules are open. `storage.rules.prod` has not been applied |
| Auth | Identity Platform, email enumeration protection currently off |
| Last git tag | `26.06.01` (`8c34f3a4`, 2026-06-01) |
| Deploy tooling | `scripts/deploy.sh`, date-based version, builds and validates the bundle, tags on success |

## Critical Risks

1. Feature flags missing. The new bundle shows almost nothing when `features` lacks the expected keys. Prod has only `chat`. Seed flags before the new bundle goes live.
2. Roles lockout. The new rules require `roles/user` on `people`, `families`, `photos`, `messages`, and others. Existing production accounts without that role lose access the moment the rules deploy. Audit and backfill first.
3. First-ever functions deploy. All functions are new in production. Secrets must exist before deploy, and the first deploy enables APIs and can take 15 minutes.
4. Rules change. Production has never taken the repo ruleset. A prod-only node dropped by the repo rules becomes denied with no other trace.
5. Destructive migrations. `contacts` deletion and `clan-to-family --delete-legacy` are irreversible without a backup.
6. Auth transition. The June build used FirebaseUI. The new build uses a native form. Re-enable email enumeration protection only after the new build is verified.
7. Storage rules. Live prod storage is open. The new rules restrict `userUploads` and rely on `approved` claims.
8. Gate stability. The auth guard reload race is fixed, and chromium and firefox are green. WebKit still shows unrelated micro-flakes that change each run and pass in isolation. A green full gate is required before deploy. Do not deploy over a red gate without a written override from the owner and a per-spec isolation record.
9. Data loss. RTDB is the only surface at real risk. Storage and Auth are not deleted by this deploy. Back up RTDB and prove the export restores.

## Human Actions (Blocking)

The owner must complete these. They are not automatable from the repo.

- H1. Provide Admin SDK credentials on the verification host. The tools use `firebase-admin`. Either install gcloud and run `gcloud auth application-default login`, or create a least-privilege service account key and set `GOOGLE_APPLICATION_CREDENTIALS=/secure/path/key.json`. Do not commit the key. Required access: Firebase Realtime Database Admin, Firebase Authentication Admin, Storage Admin, and Firebase Viewer. Write tools also need RTDB write.
- H2. Confirm the Firebase project is on the Blaze plan with billing active.
- H3. Enable RTDB automated backups or point-in-time recovery in the Firebase console for `lecoursville`, and record the retention window.
- H4. Enable object versioning on the `lecoursville.appspot.com` Storage bucket, or approve the manifest-only storage backup.
- H5. Export the live Storage rules from the Firebase console to `prod-backups/<stamp>/storage-rules-live.rules` before deploy. The API cannot fetch them reliably.
- H6. Approve the production feature flag set in `scripts/prod/prod-features.json`.
- H7. Review the roles-lockout list from `npm run prod:preflight` and approve the backfill scope.
- H8. Create or confirm the production secrets: `RESEND_API_KEY`, `MEDIA_AWS_ACCESS_KEY_ID`, `MEDIA_AWS_SECRET_ACCESS_KEY`. Set them with `firebase functions:secrets:set <NAME> --project lecoursville`. Do not create `GA_PROPERTY_ID` or `GA_SA_JSON` secrets. Analytics uses Application Default Credentials from the Cloud Functions runtime service account, so no JSON key is stored.
- H9. Approve the migration window and the destructive deletions (`contacts`, optional `clans`).
- H10. Confirm the media bucket policy and CORS for `assets.lecoursville.com`.
- H11. Be present for the deploy sign-off and the post-deploy sign-in check.
- H12. Copy the backup directory off this machine to durable storage.
- H13. Re-enable email enumeration protection after the new build is verified.

### H8 Analytics Setup

The GA4 numeric property ID goes in `functions/.env.lecoursville` as `GA_PROPERTY_ID=...`. The Cloud Functions runtime service account is added as a Viewer on that GA4 property. No GA secret and no service account JSON key are used.

The current prod analytics page shows the sample-data fixture because `GA_PROPERTY_ID` is empty in `functions/.env.lecoursville` and the `GA_PROPERTY_ID` and `GA_SA_JSON` secrets never existed in Secret Manager.

1. Open GA4 Admin, then Property details for measurement ID `G-YKYMWPP7Y3`, and copy the numeric property ID.
2. Grant Viewer on that property to the runtime service account. The default v2 compute service account is `<project-number>-compute@developer.gserviceaccount.com` with project number `346526681784`. Verify the actual service account on the Cloud Functions details page.
3. Set `GA_PROPERTY_ID=<numeric id>` in `functions/.env.lecoursville`.
4. Redeploy functions with `firebase deploy --only functions --project lecoursville`.
5. Open the admin Analytics page and confirm the source reads Google Analytics.

GA4 Data API reports end yesterday and can lag up to 48 hours, so the newest days may read zero right after setup.

### H8 Email Origin

`functions/.env.lecoursville` pins `APP_BASE_URL=https://lecoursville.com` and `functions/.env.lecoursville-dev` pins `APP_BASE_URL=https://lecoursville-dev.web.app`. Dev alerts are prefixed with `[DEV]` and carry a development banner. A functions redeploy is required for both the email-origin and analytics fixes.

## Automated Tools

All tools print a banner with mode, project, git SHA, and timestamp. Writes require `--confirm`. Project names are allowlisted.

```bash
npm run prod:backup          # READ-ONLY export of RTDB, full auth, Storage and S3 manifests, live rules, config, hosting, functions, secrets
npm run prod:backup -- --include-secrets  # same, plus Secret Manager values (chmod 600)
npm run prod:backup -- --include-media    # same, plus GCS (~3.4 GiB) and S3 (~24.4 GB) object bytes
npm run prod:preflight       # READ-ONLY readiness checklist, non-zero on FAIL
npm run prod:backfill-roles  # WRITE, dry-run by default
npm run prod:seed-features   # WRITE, dry-run by default
npm run prod:smoke           # READ-ONLY post-deploy probes
npm run prod:restore         # restore a backup to the emulator by default
npm run prod:rollback        # guided per-surface rollback
```

## Phase 0 - Baseline and Backup (Read-Only)

Run on a clean `main`.

```bash
git status
git log --oneline -1
git rev-parse --short HEAD
npm run prod:preflight
npm run prod:backup
```

Phase 0 uses the default manifest-only backup for media: it writes `storage-manifest.json` and (when AWS is configured) `s3-manifest.json` without downloading media bytes. That is sufficient for normal hosting, functions, and rules deploys, which do not mutate media bytes. Run `npm run prod:backup -- --include-media` only before an operation that can delete or overwrite objects (migrations, bucket cleanups, upload-path changes, lifecycle or rules work that can affect deletion).

Done when:

- The tree is clean and `HEAD` is the release commit.
- `status.json` shows no FAILED section. Sections may be SKIPPED only with a known reason (for example S3 without AWS credentials, or secrets without `gcloud auth login`).
- The backup directory contains `rtdb.json`, `auth-users-full.json`, `auth-users-roster.json`, `storage-manifest.json`, `database-rules-live.json`, `storage-rules-live.rules`, `config/`, `hosting-releases.txt`, `functions-list.txt`, `secrets-manifest.json`, `manifest.json`, and `status.json` (plus `s3-manifest.json` when AWS is configured, and `storage/`/`s3/` only when media bytes were requested).
- `auth-users-full.json` contains password hashes (check `status.json`, `password-hashes` count).
- Every file has a sha256 in `manifest.json`.
- The backup directory (mode 700) is copied off this machine.

## Phase 1 - Restore Rehearsal

Prove the RTDB export is usable before trusting it.

```bash
firebase emulators:start --only database --project lecoursville-dev
npm run prod:restore -- --backup prod-backups/<stamp> --confirm
```

Done when the emulator holds the expected top-level node counts and `features` matches the export. Stop the emulator afterward.

Auth, Storage, S3, rules, and Secret restore commands are in `scripts/prod/README.md`. Auth import needs the project password-hash parameters from the Firebase console (Authentication, Users, Password hash).

## Phase 2 - Configuration Parity

### 2a. Feature flags

Review the proposed set, then dry-run, then apply.

```bash
cat scripts/prod/prod-features.json
npm run prod:seed-features
npm run prod:seed-features -- --confirm
```

The proposed set enables `calendar`, `contacts`, `dynamicCalendarPrinter`, `enablePhotoAlbums`, `people`, and `photos`, and disables `chat`, `googleSignIn`, `legacyCalendarPdf`, and `songs`. The owner signs off on this list before the confirm run.

### 2b. Roles lockout

```bash
node scripts/prod/backfill-roles.mjs --project lecoursville
```

Review every listed account. Backfill known household accounts. Leave intentionally pending accounts without `roles/user`.

```bash
node scripts/prod/backfill-roles.mjs --project lecoursville --missing --confirm
```

The script snapshots current roles to `prod-backups/roles-before-backfill-<stamp>.json` before writing. It only adds `roles/user`. It never removes a role.

### 2c. Secrets

```bash
for name in RESEND_API_KEY MEDIA_AWS_ACCESS_KEY_ID MEDIA_AWS_SECRET_ACCESS_KEY; do
  firebase functions:secrets:access "$name" --project lecoursville >/dev/null && echo "$name OK" || echo "$name MISSING"
done
```

Any MISSING secret blocks the functions deploy. The preflight check automates this.

### 2d. Rules diff

Compare the live rules captured by `prod:backup` with `database.rules.json`.

- Confirm the repo rules do not drop a live-only node.
- Confirm every intentional narrowing is recorded.
- Confirm the 2026-10-04 baseline and the 2026-11-08 snapshot are both present.

Never deploy `database-rules/2026-10-04/before.json` directly. It is not strict JSON. Use `database-rules-live.json` from the backup for rollback.

## Phase 3 - Dev Rehearsal

Deploy the exact release to dev first.

```bash
npm run deploy:dev
```

Then rehearse the data steps on dev.

```bash
npm run migrate:drop-contacts -- --project lecoursville-dev
npm run migrate:drop-contacts -- --project lecoursville-dev --confirm --acknowledge-people-source
node scripts/prod/backfill-roles.mjs --project lecoursville-dev --missing --confirm
npm run prod:seed-features -- --project lecoursville-dev --confirm
npm run prod:smoke -- --project lecoursville-dev --url https://lecoursville-dev.web.app
```

Done when dev shows the intended features, the intended roles, zero contacts, and a green smoke run. If dev fails, stop. Do not proceed to prod.

## Phase 4 - Gate and Build

The full gate must pass on the exact `main` HEAD. The deploy script also runs the gate unless skipped.

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
npm run e2e:gate
```

If WebKit flakes on unrelated specs, first check for a stale `seed.mjs` or Playwright process, then re-run the failing spec in isolation to confirm the flake, then re-run the gate. Only the owner may authorize a red-gate override, and only with the failure set and its isolation results written down. Local bundle proof without credentials: `npx ng build --configuration=production` then grep the bundle for `lecoursville.firebaseapp.com` and `lecoursville.firebaseio.com` and confirm no `lecoursville-dev` refs.

Build and validate without deploying:

```bash
npx ng build --configuration=production
```

The deploy script rebuilds and runs `validate_bundle_config` before it deploys, so the manual build is a preview only.

Done when the gate is green and the version and tag plan is recorded. The script computes a date-based version, expected `26.12.5`.

## Phase 5 - Production Deploy

Preconditions: H1 through H13 done, Phase 0 through Phase 4 green, clean tree, owner present.

### 5a. First-ever functions deploy (isolated)

Deploy functions before the UI so a functions failure cannot strand the new bundle.

```bash
firebase deploy --only functions --project lecoursville
```

Done when all functions report success and `getPublicAlbum` exists.

### 5b. Hosting, database, storage, version, tag

```bash
E2E_APPROVED=1 npm run deploy:prod:nogate
```

This runs only when the gate has already passed on this HEAD. It bumps the version, commits `Release <version>`, builds, validates the production bundle, deploys hosting, functions, and database, applies `storage.rules.prod`, and creates and pushes the tag.

After it finishes:

```bash
git push origin main
npx firebase use lecoursville-dev
git diff --quiet .firebaserc && echo "firebaserc clean"
```

The deploy script switches the Firebase CLI default to `lecoursville`. Restore it so later dev work uses dev.

### 5c. Migrations

Run only after the new code and rules are live.

```bash
npm run migrate:drop-contacts -- --project lecoursville
npm run migrate:drop-contacts -- --project lecoursville --confirm --acknowledge-people-source
npm run migrate:drop-contacts -- --project lecoursville
```

Then the clan migration, only if `preflight` reported `clans > 0`.

```bash
node scripts/migrations/clan-to-family.mjs --project lecoursville --dry-run
node scripts/migrations/clan-to-family.mjs --project lecoursville --apply
```

Run `--delete-legacy` only with written approval, in the same invocation as a successful apply, and only after the post-checks pass.

## Phase 6 - Post-Deploy Verification

```bash
npm run prod:smoke
npm run prod:preflight
```

Manual checks with the owner:

- Sign in with a known account. The native form asks for a password, not a name.
- Create a new account. It lands pending and cannot read People, Photos, Chat, or Songs.
- Open `/people`, `/photos`, `/calendar`, `/songs`, `/media/video`, and `/admin/support`.
- Open a public slideshow link in a private window. It renders signed out.
- Confirm the footer version matches the git tag.
- Confirm `contacts` is absent and a repeat migration is a no-op.
- Confirm `features` and `promotedRoute` match the approved set.
- Read People, Addresses, Families, and Clans with a brand-new account token. Every request must be denied.

Only after sign-in is verified, re-enable email enumeration protection in the Firebase console and verify sign-in again. Then watch functions logs and hosting errors for 30 minutes.

## Phase 7 - Rollback

Rollback is per surface. Stop as soon as the incident is contained. Do not roll back everything by reflex.

- Hosting: Firebase console, Hosting, Release history, rollback to the 2026-06-01 release. Or run `bash scripts/prod/rollback.sh hosting`.
- Functions: remove the newly created functions with `bash scripts/prod/rollback.sh functions --confirm` and `ROLLBACK_CONFIRM=YES`.
- Database rules: deploy the live snapshot captured by the default `prod:backup` with `bash scripts/prod/rollback.sh rules prod-backups/<stamp>/database-rules-live.json --confirm`. Rules snapshots come from the default manifest-only backup unchanged. Media bytes are not needed.
- Storage rules: deploy the live console export with `bash scripts/prod/rollback.sh storage-rules prod-backups/<stamp>/storage-rules-live.rules --confirm`.
- Feature flags: restore the pre-seed snapshot with `bash scripts/prod/rollback.sh features --confirm`.
- Data: restore from `prod:restore` only as a last resort. Restore targeted nodes, never the whole tree, unless the owner approves a full restore.

Rollback triggers:

- Sign-in fails for multiple known accounts.
- A core route renders blank or denies all data.
- A pending account can read PII.
- A public route exposes non-public data.
- Function errors exceed 5 percent of invocations for 10 minutes.

## Deploy Log

Fill this in as you go.

| Time (UTC) | Step | Command | Result | Commit or Tag |
|---|---|---|---|---|
| 2026-12-23T01:04Z | Dev deploy | `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev` | complete, dev smoke 8/8 | `ff91cd22` Release 26.12.22 |
| 2026-12-23T01:14Z | Prod backup | `npm run prod:backup` | 0 failed, `s3-media` SKIPPED (IAM ListBucket denied) | `2026-12-23T01-04-58-848Z-lecoursville` |
| 2026-12-23T01:58Z | Prod deploy | `E2E_APPROVED=1 npm run deploy:prod` | complete, gate green, prod smoke 8/8, preflight 11 PASS / 2 WARN / 0 FAIL | `ff91cd22` tag `26.12.22` |
| 2026-12-24T17:51Z | Prod preflight | `npm run prod:preflight` | 11 PASS / 2 WARN / 0 FAIL, no flag drift | `b7fda339` |
| 2026-12-24T17:52Z | Dev deploy | `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev` | complete, dev smoke 8/8, `approveUserUpload` live | `6bf35ff3` Release 26.12.24 |
| 2026-12-24T17:54Z | Prod backup attempt | `npm run prod:backup` | timed out in S3 sync, incomplete, not used | `2026-12-24T17-54-03-791Z-lecoursville` |
| 2026-12-24T18:24Z | Prod backup | `npm run prod:backup -- --skip-s3` | 0 failed, `s3-media` SKIPPED (`--skip-s3` disk capacity), manifest complete | `2026-12-24T18-24-51-647Z-lecoursville` |
| 2026-12-24T18:41Z | Gate and prod deploy | `E2E_APPROVED=1 npm run deploy:prod` | gate green, bundle OK, functions/hosting/rules deployed, prod smoke 8/8, preflight 11 PASS / 2 WARN / 0 FAIL | `6bf35ff3` tag `26.12.24` |
| 2026-12-28T22:05Z | Dev deploy | `E2E_APPROVED=1 npm run deploy:dev` | gate green, dev smoke 10/10, landing noindex and robots disallow | `84c6bc0d` Release 26.12.28 |
| 2026-12-28T22:06Z | Prod precheck | `npm run prod:preflight` | blocked: missing ADC; skipped with owner approval | `84c6bc0d` |
| 2026-12-28T23:01Z | Gate and prod deploy | `E2E_APPROVED=1 npm run deploy:prod` | gate green, hosting/database/storage deployed, functions unchanged, prod smoke 10/10 | `84c6bc0d` tag `26.12.28` |
| 2026-12-30T22:45Z | Gate and dev deploy | `npm run e2e:gate` green on `5bd8dc64`, `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev` | gate green, release commit `c789dfcd`, dev smoke 10/10 | `c789dfcd` Release 26.12.30 |
| 2026-12-30T23:33Z | Fix, gate, and dev redeploy | `0ea4c8aa` route header regex, `npm run e2e:gate` green, `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev` | gate green, dev `/` header-free, routes and assets `X-Robots-Tag`, dev smoke 10/10 | `0ea4c8aa` |
| 2026-12-30T23:34Z | Prod preflight and backup | ADC derived, `npm run prod:preflight`, `npm run prod:backup` | 11 PASS / 2 WARN / 0 FAIL, backup 0 failed / 0 skipped | `2026-12-30T23-34-15-917Z-lecoursville` |
| 2026-12-30T23:35Z | Prod deploy | `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:prod` after gate on `0ea4c8aa` | hosting/functions/database/storage deployed, prod smoke 10/10, preflight 11 PASS / 2 WARN / 0 FAIL | `0ea4c8aa` tag `26.12.30` |
| 2026-12-31T04:20Z | Follow-up fix, gate, and redeploy | `f494e33e` restored signed-in `/` redirect, `npm run e2e:gate` green, `deploy:dev` then `deploy:prod` with `SKIP_GATE=1` | gate green, dev and prod smoke 10/10, preflight 11 PASS / 2 WARN / 0 FAIL | `f494e33e`, tag `26.12.30` at `0ea4c8aa` |
| 2026-12-31T17:56Z | Autoship and gate | six commits `44e7c022..1665a82e`, `npm run e2e:gate` | gate green, unit 135/1229, functions 409, playwright 766x3 | `1665a82e` |
| 2026-12-31T18:43Z | Dev deploy | `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev` | complete, release commit `de4dccdc`, bundle OK, dev smoke 10/10 | `de4dccdc` Release 26.12.31 |
| 2026-12-31T18:45Z | Prod preflight and backup | ADC present, `npm run prod:preflight`, `npm run prod:backup` | 9 PASS / 4 WARN / 0 FAIL, backup 0 failed / 0 skipped | `2026-12-31T18-45-31-181Z-lecoursville` |
| 2026-12-31T19:34Z | Gate and prod deploy | `E2E_APPROVED=1 npm run deploy:prod` | gate green, hosting/functions/database/storage deployed, prod smoke 10/10, preflight 11 PASS / 2 WARN / 0 FAIL, tag pushed manually after SSH failure | `de4dccdc` tag `26.12.31` |

## Owner Sign-Off

- Feature flag set approved: preflight passed, no flag drift
- Roles backfill scope approved: none run
- Secrets present: 6 declared, 0 missing
- Migration deletion approved: not granted, 14 legacy clans remain
- Gate result reviewed: E2E_APPROVED=1 on `1665a82e` and `de4dccdc` (766 x 3 browsers, 0 unexpected)
- Deploy approved: E2E_APPROVED=1 (Dev and Prod)
- Post-deploy sign-in verified: pending owner manual check
- Search Console follow-up: pending owner access
