# Production Deploy Safety Tools

These scripts guard the first-ever production deploy.
They are deliberately small and reuse the `firebase-admin` copy already installed under `functions/`.
No root dependency is added.

## Safety model

- `backup.mjs`, `preflight.mjs`, and `smoke.mjs` are read-only.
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
| Snapshot RTDB, auth, storage manifest, and live rules | `npm run prod:backup` |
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

Backups land in `prod-backups/`, which is gitignored.
The manifest records a sha256 and byte size for each exported file.
After a backup, copy the directory off-machine to durable storage.
Live Storage rules cannot be fetched reliably, so the tool writes a `storage-rules-live.HUMAN-CHECK` note instead.

## Preflight checks

The checklist covers git state, the prod environment contract, hosting freshness, deployed functions, feature drift, role lockout risk, data inventory, required secrets, live-vs-repo rules, and gate artifacts.
It also prints the human console checks that cannot be automated.
The exit code is 0 with no FAIL, 1 with any FAIL, and 2 on usage or runtime error.
