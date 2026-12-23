# Prod Polished Deploy Outcome

Date: 2026-12-23. Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `main` at `ff91cd22`. Tag: `26.12.22`.

## Outcome

Mission complete: all outstanding changes merged to `main`, full e2e gate green, Dev and Prod deployed, tag pushed.

## Shipped

- PR #83 merged as `6f8b96d2` (`Release 26.12.22: Family Trees, Admin Timestamps, And Account Lifecycle`).
- `38920170` (`Fix Favorite Feature E2E Option Label`) fixed the stale `(Promoted Route)` option selector in `e2e/specs/feature-flags.spec.ts`.
- `ef9b3b0e` (`Restore Focus To Panel Opener After Panel Re-Selection`) fixed WebKit focus return. WebKit does not focus a button on mouse click, so `returnFocusTarget` stayed null and `clearSelection()` focused the current relative's trigger instead of the panel opener. `FamilyTreesComponent` now records `openerId` for non-panel selections and falls back to it. Unit coverage added.
- `ff91cd22` (`Release 26.12.22`) is the release commit, tagged `26.12.22` and pushed to origin.

## Gate

Green on `ef9b3b0e` and again on `ff91cd22` (inside `deploy:prod`):

- chromium, webkit, firefox: 713 expected each, 0 unexpected, 0 flaky.
- unit: 129 files, 1128 tests.
- functions: 34 files, 392 tests.
- theme check, PII canary, prod storage rules, rules: passed.

## Deploys

- Dev: `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev` deployed `lecoursville-dev` hosting, functions, database, storage rules. Smoke 8/8. `main` pushed.
- Prod backup: `npm run prod:backup` wrote `prod-backups/2026-12-23T01-04-58-848Z-lecoursville`, 0 failed, `s3-media` SKIPPED (IAM `s3:ListBucket` denied for the runtime user, documented optional).
- Prod: `E2E_APPROVED=1 npm run deploy:prod` re-ran the gate on `ff91cd22`, validated the prod bundle, deployed `lecoursville` hosting, functions, database, storage rules, and pushed tag `26.12.22`. Firebase CLI default restored to `lecoursville-dev` and `.firebaserc` is clean.
- Post-deploy: `npm run prod:smoke` 8/8. `npm run prod:preflight` 11 PASS, 2 WARN, 0 FAIL.

## Remaining Follow-Ups

- Owner manual Phase 6 checks in `docs/runbooks/2026-12-05_ProductionDeploy.md`: sign-in, pending account denial, footer version `26.12.22`, and 30 minutes of functions logs and hosting errors.
- Legacy clans: 14 remain. Run `scripts/migrations/clan-to-family.mjs` only after explicit owner approval.
- Copy `prod-backups/2026-12-23T01-04-58-848Z-lecoursville` off-machine, then remove the stale incomplete `prod-backups/2026-12-06T03-11-18-467Z-lecoursville` backup with owner approval.
- Feature flags: preflight PASS, no drift, no seed run.
- Dev media cleanup, App Check rollout, and the optional family-tree upload: not run.

## Related Docs

- `docs/handoffs/2026-12-22_ProdPolishedAutoshipDeploy.md`
- `docs/runbooks/2026-12-05_ProductionDeploy.md`
- `docs/discovery/DISCOVERY.md` (`D-20261222-12`)
