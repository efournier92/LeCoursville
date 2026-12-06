# Production Readiness Verification Handoff

Date: 2026-12-05. Topic: 12-hour verification before the first production deploy since 2026-06-01.

Repo: `/Users/e/mnt/bnk/cs/lecoursville`. Branch: `2026-12-05_Polishes` at `b45ffc9f`, one commit ahead of `origin/master` (`e7964e07`). The working tree is dirty with the auth-race fix, e2e hardening, and the readiness artifacts.

## Objective

Spend up to 12 hours proving the repo, data, configuration, and rollback path are ready for the production deploy described in `docs/runbooks/2026-12-05_ProductionDeploy.md`. Produce a signed readiness report with a go or no-go. Do not run the production deploy. Do not run destructive migrations against production.

This is a large release. Production is the 2026-06-01 build. `master` is 150 commits and 844 files ahead. Production has no deployed functions and only `chat` in RTDB `features` (D-20261205-01, D-20261205-02). Treat every assumption as unverified until checked.

## Immediate Pre-Deploy Steps (Do First, With Owner Approval)

1. Review the dirty tree. Batch the auth-race fix with its unit spec, the e2e regression, and the four e2e hardening edits as one logical commit.
2. Commit the readiness artifacts as a second commit: the runbook, this handoff, `scripts/prod/*`, the `package.json` aliases, `.gitignore`, and the discovery entries.
3. Push `2026-12-05_Polishes` and open a PR to `master`. It already carries `b45ffc9f Fix People Tree Generation Indentation`.
4. Merge the PR, then `git switch master && git pull --ff-only` and confirm the tree is clean and synced.
5. On `master`, run `npm run check` and `npm run e2e:gate`. If WebKit flakes, record the per-spec isolation evidence. Do not merge or deploy over an unrecorded red gate.
6. Then start the 12-hour verification below.

Do not deploy to production from the feature branch. Production deploys require a clean `master` at a recorded commit.

## Starting State

- Branch `2026-12-05_Polishes` is `origin/master` plus one local commit `b45ffc9f Fix People Tree Generation Indentation`. It is one commit ahead of `origin/master` and has nothing new from origin.
- Uncommitted on the branch: the auth guard reload fix and its unit spec, the e2e regression and four e2e hardening edits, and the readiness artifacts (`docs/runbooks/2026-12-05_ProductionDeploy.md`, this handoff, `scripts/prod/*`, `package.json` aliases, `.gitignore`, `docs/discovery/DISCOVERY.md`).
- Production hosting is the 2026-06-01 build (`main.eead6797788cff8c.js`). Production functions: none. Production `features`: `{"chat":{"enabled":false}}`. Last tag: `26.06.01`.
- Dev is on the current release and has the full function set and seeded flags.
- `.gate-results/chromium.json` is fresh at 617 expected and 0 unexpected. `.gate-results/webkit.json` and `firefox.json` are stale from 2026-12-04 (613 expected). The gate only records a browser stage on success, so a red WebKit run leaves the old green file in place.
- The auth guard reload race is fixed. Chromium is green. Firefox is green from 2026-12-04. WebKit still shows 2 to 4 unrelated micro-flakes per run, each passing in isolation.

## Key Decisions

- Production is scoped as a first-time backend launch, not a feature deploy. Feature flags must be seeded and existing accounts must keep `roles/user`, or the new build hides features or locks users out (D-20261205-01).
- The repo rules replace console-managed production rules. The rollback baseline is the live export from `prod:backup`, not `database-rules/2026-10-04/before.json`, which is not strict JSON (D-20261205-03, D-20261205-04).
- Backups are taken with `prod:backup` and proven with `prod:restore` against the emulator before any destructive step.
- The production deploy uses the existing `scripts/deploy.sh`. Functions are deployed once in isolation first, then the scripted deploy runs with a recorded green gate.

## Human Gates (Blocking, cannot be self-approved)

- H1. Admin SDK credentials on this host. `gcloud` is absent and the tools use `firebase-admin`. Install gcloud and run `gcloud auth application-default login`, or set `GOOGLE_APPLICATION_CREDENTIALS` to a service account key. Without this, `prod:backup`, `prod:preflight`, `prod:seed-features`, and `prod:backfill-roles` cannot read production.
- H2. Blaze plan and billing active.
- H3. RTDB automated backups or PITR enabled.
- H4. Storage bucket versioning enabled.
- H5. Live Storage rules exported to `prod-backups/<stamp>/storage-rules-live.rules`.
- H6. Production feature set approved.
- H7. Roles backfill scope approved.
- H8. Production secrets present: `RESEND_API_KEY`, `MEDIA_AWS_ACCESS_KEY_ID`, `MEDIA_AWS_SECRET_ACCESS_KEY`.
- H9. Migration window and deletions approved.
- H10. Media bucket policy and CORS confirmed.
- H11. Owner present for deploy sign-off.
- H12. Backups copied off-machine.
- H13. Email enumeration protection re-enabled after verification.

Ask the owner for H1 first. Stop and return `NEED-INPUT: H1` if credentials are unavailable.

## 12-Hour Plan

### Hour 0:00 to 0:30 - Read and verify starting state

- Read this file, `docs/runbooks/2026-12-05_ProductionDeploy.md`, and discovery entries `D-20261205-01` through `D-20261205-06`.
- Verify the tree and HEAD.
- Confirm the Immediate Pre-Deploy Steps are complete and the tree is clean on `master`. If not, finish them first and re-run this hour.
- Done when `git status` is clean and `HEAD` matches the intended release.

```bash
git status
git log --oneline -1
git rev-parse --short HEAD
git rev-list --left-right --count origin/master...HEAD
```

### Hour 0:30 to 1:00 - Access and tooling

- Confirm H1. Confirm `firebase login:list` shows the owner account.
- Confirm `firebase functions:list --project lecoursville` runs.
- Confirm the automation help output.
- Done when credentials and CLI access work, or the run is blocked on H1.

```bash
npx firebase login:list
npx firebase functions:list --project lecoursville
npm run prod:backup -- --help
npm run prod:preflight -- --help
```

### Hour 1:00 to 2:30 - Backup and restore rehearsal

- Run H2, H3, H4, H5 to completion.
- Run the backup. Confirm every expected file and its sha256.
- Copy the backup off-machine (H12).
- Restore into the emulator and compare node counts.
- Done when the restore reproduces the export and the off-machine copy exists.

```bash
npm run prod:backup
firebase emulators:start --only database --project lecoursville-dev
npm run prod:restore -- --backup prod-backups/<stamp> --confirm
```

Expected backup files: `rtdb.json`, `auth-users-full.json`, `auth-users-roster.json`, `storage/` and `storage-manifest.json`, `database-rules-live.json`, `storage-rules-live.rules`, `config/`, `hosting-releases.txt`, `functions-list.txt`, `secrets-manifest.json`, `manifest.json`, and `status.json` (plus `s3/` when AWS is configured). See `scripts/prod/README.md` for the full artifact and restore reference.

### Hour 2:30 to 4:00 - Configuration parity

- Run the preflight. Treat every FAIL as a task and every WARN as a written decision.
- Review the roles lockout list. Identify household accounts that must keep access and intentionally pending accounts that must not.
- Review the feature set in `scripts/prod/prod-features.json` against the dev set.
- Check secrets. Explains each MISSING secret and who provides it.
- Diff live rules against `database.rules.json`. Confirm no live-only node is dropped.
- Confirm the live Storage rules export exists.
- Done when the preflight output is understood and the human gates H6, H7, H8 are answered.

```bash
npm run prod:preflight
node scripts/prod/backfill-roles.mjs --project lecoursville
```

### Hour 4:00 to 6:00 - Dev rehearsal

- Deploy the release to dev if dev is behind `master`.
- Run the contacts migration on dev and confirm the no-op second run.
- Run the roles backfill on dev and confirm every account has `roles/user`.
- Seed features on dev and confirm the intended flags.
- Run the dev smoke.
- Done when dev mirrors the intended production state and the smoke is green.

```bash
npm run deploy:dev
npm run migrate:drop-contacts -- --project lecoursville-dev
npm run migrate:drop-contacts -- --project lecoursville-dev --confirm --acknowledge-people-source
npm run migrate:drop-contacts -- --project lecoursville-dev
node scripts/prod/backfill-roles.mjs --project lecoursville-dev --missing --confirm
npm run prod:seed-features -- --project lecoursville-dev --confirm
npm run prod:smoke -- --project lecoursville-dev --url https://lecoursville-dev.web.app
```

### Hour 6:00 to 8:00 - Gate stabilization and build

- Re-run the full gate. If WebKit flakes on an unrelated spec, confirm the flake in isolation and re-run the gate.
- If the gate cannot go green, write the exact failing set and request an owner decision. Do not silently override for production.
- Confirm the production bundle identity and the expected version and tag.
- Done when the gate is green or the owner signs a written override, and the build validates.

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
npm run e2e:gate
npm run check
```

### Hour 8:00 to 9:30 - Rollback rehearsal

- Rehearse a hosting rollback on a preview channel, not on the live site.
- Rehearse a rules rollback by deploying the live snapshot to dev.
- Rehearse a feature rollback from a `features-before-seed` snapshot on dev.
- Confirm the data restore path from Hour 1.
- Done when each rollback command has been run in a non-production target or is documented with a blocked reason.

```bash
bash scripts/prod/rollback.sh all
bash scripts/prod/rollback.sh hosting
bash scripts/prod/rollback.sh rules prod-backups/<stamp>/database-rules-live.json --project lecoursville-dev
```

### Hour 9:30 to 11:00 - Final preflight and readiness report

- Re-run the preflight on production. Every FAIL must be resolved or explicitly waived by the owner.
- Write a readiness report: state per check, open risks, rollback readiness, and a go or no-go recommendation.
- Done when the report exists and the owner has it.

```bash
npm run prod:preflight
npm run prod:backup
```

### Hour 11:00 to 12:00 - Owner review and buffer

- Walk the owner through the report, the human gates, and the deploy runbook.
- Confirm the deploy window and the on-call owner.
- Done when the owner signs go or no-go in the runbook.

## What Not To Do

- Do not deploy to production during verification.
- Do not run `migrate:drop-contacts --confirm` or `clan-to-family --delete-legacy` against production.
- Do not run `seed:dev` against production.
- Do not change Firebase console settings except H3, H4, H5, and H13 with owner approval.
- Do not commit a service account key.
- Do not skip a gate that was not run.
- Do not push to `master` without the owner.

## Open Risks

- Admin SDK credentials are absent on this host (D-20261205-06). This blocks the backup and the roles audit.
- Production has no functions and only `chat` as a feature (D-20261205-01). The first deploy is a backend launch, not a UI refresh.
- Production rules are console-managed and the June tag had no rules file (D-20261205-03). The live export is the only true rollback baseline.
- `database-rules/2026-10-04/before.json` is not strict JSON (D-20261205-04).
- `firebase use lecoursville` rewrites `.firebaserc` (D-20261205-05).
- The auth guard now waits for `authResolved$`, which removed the hard-reload sign-in bounces. Residual WebKit flakes are unrelated micro-timing and sub-pixel layout, and each passes in isolation. Record the per-spec isolation evidence before any `E2E_FORCE` decision.
- A stale `seed.mjs` or Playwright process can rewrite dist fixtures and reset the emulator mid-gate, causing mass media ENOENT. Check `pgrep -fl 'playwright|seed.mjs'` before diagnosing a bad browser stage.
- The production bundle identity was verified locally: `lecoursville.firebaseapp.com` and `lecoursville.firebaseio.com` are present, no dev refs, version `26.12.4`.
- The discovery file is over its 8 KB cap. Archive the oldest entries as a separate cleanup, not during the deploy.
- The auth fix, e2e hardening, and readiness artifacts are uncommitted on `2026-12-05_Polishes`. Commit and merge them before the deploy so the release tag includes the fix and the plan.
- `.gate-results/webkit.json` and `firefox.json` are stale and only record successful stages. Do not read them as a current green gate.

## Verify Commands

Run these first in the new session and note any divergence before proceeding.

```bash
git branch --show-current
git status
git log --oneline -1
git rev-list --left-right --count origin/master...HEAD
npx firebase functions:list --project lecoursville
curl -sSI https://lecoursville.com/ | grep -i last-modified
curl -s https://lecoursville.firebaseio.com/features.json
npm run prod:preflight
```

## References

- Deploy runbook: `docs/runbooks/2026-12-05_ProductionDeploy.md`
- Production tools: `scripts/prod/README.md`, `scripts/prod/*`
- Prior prod checklist: `docs/runbooks/2026-11-09_NextProdDeployChecklist.md`
- Contacts migration: `docs/runbooks/2026-11-08_LegacyContactRetirementRunbook.md`
- Prod login incident: `docs/incidents/2026-10-31_Prod_Login_Broken.md`
- Email setup: `docs/2026-10-25_LeCoursville_Email_Configuration.md`
- Rules history: `database-rules/README.md`
- Discovery: `docs/discovery/DISCOVERY.md` entries `D-20261205-01` through `D-20261205-06`
