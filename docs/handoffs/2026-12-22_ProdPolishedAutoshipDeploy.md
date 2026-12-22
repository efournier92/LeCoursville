# Prod Polished Autoship And Deploy Handoff

Date: 2026-12-22. Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `main` at `3923e97c`.

## Goal

Cut branch `2026-12-22_ProdPolished` from `main` carrying every uncommitted change in the main worktree, autoship it to `main`, run the full e2e gate, deploy Dev then Prod, and complete the runbook deployment tasks.

## Current State

Done:

- Deploy audit completed 2026-12-22 against the main worktree.
- `npm run check` on the dirty tree passed: 129 test files, 1127 tests (2026-12-22 15:37).
- `npm --prefix functions test` passed: 34 files, 392 tests.
- Rules e2e project passed: 34 expected, 0 unexpected (15:31). The Dec 22 handoffs report focused chromium e2e green for their changes.
- Discovery flushed: `D-20261222-12` added and `D-20261207-01` archived to `docs/discovery/archive/D-20261207-01.md`. `docs/discovery/DISCOVERY.md` is 8112 bytes, 80 under the 8 KB cap.

Not done:

- No branch cut, no commit, no push, no PR, no deploy. The full `npm run e2e:gate` has not run on this tree.

Repo state:

- `main` = `origin/main` = `3923e97c Release 26.12.21`, 0 ahead / 0 behind, tag `26.12.21` pushed, tag `26.12.22` absent.
- `git status --porcelain` has 167 entries after this handoff: 31 staged rename entries, 141 unstaged modified files, untracked sources, docs, discovery archives, and this handoff. `git diff HEAD --shortstat`: 149 files changed, 4764 insertions(+), 2147 deletions(-).
- Untracked source files: `src/app/components/family-trees/family-trees-index.component.{ts,html,scss,spec.ts}`, `src/app/components/shared/person-detail-header/`, `src/app/components/shared/timestamp-format.{ts,spec.ts}`, `src/app/models/account-event.ts`, `src/app/services/approved-guard.service.spec.ts`.
- Four Dec 22 work items sit uncommitted in the main worktree: `docs/handoffs/2026-12-22_FamilyTreeRename.md`, `docs/handoffs/2026-12-22_FamilyTreesIndex.md`, `docs/handoffs/2026-12-22_AdminTimestampFormat.md`, `docs/handoffs/2026-12-22_FamilyExplorerPolishAndAuthReturn.md`.
- Older uncommitted edits ship too, per owner instruction: `functions/src/{account-created,change-user-role,delete-user,helpers,admin-analytics-summary}.ts` and specs (787 insertions across the functions diff), `database.rules.json`, admin / media / photo / calendar / toolbar UI and specs, e2e specs, seed and upload scripts, docs.
- Three linked worktrees (`lecoursville-wt-bot-signup-defense`, `lecoursville-wt-deny-pending-account`, `lecoursville-wt-login-audit`) sit at `e9cc8bd5` on `2026-12-17_*` branches with dirty files that are stale PR #81 leftovers already superseded in `main`. Do not include their files and do not delete them.

Gate artifacts:

- `.gate-results/` holds 2026-12-21 results for `3923e97c`: chromium, webkit, firefox 678 each, unit 125 files / 1086 tests, functions 34 / 377. They are stale for the new tree and must be replaced by a fresh `npm run e2e:gate` run.

Host:

- `gh` is authenticated as `efournier92`. Firebase CLI is logged in (`firebase projects:list` shows `lecoursville` and `lecoursville-dev`).
- No ADC file at `~/.config/gcloud/application_default_credentials.json`. `scripts/prod/*` needs ADC. The working recipe (derived `authorized_user` ADC from `~/.config/configstore/firebase-tools.json`) lives in `docs/handoffs/2026-12-05_ProductionDeployNextSteps.md:33-52`. See also `docs/discovery/archive/D-20261205-14.md` and `D-20261205-15.md`.

## Key Decisions And Constraints

- Owner directive: include ALL uncommitted changes and anything not in the current `main` build. Mixed workstreams ship together on branch `2026-12-22_ProdPolished`.
- Use the `ship-changes` skill in `autoship` mode with the explicit cue "autoship" in the invoking message. PR base `main`. Three ask-gated steps: create PR, merge, cleanup.
- Never deploy from a dirty tree. `scripts/deploy.sh` has no clean-tree check. It builds the worktree, commits only `package.json` and `package-lock.json` as `Release <version>`, tags that commit, and pushes only the tag (`D-20261222-12`).
- App and rules deploy together. `database.rules.json` renames `familyExplorer` to `familyTrees`, adds `familyTreeIndex`, adds `accountEvents` and `accountLocks`, and narrows `promotedRoutePending` to `/photos`, `/media/video`, `/media/audio`, `/account` (matches `PENDING_ROUTE_OPTIONS`). `deploy.sh` ships hosting, functions, database, and `storage.rules.prod` together. Old `familyExplorer` data is disposable, no migration (`D-20261222-08`).
- Dev before Prod. Green gate on the exact commit being deployed. `deploy:dev` creates the `Release <version>` commit (`package.json` version = `date +%-y.%-m.%-d`), so Prod must gate that release HEAD, not the pre-release merge commit.
- Non-interactive sign-off uses `E2E_APPROVED=1`. Never set `E2E_FORCE=1` over a red gate without an explicit owner override. Never use `SKIP_GATE=1` without a fresh green gate on the exact HEAD.
- `deploy.sh` pushes only the tag. Push `main` yourself after each deploy. Prod deploy leaves the Firebase CLI default on `lecoursville`, so restore `lecoursville-dev` after.
- Do not run live destructive steps (dev media cleanup, migrations, `seed:dev`, feature flag changes) unless preflight demands it and the owner explicitly approves.

## Next Actions

1. Run the Verify Commands below. Report any divergence before proceeding.
2. Cut the branch, keeping the whole dirty tree: `git -C /private/mnt/bnk/cs/lecoursville switch -c 2026-12-22_ProdPolished`. Confirm `git status --porcelain | wc -l` is still 167.
3. Autoship the branch. Load the `ship-changes` skill and run it in `autoship` mode on `/private/mnt/bnk/cs/lecoursville` with the literal cue "autoship". At pre-flight approve the full plan: all dirty files, chunked by intent (expected groups: Family Trees rename, Family Trees index, Admin timestamp format, Family Explorer polish + auth return, pre-existing functions/rules/UI edits, docs and discovery). Files overlap across the four Dec 22 tasks, so keep the rename and index together when a clean split is impossible. Stage by exact path (the git guard blocks `git add -A` and `git add .`, so add untracked files explicitly). Include `docs/discovery/DISCOVERY.md` at 8112 bytes: archive the oldest retained entry before adding any further discovery entry. Then push `2026-12-22_ProdPolished`, create the PR against `main`, merge (squash if allowed), delete the branch local and remote, switch to `main`, `git pull --ff-only`.
4. Confirm the merged `main` is clean and contains every change: `git status --porcelain` empty, `git log --oneline -3`. Run the full gate on it:

```bash
cd /private/mnt/bnk/cs/lecoursville
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export PATH=/opt/homebrew/opt/openjdk@21/bin:$PATH
npm run e2e:gate
```

Expect theme check, PII canary, unit (at least 129 files / 1127 tests), functions build and tests (at least 34 / 392), prod storage rules, rules, chromium, webkit, and firefox all green. Budget about 45 minutes. On failure fix, commit, push, and re-run. Known WebKit flake path is rerun the failing spec in isolation, then rerun the gate (`docs/handoffs/2026-12-05_WebKitFlakeResolution.md`).

5. Prepare Admin SDK credentials for the prod tools using the recipe in `docs/handoffs/2026-12-05_ProductionDeployNextSteps.md:33-52` and export `GOOGLE_APPLICATION_CREDENTIALS` plus `CLOUDSDK_AUTH_ACCESS_TOKEN`. Never write credentials into the repo. Run `npm run prod:preflight` and read every FAIL and WARN.
6. Deploy Dev:
   - `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev` (the gate just passed on this HEAD). Expect a `Release 26.12.22` commit on `main`, dev bundle identity check OK, deploy to `lecoursville-dev`, `storage.rules.prod` applied.
   - `git push origin main`.
   - `npm run prod:smoke -- --project lecoursville-dev --url https://lecoursville-dev.web.app`.
   - Check in a browser or via Playwright: approved member `/family-trees` index, `/family-trees/<id>` archive, legacy `/family-explorer/<id>` and `/admin/family-explorer` redirects with params and query preserved, pending signup `returnUrl` lands on the new route after approval, admin timestamps show `YYYY-MM-DD-HHmm`, admin Family Trees upload writes `familyTrees/<slug>` and `familyTreeIndex/<slug>`, signed-out and pending reads of `familyTrees` denied.
7. Deploy Prod. HEAD is now the `Release 26.12.22` commit.
   - `npm run prod:backup` (verify `manifest.json` and `status.json`, no FAILED).
   - Gate that exact HEAD: either run `npm run e2e:gate` now and then `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:prod`, or run `E2E_APPROVED=1 npm run deploy:prod` and let the deploy script run the gate itself before deploying. Either path must show a green gate on this HEAD. The script skips the version bump because `package.json` is already `26.12.22`.
   - Confirm `validate_bundle_config prod` passes, deploy completes, and tag `26.12.22` is created and pushed.
   - `git push origin main`. Confirm the tag points at the `Release 26.12.22` commit. Run `npx firebase use lecoursville-dev` and `git diff --quiet .firebaserc`.
8. Post-deploy: `npm run prod:smoke`, then `npm run prod:preflight` (expect green or only documented differences), then runbook Phase 6 checks with the owner: sign-in, `/family-trees` index and empty state, legacy redirects, pending gating, rules match, footer version matches tag. Update `docs/runbooks/2026-12-05_ProductionDeploy.md` Deploy Log and Owner Sign-Off.
9. Remaining deployment tasks:
   - Feature flags: only if `prod:preflight` reports drift from `scripts/prod/prod-features.json`. Get owner sign-off before `npm run prod:seed-features -- --confirm`. No flag exists for family trees.
   - Migrations: run `drop-contacts` or `clan-to-family` only if preflight reports legacy nodes.
   - Dev media cleanup from `docs/handoffs/2026-12-18_DevPublicDomainMediaUpload.md`: not part of this deploy. License ledger sign-off is pending and the cleanup is destructive. Leave dev data alone.
   - App Check rollout (`docs/runbooks/2026-12-17_AppCheckReCaptchaRollout.md`): deferred, no site keys, no action.
   - Optional, only if the owner asks: upload the local family-tree people upload JSON under `Llm_Build/family-explorer/` (see the prior session's external folder) through Admin, Family Trees, New Archive, published on, so that tree appears in the index. The JSON has 351 people and matches the 19-field `PERSON_FIELDS` whitelist. `scripts/family/upload-people.mjs` is emulator-only. Not part of git.
10. Write a short outcome handoff (deployed versions, gate result, smoke result, follow-ups) or update this file. Report PR URL, merge, tag, and deploy results to the owner.

## Verify Commands

```bash
cd /private/mnt/bnk/cs/lecoursville
git branch --show-current                      # expect main
git log --oneline -1                           # expect 3923e97c Release 26.12.21
git status --porcelain | wc -l                 # expect 167
git diff HEAD --shortstat                      # expect 149 files changed, 4764 insertions(+), 2147 deletions(-)
git branch --list '2026-12-22_ProdPolished'    # expect empty
git tag --list '26.12.22'                      # expect empty
git worktree list                              # expect main plus 3 linked worktrees at e9cc8bd5
npm run check                                  # expect PASSED, 129 files, 1127 tests
npm --prefix functions test                    # expect 34 files, 392 tests
```

## Open Risks And Blockers

- The full e2e gate has never run on this combined tree. Expect possible browser failures from the 149-file diff, especially the 787-line functions diff and the rules changes. Plan a fix, commit, push, re-gate loop.
- No ADC file on this host. Without the derived ADC export, `prod:preflight`, `prod:backup`, and `prod:smoke` fail and the Prod deploy must not proceed.
- Prod deploy needs a clean tree on `main`. Any leftover untracked file fails `prod:preflight` Git state.
- Non-interactive sign-off requires `E2E_APPROVED=1`. A red gate requires an explicit owner override with the failed set and isolation results recorded.
- The discovery index is 8112 bytes. Adding any entry needs an oldest-entry archive first.
- `promotedRoutePending` now allows only `/photos`, `/media/video`, `/media/audio`, `/account`. The live value must be one of these. `prod-features.json` uses `/photos`.
- The dev database still holds real LeCours family media and the public-domain seed ledger is `PENDING HUMAN REVIEW`. The deploy does not change that.
- Worktrees hold stale dirty duplicates from PR #81. Leave them untouched.

## Related Docs And Discovery

- `docs/handoffs/2026-12-22_FamilyTreeRename.md` and `D-20261222-05` through `D-20261222-08`
- `docs/handoffs/2026-12-22_FamilyTreesIndex.md` and `D-20261222-09`
- `docs/handoffs/2026-12-22_AdminTimestampFormat.md` and `D-20261222-10`
- `docs/handoffs/2026-12-22_FamilyExplorerPolishAndAuthReturn.md` and `D-20261222-01` through `D-20261222-04`
- `docs/handoffs/2026-12-18_DevPublicDomainMediaUpload.md`
- `docs/runbooks/2026-12-05_ProductionDeploy.md`
- `docs/runbooks/2026-12-17_AppCheckReCaptchaRollout.md`
- `docs/discovery/DISCOVERY.md` (deploy trap `D-20261222-12`)
