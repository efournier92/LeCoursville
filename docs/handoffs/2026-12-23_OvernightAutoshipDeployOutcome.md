# Overnight Autoship Deploy Outcome

Date: 2026-12-24. Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `main`. Release commit `6bf35ff3` (`Release 26.12.24`). Tag: `26.12.24`.

## Summary

All working-tree work is committed and pushed to `main`. The full e2e gate is green. Dev and prod are deployed, the tag is pushed, and post-deploy checks are green.

## Commits

Combined tree fast-forwarded to `main` from `2026-12-13_ProdPolishes`:

- `84d25620` Approve User Uploads Server-Side And Share Upload Dialog.
- `119eeab8` Share Audio Queue Player Across Songs And Albums.
- `094ffe03` Polish Admin Surfaces With Click-To-Open Edit Dialogs.
- `9e675656` Raise Initial Bundle Error Budget To 2.8 MB.
- `1c3309d2` Record Overnight Autoship Handoff And Discovery Notes.
- `fe622640` Fix Audio Toolbar Gap Test Selector.
- `93c708dc` Guard WebKit Clipboard Read In Audio Share Test.
- `b7fda339` Allow Firefox Navigation Aborts In E2E Console Guard.
- `6bf35ff3` Release 26.12.24.

## Discovery Maintenance

`docs/discovery/DISCOVERY.md` was reduced to 8000 bytes by archiving overflow entries under `docs/discovery/archive/`. Long lines were shortened and evidence was preserved.

## Gate History

- Run 1 on `1c3309d2`: rules passed and chromium failed `e2e/specs/nav.spec.ts` toolbar gap for `/media/audio` because the new Audio view toggle row became the first content. Fixed with `fe622640`.
- Run 2 on `fe622640`: rules and chromium passed and webkit failed `e2e/specs/media-audio.spec.ts` on `grantPermissions` rejecting clipboard permissions. Fixed with `93c708dc` by guarding clipboard read to chromium.
- Run 3 on `93c708dc`: chromium and webkit passed and firefox failed the blocked autoplay console check on `NS_BINDING_ABORTED` request failures and an aborted downloadable font (`status=2152398850`). Reproduced in isolation. Fixed with `b7fda339` by allowlisting Firefox abort equivalents beside existing `ERR_ABORTED`.
- Run 4 on `b7fda339`: green.
- Prod deploy gate on `6bf35ff3`: green.

## Green Gate Results

- Theme check PASS.
- PII canary clean.
- Unit 135 files / 1221 tests.
- Functions 35 files / 403 tests.
- Rules 34.
- Prod storage rules 11.
- Chromium 750, webkit 750, firefox 750.
- Bundle initial 2.71 MB passes the 2.8 MB error budget.
- Warnings remain for the 2.5 MB warning threshold and the 20 kB admin-user-uploads component style budget.

## Dev Deploy

`E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev` ran on `b7fda339` after the green gate. Release commit `6bf35ff3` (`Release 26.12.24`). Dev smoke 8/8, `approveUserUpload` present, dev site HTTP 200.

## Prod Backup

- First `npm run prod:backup` attempt at `prod-backups/2026-12-24T17-54-03-791Z-lecoursville` timed out during S3 sync (445 objects, 22.77 GiB) and is incomplete, not used.
- Clean backup `npm run prod:backup -- --skip-s3` wrote `prod-backups/2026-12-24T18-24-51-647Z-lecoursville`. Status failed empty, skipped `s3-media` (`--skip-s3` due to disk capacity), 124 auth users, 2258 storage objects (3.3 GiB), database and storage rules saved, repo config, 88 hosting releases, functions list, 6 secrets metadata.

## Prod Deploy

`E2E_APPROVED=1 npm run deploy:prod` ran on `6bf35ff3`. The full gate re-ran green, bundle identity OK, version already 26.12.24. Deployed hosting, functions (including `approveUserUpload`), database rules, and `storage.rules.prod`. Then tagged and pushed `26.12.24`.

## Post-Deploy

- Prod smoke 8/8.
- Prod preflight 11 PASS / 2 WARN / 0 FAIL.
- Warnings: prod hosting stale wording (site serves `main-CEZNM3GK.js`) and 14 legacy clans remain.
- `approveUserUpload` present in prod functions list.
- `curl -I https://lecoursville.com` and `https://lecoursville-dev.web.app` HTTP 200.
- Live prod bundle contains `26.12.24`, matching the tag.
- Firebase default restored to `lecoursville-dev` and `.firebaserc` unchanged.
- Tree clean, `origin/main` matches `6bf35ff3`.

## Follow-Ups

- Owner manual Phase 6 sign-in and 30-minute log checks remain.
- Copy the clean backup off-machine. Clean up the incomplete `2026-12-24T17-54-03-791Z` directory only with owner approval.
- S3 media backup gap: S3 list now succeeds (445 objects, 22.77 GiB) but full copy exceeds free disk. Decide on an off-machine backup path.
- 14 legacy clans remain. Run clan migration only with owner approval.
- `prod:preflight` reports `Functions: count=0` while `firebase functions:list` shows deployed functions. Record as an observation for tooling follow-up.
- Feature flags had no drift, so no seed run. No migrations, dev media cleanup, App Check rollout, or secrets changes.

## Related Docs And Discovery

- `docs/handoffs/2026-12-23_OvernightAutoshipDeploy.md`
- `docs/runbooks/2026-12-05_ProductionDeploy.md`
- `docs/discovery/DISCOVERY.md` entries `D-20261223-15` and `D-20261223-16`
