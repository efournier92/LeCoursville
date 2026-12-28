# Production Deploy Safety Tools

These scripts guard the first-ever production deploy.
They are deliberately small and reuse the `firebase-admin` copy already installed under `functions/`.
No root dependency is added.

## Safety model

- `backup.mjs`, `preflight.mjs`, and `smoke.mjs` are read-only.
  - `backup.mjs` writes object manifests only by default.
    - Object byte copies (Storage, S3) are opt-in via `--include-media`, `--include-storage`, or `--include-s3`, and are read-only downloads.
  - `--include-secrets` writes secret values to a `chmod 600` subtree.
- `seed-features.mjs` is a dry run unless `--confirm` is passed.
- `backfill-roles.mjs` is a dry run unless `--confirm` is passed, snapshots roles first, and only adds `roles/user`.
- `restore.mjs` defaults to the local emulator and refuses production without both `--allow-prod` and `--confirm`.
- `rollback.sh` is guided by default and runs destructive commands only with `--confirm` plus `ROLLBACK_CONFIRM=YES`.

Every script prints a banner with the mode, project, git SHA, and timestamp.
Every script accepts only the known projects `lecoursville` and `lecoursville-dev`, with aliases.
The Admin SDK tools need Application Default Credentials. Set `GOOGLE_APPLICATION_CREDENTIALS` or run `gcloud auth application-default login` before `backup`, `preflight`, `seed-features`, `backfill-roles`, or `restore`.

## Commands

| Purpose | Command |
|---|---|
| Snapshot every persistent surface (media manifests only) | `npm run prod:backup` |
| Snapshot with secret values | `npm run prod:backup -- --include-secrets` |
| Snapshot and copy all media bytes (GCS ~3.4 GiB, S3 ~24.4 GB) | `npm run prod:backup -- --include-media` |
| Snapshot and copy GCS media bytes only | `npm run prod:backup -- --include-storage` |
| Snapshot and copy S3 media bytes only | `npm run prod:backup -- --include-s3` |
| Rehearse a backup against emulators | `npm run prod:backup -- --project lecoursville-dev --emulator` |
| Read-only go/no-go checklist | `npm run prod:preflight` |
| List or apply the roles backfill | `npm run prod:backfill-roles` |
| Dry-run the proposed feature flags | `npm run prod:seed-features` |
| Apply the proposed feature flags | `npm run prod:seed-features -- --confirm` |
| Post-deploy smoke test | `npm run prod:smoke` |
| Rehearse a restore in the emulator | `npm run prod:restore -- --backup <dir> --confirm` |
| Guided rollback | `npm run prod:rollback -- <hosting\|functions\|rules\|storage-rules\|features\|all>` |

## Feature proposal

`prod-features.json` is the dev-derived proposed production set.
It is self-describing only through this note, so the JSON stays valid.
Boolean keys become `features/<id>/enabled` plus an `updatedAt` timestamp.
`promotedRoute` and `promotedRoutePending` are seeded as plain string nodes.
`seed-features.mjs` writes a `prod-backups/features-before-seed-<stamp>.json` snapshot before any change.

## Backups

Backups land in `prod-backups/`, which is gitignored and written as `chmod 700` because it holds auth password hashes (and secret values when `--include-secrets` is used).
After a backup, copy the directory off-machine to durable storage.
The exit code is 0 when no section FAILED, 1 when any section FAILED (or when `--require-all` and a section was skipped), and 2 on usage error.

Every backup writes `status.json` (OK / SKIPPED / FAILED per section) and `manifest.json` (git SHA, counts, and a sha256 plus byte size for every file).
Artifacts captured:

| Artifact | Section | Source |
|---|---|---|
| `rtdb.json` plus `features`, `promotedRoute`, `promotedRoutePending`, `config` | `rtdb` | RTDB full read |
| `auth-users-full.json` (password hashes, import-ready) | `auth` | `firebase auth:export` |
| `auth-users-roster.json` (hashes, claims, MFA, providers) | `auth` | Admin SDK `listUsers` |
| `storage-manifest.json` (plus `storage/` with `--include-storage`) | `storage` | GCS bucket `${project}.appspot.com` |
| `s3-manifest.json` (plus `s3/` with `--include-s3`) | `s3-media` | AWS S3 `MEDIA_S3_BUCKET` |
| `database-rules-live.json` | `database-rules` | RTDB rules REST |
| `storage-rules-live.json` and `.rules` | `storage-rules` | Firebase Rules API |
| `config/` (firebase.json, .firebaserc, rules, package) | `repo-config` | repo |
| `hosting-releases.json` and `.txt` | `hosting` | Firebase Hosting REST API |
| `functions-list.txt` plus `functions/package*.json` | `functions` | `firebase functions:list` |
| `secrets-manifest.json`, optional `secrets/` | `secrets` | `gcloud secrets` |

Notes:
- The default `storage` and `s3-media` sections list objects and write manifests only.
  They never download media bytes.
  `--include-media` copies both GCS (~3.4 GiB) and S3 (~24.4 GB) bytes.
  `--include-storage` and `--include-s3` copy one side.
  Media byte copies are for operations that can delete or overwrite objects (migrations, bucket cleanups, upload-path changes, lifecycle or rules work), not normal deploys.
- `--skip-storage` and `--skip-s3` skip the whole section, manifest included.
- `firebase auth:export` needs the Firebase CLI login (or ADC) and is the canonical restorable auth artifact.
- `s3-media` needs AWS credentials and the bucket name from the `MEDIA_S3_BUCKET` secret, `MEDIA_S3_BUCKET` env, or `--s3-bucket`.
  The runtime media IAM user is scoped to object operations and lacks `s3:ListBucket`, so the section reports SKIPPED until you grant `s3:ListBucket` + `s3:GetObject` or set `AWS_PROFILE` to a backup role.
- `secrets` metadata needs `gcloud auth login` (or `CLOUDSDK_AUTH_ACCESS_TOKEN`).
  `--include-secrets` writes each value to `secrets/<name>` mode 600.
- Emulator rehearsal (`--emulator`) exercises RTDB, auth roster, Storage manifest, and repo config, and marks the cloud-only sections SKIPPED.

## Restoring a backup

Restore is deliberately explicit. Rehearse against the emulator first.

| Surface | Restore |
|---|---|
| RTDB | `npm run prod:restore -- --backup <dir>` (dry run) then `--confirm`; add `--target lecoursville --allow-prod --confirm` for prod |
| Auth | `firebase auth:import <dir>/auth-users-full.json --project <id> --hash-algo=... [--hash-key ...] [--salt-separator ...] [--rounds ...] [--mem-cost ...]` |
| Storage (GCS) | `gsutil -m rsync -r <dir>/storage gs://${project}.appspot.com` (needs `--include-storage` or `--include-media` backup) |
| S3 media | `aws s3 sync <dir>/s3 s3://<bucket>` (needs `--include-s3` or `--include-media` backup) |
| Database rules | `bash scripts/prod/rollback.sh rules <dir>/database-rules-live.json --project <id> --confirm` |
| Storage rules | `bash scripts/prod/rollback.sh storage-rules <dir>/storage-rules-live.rules --project <id> --confirm` |
| Features | `bash scripts/prod/rollback.sh features <dir>/features.json --project <id> --confirm` |
| Secrets | `gcloud secrets versions add <NAME> --project <id> --data-file=<dir>/secrets/<NAME>` |
| Hosting | console Release history rollback (see `rollback.sh hosting`) |
| Functions | redeploy from the recorded git SHA, or `rollback.sh functions` |

Auth import requires the project password-hash parameters (Algorithm, Rounds, Memory cost, Salt separator, Hash key).
Read them from Firebase console, Authentication, Users, Password hash before running `auth:import`.
Import the whole file the export produced and do not hand-edit it.

## Preflight checks

The checklist covers git state, the prod environment contract, hosting freshness, deployed functions, feature drift, role lockout risk, data inventory, required secrets, live-vs-repo rules, and gate artifacts.
It also prints the human console checks that cannot be automated.
The exit code is 0 with no FAIL, 1 with any FAIL, and 2 on usage or runtime error.
