# Commit Remaining Work And Prod Deploy Handoff

Date: 2026-12-05. Topic: commit the outstanding working-tree batch to `master`, prove it with the gate, then run the first production deploy.

Repo: `/Users/e/mnt/bnk/cs/lecoursville` (main worktree, branch `master`). Deploy worktree: `/tmp/lc-gate`.

## Current State

Done:

- `origin/master` is `8280a357`. It contains PR #76 (`e60271a7`, WebKit auth-restore fix) and PR #66 (`8280a357`, `morgan` `1.12.1`). No open PRs.
- `npm run check` passes on the merged fix (119 files, 980 tests).
- Full gate green on `8280a357`: chromium, WebKit, and Firefox each `618 expected / 0 unexpected / 0 flaky`.
- Dev is deployed from `8280a357` at https://lecoursville-dev.web.app (`HTTP 200`). Hosting, database rules, and storage rules released. Functions skipped as unchanged.
- `docs/discovery/DISCOVERY.md` carries `D-20261205-09` (auth restore trap) on `origin/master`.

In progress:

- The main worktree is on `master` at `947cf493`, behind `origin/master`, with 44 uncommitted items. That is 42 modified tracked files and 2 untracked: `scripts/crawl-site.mjs` and `docs/handoffs/2026-12-05_WebKitFlakeResolution.md`.
- The batch is an admin support and surfaces change (recovery, users, data requests, features, photo albums, badges) plus calendar cell and week-agenda styling, `calendar.service`, and e2e spec updates.
- This is another session's in-progress work. The owner has now authorized committing it.

Branch state:

- Main worktree: `/Users/e/mnt/bnk/cs/lecoursville`, `master` at `947cf493`, 44 uncommitted items.
- Deploy worktree: `/tmp/lc-gate`, branch `deploy/dev-latest` at `8280a357`.
- `docs/handoffs/2026-12-05_WebKitFlakeResolution.md` is complete. This file supersedes it.

## Key Decisions

- Commit the 44-file batch on top of the local `master`, then integrate `origin/master` (`8280a357`). Do not drop the merged auth-restore fix.
- `e2e/specs/account-recovery.spec.ts` changed in both places. Keep both: the merged `nav-links-skeleton` wait and `gotoWithRetry`, plus the batch edits.
- Reconcile `package.json` and `package-lock.json` deliberately. `origin/master` already carries version `26.12.5` and `morgan` `1.12.1`.
- Production is a first-time backend launch, not a feature deploy (`D-20261205-01`, `D-20261205-02`). Keep the runbook order: preflight, backup, deploy, seed features, backfill roles, smoke.
- Production credentials and the deploy sign-off stay with the owner.

## Credentials And Manual Release

- Do not paste service-account JSON or private keys into chat or shell history. Prefer Application Default Credentials with `gcloud auth application-default login`. Otherwise use a local key file referenced as `GOOGLE_APPLICATION_CREDENTIALS=/abs/path/key.json`, mode 600, outside the repo, deleted or rotated after the release.
- The agent prepares commands and verifies outputs. The owner runs the credential-gated and irreversible steps: preflight, backup, the deploy sign-off, feature seed, roles backfill, and smoke.
- Do not set `E2E_APPROVED=1` for production unless the owner deliberately chooses a non-interactive approval. Type the sign-off at the prompt.

## Next Actions

1. Review the batch in the main worktree:
   - `git -C /Users/e/mnt/bnk/cs/lecoursville diff`
   - Read `scripts/crawl-site.mjs` before committing it.
   - Confirm the admin support and surfaces intent with the owner if unclear.
2. Commit logically with `ship-changes` in the main worktree:
   - The admin support and surfaces change with its e2e specs.
   - The calendar cell and week-agenda styling with `calendar.service`.
   - `scripts/crawl-site.mjs` separately if it is a standalone tool.
   - Include this handoff file or leave it untracked.
3. Integrate `origin/master`:
   - `git -C /Users/e/mnt/bnk/cs/lecoursville fetch origin`
   - `git -C /Users/e/mnt/bnk/cs/lecoursville rebase origin/master`
   - Resolve `e2e/specs/account-recovery.spec.ts` by keeping both changes.
   - Reconcile the package files to version `26.12.5` and `morgan` `1.12.1`.
4. Prove the integrated tree:
   - `npm run check`
   - `npm run e2e:gate`, green on all three browsers with `unexpected: 0`.
   - Add or update e2e coverage for any user-visible behavior in the batch (`AGENTS.md`).
5. Push `master` and confirm `origin/master` advanced.
6. Production pre-deploy, with owner-provided ADC:
   - `npm run prod:preflight`, exit 0 required.
   - `npm run prod:backup`.
   - Copy `prod-backups/<stamp>/` off-machine.
7. Production deploy from a clean `master`, owner present:
   - Run `npm run deploy:prod` interactively and approve at the prompt.
   - Then `npm run prod:seed-features -- --confirm`.
   - Dry-run `npm run prod:backfill-roles`, then run `-- --confirm`.
   - Run `npm run prod:smoke`.
   - Restore the dev default with `firebase use lecoursville-dev` and confirm `.firebaserc` has no diff.
8. Verify the tag and hosting:
   - `git tag --list '26.12.*'`
   - `git ls-remote --tags origin '26.12.*'`
   - Check the production hosting build.

## Verify Commands

```bash
git -C /Users/e/mnt/bnk/cs/lecoursville rev-parse --short HEAD   # start: 947cf493
git -C /Users/e/mnt/bnk/cs/lecoursville status --short | wc -l   # start: 44
git -C /tmp/lc-gate rev-parse --short origin/master              # 8280a357
gh pr list --state open                                          # none
curl -sSI https://lecoursville-dev.web.app | head -1             # HTTP/2 200
```

## Open Risks

- The 44-file batch is another session's work. Review the diff and run the gate before pushing.
- `e2e/specs/account-recovery.spec.ts` and the package files can conflict with `8280a357`.
- Production has never had functions deployed. The first functions deploy, feature seed, and roles backfill are the highest-risk steps.
- No Admin SDK credentials on this host. `gcloud`, ADC, and `GOOGLE_APPLICATION_CREDENTIALS` are all absent.
- `deploy_prod` runs `firebase use lecoursville` and rewrites the tracked `.firebaserc`. Restore it after deploy (`D-20261205-05`).
- Production sign-off and credential handling are owner-only.
- See `docs/runbooks/2026-12-05_ProductionDeploy.md` and `docs/handoffs/2026-12-05_ProdReadiness.md` for the full release runbook and human gates.
