# Admin Analytics User Activity Drilldown Handoff

Date: 2026-12-31 (UTC). Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `main` at `a1c55c0b`, dirty working tree. Package version `26.12.30`. Owner directed this follow-up session to cut a branch if necessary, autoship to `main`, run e2e, and deploy.

## Goal

Commit and autoship the completed admin user-activity drilldown to `main`, run the full e2e gate on the exact `main` HEAD, deploy Dev then Prod, verify live sites, and record the outcome.

## Current State

Done:

- Redteam converged. Ledger `docs/critique/2026-12-31_AdminUserActivityDrilldown.md` has findings `C-20261231-01` through `C-20261231-25`, all addressed or rejected, 0 open, referee CONVERGED.
- Owner decisions: new server-only append-only `userActivity/{uid}/{day}` log, uid-only join, super-only read, browser-local day windows, in-analytics picker plus deep link, forward-only, raw IP and user agent super-only. Owner decision C-21 excluded messages and settings from v1.
- Server implementation: `functions/src/user-activity.ts`, `functions/src/admin-user-activity.ts`, `functions/src/admin-user-activity.spec.ts`, writers in `audit-login.ts`, `helpers.ts`, `change-user-role.ts`, `delete-user.ts`, `approve-user-upload.ts`, `finalize-media-upload.ts`, `update-media-metadata.ts`, `delete-media.ts`, `data-request-created.ts`, exports in `index.ts`.
- Client implementation: `src/app/services/cloud-functions.service.ts`, `src/app/components/admin-analytics/admin-analytics.component.ts`, `.html`, `.scss`, `.spec.ts`.
- Rules and seed: `database.rules.json` `userActivity` block, `scripts/e2e/seed.mjs` fixtures for two users, two days, empty `2026-12-22`, timezone edge at `2026-12-21T02:30Z`.
- E2E: new `e2e/specs/admin-user-activity.spec.ts`, additions in `e2e/specs/rules.spec.ts` and `e2e/specs/security.spec.ts`.
- Docs: ledger, discovery entries `D-20261231-01` through `D-20261231-05`, archived `D-20261222-01` through `D-20261222-04`, this handoff.
- Verification passed on the dirty tree: `npm run check` 135 files and 1229 tests, functions 36 files and 409 tests, focused e2e 39 passed, all full-gate sections green (theme, PII, hosting 2, prod storage rules 11, rules 35, chromium 766, webkit 766, firefox 766).

Not done:

- No commit, push, or deploy.
- One-shot `npm run e2e:gate` hit a 20-minute tool timeout during webkit with no failure. Webkit and firefox reruns exited 0.

Current git state:

- Branch `main` at `a1c55c0b`, equal to `origin/main`.
- Modified: `database.rules.json`, `docs/discovery/DISCOVERY.md`, `docs/handoffs/2026-12-31_AdminAnalyticsUserActivityDrilldown.md`, `e2e/specs/rules.spec.ts`, `e2e/specs/security.spec.ts`, 10 `functions/src/*.ts` files, `scripts/e2e/seed.mjs`, `src/app/services/cloud-functions.service.ts`, and 4 `admin-analytics.component.*` files.
- Untracked: `docs/critique/2026-12-31_AdminUserActivityDrilldown.md`, 4 `docs/discovery/archive/D-20261222-0*.md`, `e2e/specs/admin-user-activity.spec.ts`, `functions/src/admin-user-activity.spec.ts`, `functions/src/admin-user-activity.ts`, `functions/src/user-activity.ts`.
- `package.json` version is `26.12.30`. Tag `26.12.30` exists at `0ea4c8aa`. Tag `26.12.31` does not exist.

## Key Decisions And Constraints

- Owner cue for this follow-up is the explicit autoship and deploy instruction. Run `ship-changes` in `autoship` mode. Cut a branch if the skill or PR flow needs one, for example `admin-user-activity-2026-12-31`. Production deploy requires `main` (`scripts/deploy.sh:126-134`).
- Push transport: SSH publickey failed in this shell on 2026-12-30. Prepend `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=url.https://github.com/.insteadOf GIT_CONFIG_VALUE_0=git@github.com:` to git network commands. `gh` is authenticated as `efournier92`.
- Never deploy from a dirty tree (`D-20261222-12`). Commit and push everything first. Stage untracked files explicitly, never `git add -A`.
- Full gate on the exact `main` HEAD before deploy. Never lower the gate and never set `E2E_FORCE=1` over a red gate. `E2E_APPROVED=1` is authorized for non-interactive sign-off on a green gate. `SKIP_GATE=1` is allowed only after a fresh green gate on the exact same HEAD.
- `deploy:dev` bumps `package.json` to the date-based version from `scripts/deploy.sh:98-124`, expected `26.12.31` on 2026-12-31, and commits `Release 26.12.31` on `main`. Prod must gate that release commit. `deploy.sh` pushes only the tag, so push `main` yourself after the release commit and after docs commits.
- Deploy Dev before Prod. Prod deploy leaves the Firebase CLI default on `lecoursville`. Restore `lecoursville-dev` and confirm `.firebaserc` is clean.
- Prod preflight, backup, and smoke need Admin SDK ADC at `/tmp/firebase-adc.json` (mode 600, outside the repo). Export `GOOGLE_APPLICATION_CREDENTIALS=/tmp/firebase-adc.json` and `CLOUDSDK_AUTH_ACCESS_TOKEN=$(gcloud auth application-default print-access-token)`. Derivation recipe lives in `docs/handoffs/2026-12-05_ProductionDeployNextSteps.md:33-52`. Never write credentials into the repo. Stop for an owner decision if ADC is missing.

## Next Actions

1. Run the Verify Commands and report any divergence before proceeding.
2. Autoship the full working tree to `main`.
   - Load the `ship-changes` skill and run autoship mode on `/private/mnt/bnk/cs/lecoursville`.
   - Cut a branch if the skill or PR flow needs one, else commit directly on `main`. Chunk by intent: critique ledger, discovery plus archive plus handoff, rules plus seed, functions server plus tests, client UI plus tests, e2e specs.
   - Merge or fast-forward to `main`, delete any temporary branch, and confirm `git status --porcelain` is empty and `main` equals `origin/main`.
3. Run the full gate on the exact `main` HEAD.

```bash
cd /private/mnt/bnk/cs/lecoursville
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export PATH=/opt/homebrew/opt/openjdk@21/bin:$PATH
npm run e2e:gate
```

   Budget about 50 minutes. Run with a 60-minute timeout so the script completes in one call. Expect theme check, PII canary, hosting stage 2, client unit 135 files and 1229 tests, functions build plus 36 files and 409 tests, prod storage rules 11, rules 35, and chromium, webkit, firefox 766 each. Fix real failures, commit to `main` or the branch, push, and re-gate.
4. Deploy Dev from clean `main` with a fresh green gate on the exact same HEAD.

```bash
cd /private/mnt/bnk/cs/lecoursville
E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev
git push origin main
npm run prod:smoke -- --project lecoursville-dev --url https://lecoursville-dev.web.app
```

   Expect a `Release 26.12.31` commit on `main`, bundle identity OK, and green dev smoke.
5. Prepare ADC and run prod preflight plus backup before any prod write.

```bash
cd /private/mnt/bnk/cs/lecoursville
test -f /tmp/firebase-adc.json && echo adc-present || echo adc-missing
export GOOGLE_APPLICATION_CREDENTIALS=/tmp/firebase-adc.json
export CLOUDSDK_AUTH_ACCESS_TOKEN=$(gcloud auth application-default print-access-token)
npm run prod:preflight
npm run prod:backup
```

   Read every FAIL and WARN. Record the backup path. Do not write data unless preflight requires an approved idempotent step. If ADC is missing, stop for an explicit owner decision before skipping preflight or backup.
6. Deploy Prod from the release HEAD created by Dev deploy.

```bash
cd /private/mnt/bnk/cs/lecoursville
E2E_APPROVED=1 npm run deploy:prod
```

   This gates the release HEAD. Use `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:prod` only after a fresh green gate on that exact release HEAD. Expect tag `26.12.31` pushed.
7. Run post-deploy verification.

```bash
cd /private/mnt/bnk/cs/lecoursville
git push origin main
npm run prod:smoke
npm run prod:preflight
npx firebase use lecoursville-dev
git diff --quiet .firebaserc && echo "firebaserc clean"
curl -sI https://lecoursville.com/
curl -sI https://lecoursville.com/signin
git status --porcelain
git log --oneline -5
git tag --points-at HEAD
```

   Expect green prod smoke, both sites reachable, clean tree, `origin/main` matching, and the release tag on HEAD. Spot-check `/admin/analytics` user activity as the super admin.
8. Record the outcome.
   - Write `docs/handoffs/2026-12-31_AdminAnalyticsUserActivityDrilldownOutcome.md` or append an outcome section to this handoff with gate counts, release commit, tag, dev and prod results, smoke results, and backup path.
   - Add a deploy log row to `docs/runbooks/2026-12-05_ProductionDeploy.md`.
   - Add a discovery entry only if it carries durable value. Keep `docs/discovery/DISCOVERY.md` under 8 KB and archive an old line first when needed.
   - Commit docs, push `main`, and confirm `git status --porcelain` is empty.

## Verify Commands

Run from `/private/mnt/bnk/cs/lecoursville`:

```bash
git branch --show-current                      # main
git status --porcelain                         # dirty paths listed above
git rev-parse --short HEAD                     # a1c55c0b
git rev-parse --short origin/main              # a1c55c0b
node -p "require('./package.json').version"    # 26.12.30
git tag --list '26.12.31'                      # empty
node --test scripts/hosting/stage.test.mjs     # 2 passed
npm run check                                  # PASSED, 135 files, 1229 tests
test -f /tmp/firebase-adc.json && echo adc-present || echo adc-missing
gh auth status
firebase projects:list
```

## Open Risks And Blockers

- The one-shot full gate hit a 20-minute tool timeout during webkit in this session. Every section passed when run. Use a 60-minute timeout for the next full run.
- ADC presence at `/tmp/firebase-adc.json` is unknown at handoff. Prod preflight, backup, and smoke fail without it. Do not skip them without an explicit owner decision.
- `package.json` and tag `26.12.30` already exist. `deploy:dev` will bump to `26.12.31` on 2026-12-31. Follow the date-based version from `scripts/deploy.sh:98-124` if the date rolls.
- `deploy:dev` creates the `Release` commit on `main`. Prod must gate and deploy that commit, and `main` must be pushed after it.
- `docs/discovery/DISCOVERY.md` is 8148 bytes against the 8192 byte cap. Archive an old line before adding entries.
- The skills reference `scripts/check_critique.py` and `scripts/check_discovery.py`, which are absent from this repo and the plugin config. Ledger and discovery were validated manually and markdown lint is clean.
- Leave the three stale linked worktrees from 2026-12-17 untouched.

## Related Docs And Discovery

- `docs/critique/2026-12-31_AdminUserActivityDrilldown.md`
- `docs/discovery/DISCOVERY.md` entries `D-20261231-01` through `D-20261231-05`, and `D-20261222-12`
- `docs/handoffs/2026-12-30_LandingSeoAutoshipDeploy.md`
- `docs/handoffs/2026-12-05_ProductionDeployNextSteps.md`
- `docs/runbooks/2026-12-05_ProductionDeploy.md`
- `docs/design/ADMIN_SURFACES.md`
- `docs/testing/TEST_POLICY.md`
- `scripts/deploy.sh:98-124`
