# Overnight Autoship And Deploy Handoff

Date: 2026-12-23. Repo: `/private/mnt/bnk/cs/lecoursville`.

## Goal

Commit and push every current working-tree change to `main`, run the full e2e gate, deploy to dev then prod, complete post-deploy smoke checks, and update the deploy record. This is an autonomous overnight run. The owner explicitly asked to push everything to main, run e2e, then deploy to dev and prod automatically. The goal is a working deployed site in the morning.

## Current State

Done:

- Admin user-upload Approve CORS fix is implemented and green on the emulator. New callable `approveUserUpload` copies Storage objects server-side and replaces browser `getBlob` in `UserUploadService`. Recorded as `D-20261223-15`.
- `angular.json` initial bundle error budget raised `2.7mb` to `2.8mb` for production and e2e. Recorded as `D-20261223-16`.
- Session checks on the dirty tree passed: `npm --prefix functions test` (403 tests), `npm run check` (1217 tests), and `npm run e2e:fast -- e2e/specs/admin-upload.spec.ts` (2 tests).
- Host tooling: `gh` authenticated as `efournier92`. `firebase projects:list` works and shows `lecoursville` and `lecoursville-dev`. Firebase CLI is 15.18.0. No ADC file exists at `~/.config/gcloud/application_default_credentials.json`.

Current git state:

- Branch `2026-12-13_ProdPolishes` at `f6da713f`, 1 commit ahead of `origin/main` (`31fa0f7d`). Local `main` is at `31fa0f7d`.
- Working tree is dirty with 113 porcelain entries before this handoff file, 99 tracked files changed, 4648 insertions and 2249 deletions.
- All uncommitted changes must ship: admin UI polish, Audio Songs player, shared edit dialogs, Media Explorer rail, pending handoffs and critique docs, new e2e specs, new untracked components, the approve callable, `angular.json`, and `docs/discovery/DISCOVERY.md`.
- Untracked source and docs include `functions/src/approve-user-upload.ts`, `functions/src/approve-user-upload.spec.ts`, `src/app/components/audio-songs/`, `src/app/components/family-edit-dialog/`, `src/app/components/photo-edit-dialog/`, `src/app/components/recipient-edit-dialog/`, `src/app/components/shared/media-filter-row/`, `src/app/models/media/audio-queue-item.ts`, `src/app/styles/media-rail.scss`, `src/app/components/admin-support/admin-support.component.spec.ts`, `e2e/specs/media-audio.spec.ts`, and today's handoffs and critique notes.
- `package.json` version is `26.12.22`. Latest tag is `26.12.22`.
- Prior full-gate artifacts in `.gate-results/` are stale and do not cover this tree.

Not done:

- No commit, push, full gate, deploy, or live smoke for this combined tree.

## Key Decisions And Constraints

- `main` is unprotected. Fast-forwarding `main` and pushing directly is allowed and preferred for this overnight run. Do not open a PR unless a push is rejected.
- Commit all work while on `2026-12-13_ProdPolishes` before switching branches. `docs/specs/2026-12-23_AudioSongsPlayerUx.md` is modified and does not exist on local `main`, so switching first fails. Commit first, then fast-forward `main`, push, and stay on `main`.
- All work is uncommitted by owner direction. Use `ship-changes` in `autoship` mode or logical exact-path commits. Stage untracked files explicitly. Do not use `git add -A` or `git add .` if the git guard blocks it. Never commit credentials.
- Never deploy from a dirty tree (`D-20261222-12`). `scripts/deploy.sh` has no clean-tree check.
- Run the full gate on the exact `main` HEAD before deploy. Never set `E2E_FORCE=1` over a red gate. Never use `SKIP_GATE=1` unless `npm run e2e:gate` just passed on that exact HEAD.
- Non-interactive sign-off uses `E2E_APPROVED=1`.
- Deploy dev before prod. Dev deploy creates a `Release <date>` commit on `main` from the version bump. Push `main` after it. Prod must gate the release HEAD.
- Prod deploy needs a clean `main` tree. `prod:preflight`, `prod:backup`, and `prod:smoke` need Admin SDK ADC. Use the recipe in `docs/handoffs/2026-12-05_ProductionDeployNextSteps.md:33-52`. Export `GOOGLE_APPLICATION_CREDENTIALS` and `CLOUDSDK_AUTH_ACCESS_TOKEN` in the shell only. Never write credentials into the repo.
- Do not run destructive data changes overnight: no `migrate:*`, no `seed:dev`, no dev media cleanup, no secrets console changes, no App Check rollout.
- Feature flag seeding is allowed only if `prod:preflight` reports drift from `scripts/prod/prod-features.json`, only after a successful prod backup, and only as `npm run prod:seed-features -- --confirm` followed by a re-run of preflight.
- Restore the Firebase CLI default project to `lecoursville-dev` after prod deploy and confirm `.firebaserc` is unchanged.
- Commit the updated deploy outcome and runbook log after deploy, then push `main` again.

## Next Actions

1. Run Verify Commands. Report any divergence and stop if the tree state differs materially.
2. Commit and publish the whole tree.
   - Load `ship-changes` and run it in `autoship` mode on `/private/mnt/bnk/cs/lecoursville` with the explicit cue "autoship".
   - It should chunk all dirty and untracked files, including this handoff, into logical commits and push the work to `main`. All of it ships by owner direction.
   - If it only commits or pushes the branch, fast-forward `main` yourself:

```bash
cd /private/mnt/bnk/cs/lecoursville
git switch main
git merge --ff-only 2026-12-13_ProdPolishes
git push origin main
git status --porcelain
git log --oneline -5
```

   Expect a clean tree, `main` at the new commit, and `origin/main` matching.
3. Run the full gate on `main`:

```bash
cd /private/mnt/bnk/cs/lecoursville
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export PATH=/opt/homebrew/opt/openjdk@21/bin:$PATH
npm run e2e:gate
```

   Expect theme check, PII canary, prod storage rules pass, unit tests, functions build and tests, rules, chromium, webkit, and firefox all green. Budget about 45 minutes. If a browser flakes, rerun the failing spec in isolation and note it, then rerun the full gate. If code fails, fix it, commit to the branch, push `main`, and gate again.
4. Prepare Admin SDK credentials for prod tools using the recipe in `docs/handoffs/2026-12-05_ProductionDeployNextSteps.md:33-52`. Export `GOOGLE_APPLICATION_CREDENTIALS` and `CLOUDSDK_AUTH_ACCESS_TOKEN` in the shell.
5. Run prod preflight before any prod write:

```bash
cd /private/mnt/bnk/cs/lecoursville
npm run prod:preflight
```

   Read every FAIL and WARN and record drift. Do not write yet.
6. Deploy dev from clean `main`:

```bash
cd /private/mnt/bnk/cs/lecoursville
E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev
git push origin main
npm run prod:smoke -- --project lecoursville-dev --url https://lecoursville-dev.web.app
firebase functions:list --project lecoursville-dev | grep approveUserUpload
curl -I https://lecoursville-dev.web.app
```

   Expect a `Release <date>` commit on `main`, bundle identity check OK, dev deploy success, and green dev smoke. Expect `approveUserUpload` in the function list.
7. Back up prod and deploy it. HEAD is now the release commit created in step 6.

```bash
cd /private/mnt/bnk/cs/lecoursville
npm run prod:backup
```

   Expect `status.json` with no FAILED section and a manifest. Read every WARN. Record the backup path.

   If step 5 preflight reported feature flag drift, apply the reviewed set and re-run preflight now:

```bash
npm run prod:seed-features -- --confirm
npm run prod:preflight
```

   Then gate and deploy prod in one command so the gate runs on the exact release HEAD and sign-off is automatic:

```bash
E2E_APPROVED=1 npm run deploy:prod
```

   Expect the full gate green, `validate_bundle_config prod` OK, firebase deploy success, and the expected `26.12.x` tag pushed. Do not set `E2E_FORCE=1`. If the gate is red, fix, commit, push `main`, and retry.
8. Run post-deploy verification:

```bash
cd /private/mnt/bnk/cs/lecoursville
npm run prod:smoke
npm run prod:preflight
npx firebase use lecoursville-dev
git diff --quiet .firebaserc
firebase functions:list --project lecoursville | grep approveUserUpload
curl -I https://lecoursville.com
git status --porcelain
git log --oneline -5
git tag --points-at HEAD
```

   Expect green smoke, preflight only known differences, `approveUserUpload` in prod functions, both sites reachable, clean tree, and tag on HEAD. Confirm the live footer version matches the tag.
9. Update records and push:
   - Write `docs/handoffs/2026-12-23_OvernightAutoshipDeployOutcome.md` or update this handoff with deployed versions, gate result, smoke result, backup path, tag, and follow-ups.
   - Add a deploy log entry to `docs/runbooks/2026-12-05_ProductionDeploy.md` with date, commands, and results.
   - Commit the docs, push `main`, and confirm `git status --porcelain` is empty and `origin/main` matches.
10. Report commit SHAs, tag, deploy results, smoke results, backup path, and any unresolved warning. Store nothing sensitive in the report.

## Verify Commands

```bash
cd /private/mnt/bnk/cs/lecoursville
git branch --show-current           # expect 2026-12-13_ProdPolishes before step 2, then main
git log --oneline -1                # expect f6da713f on 2026-12-13_ProdPolishes
git status --porcelain | wc -l      # expect 114 including this handoff
git diff HEAD --shortstat           # expect 99 files changed, 4648 insertions, 2249 deletions
git log --oneline origin/main..HEAD # expect f6da713f only
node -p "require('./package.json').version" # expect 26.12.22
npm run check                       # expect PASSED 134 files, 1217 tests
npm --prefix functions test         # expect 35 files, 403 tests
```

## Open Risks And Blockers

- Full gate has not run on this combined 99-file tree. Reserve time for fix, commit, push, and re-gate inside the overnight window.
- No ADC file exists. Without deriving and exporting ADC, `prod:preflight`, `prod:backup`, and `prod:smoke` fail and prod deploy must not proceed.
- `prod:preflight` may report feature flag, role, or rules drift. Record it. Only idempotent feature seeding after a backup is in scope. Stop before any destructive migration.
- If `deploy:dev` creates a `Release` commit, prod must run against that commit, not the pre-merge HEAD.
- WebKit has a known micro-flake history. Isolate failing specs and rerun the full gate. Do not override a red gate.
- The working tree includes unrelated prior WIP and docs by owner direction. Do not discard or revert anything. All of it ships.
- `docs/discovery/DISCOVERY.md` is near the 8 KB cap. Do not add extra discovery entries without archiving the oldest retained entry first.

## Related Docs And Discovery

- `docs/discovery/DISCOVERY.md` entries `D-20261223-15` for the approve callable CORS fix and `D-20261223-16` for the budget bump
- `docs/handoffs/2026-12-23_AudioSongsPlayerUx.md`
- `docs/handoffs/2026-12-23_NakedActionIconsRedteam.md`
- `docs/handoffs/2026-12-22_ProdPolishedAutoshipDeploy.md`
- `docs/handoffs/2026-12-05_ProductionDeployNextSteps.md`
- `docs/runbooks/2026-12-05_ProductionDeploy.md`
- `docs/handoffs/2026-12-05_WebKitFlakeResolution.md`
