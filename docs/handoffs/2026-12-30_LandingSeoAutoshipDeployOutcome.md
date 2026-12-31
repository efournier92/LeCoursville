# Landing SEO Autoship And Deploy Outcome

Date: 2026-12-30. Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `main`. Release commit `c789dfcd` (`Release 26.12.30`). Deployed HEAD and tag: `0ea4c8aa` (`26.12.30`).

## Summary

The landing redteam trim is implemented, autoshipped through PR #86 (`5bd8dc64`), gated twice, and deployed to Dev and Prod. A live Dev check caught the route header glob matching `/` on real Firebase Hosting, so `0ea4c8aa` switched it to a regex before Prod shipped. Tag `26.12.30` points at `0ea4c8aa`. Dev and Prod smoke are 10/10, Prod preflight is 11 PASS / 2 WARN / 0 FAIL, and the Prod backup is complete.

## Commits

- `60056364` Trim Static Landing And Hosting Policy.
- `db3c7875` Scrub Public Feature Exposure From README And Assets.
- `eecb9a8c` Guard Cached User JSON Parsing In Auth Service.
- `0f8696fa` Record Landing Redteam Ledger And Handoffs.
- PR #86 squash merge `5bd8dc64` Apply Landing Redteam Trim And Hosting Exposure Fixes.
- `c789dfcd` Release 26.12.30.
- `0ea4c8aa` Fix Route Header Regex For Rewritten Routes.

## Divergence And Fix

- The first Dev deploy (`c789dfcd`) returned `X-Robots-Tag: noindex, noimageindex` on `/`. Real Firebase Hosting matched the `**/!(*.*)` glob on the root path while the superstatic emulator did not.
- `0ea4c8aa` replaced that rule with `"regex": "^/[^.]+$"` in `firebase.json:39`.
- Dev was redeployed from `0ea4c8aa`: `/` has no `X-Robots-Tag`, and `/signin`, `/people`, deep routes, `/app.html`, and assets all carry `noindex, noimageindex`.

## Gate History

- Run 1 on `5bd8dc64`: green. Hosting stage 2, unit 135 files / 1223 tests, functions 35 files / 403 tests, rules 34, storage-prod 11, chromium 756, webkit 756, firefox 756, 0 flaky.
- Run 2 on `0ea4c8aa`: green with the same counts. Dev and Prod deploys used `SKIP_GATE=1` only after a fresh full gate on the exact same HEAD.

## Dev Deploy

- `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev` on `5bd8dc64` created `c789dfcd` (`Release 26.12.30`). Dev smoke was 10/10.
- A second `deploy:dev` on `0ea4c8aa` reapplied the fixed headers with no new version commit. Dev smoke was 10/10.
- Dev `/` serves the minimal signpost with meta robots `noindex, noimageindex`, dev canonical origin, no footer, and no feature copy.
- Dev `/robots.txt` and `/sitemap.xml` return 404. Routes and assets carry `X-Robots-Tag: noindex, noimageindex`.

## Prod Preflight And Backup

- ADC was derived from the Firebase CLI refresh token to `/tmp/firebase-adc.json` (mode 600, outside the repo).
- `npm run prod:preflight`: 11 PASS, 2 WARN, 0 FAIL. WARN were pre-deploy hosting timestamp and 14 legacy clans.
- `npm run prod:backup`: 0 failed, 0 skipped. Output `prod-backups/2026-12-30T23-34-15-917Z-lecoursville/`. RTDB 26 keys, auth 124 users, storage manifest 2258 objects, S3 manifest 445 objects, 6 secrets metadata only.

## Prod Deploy

- `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:prod` on `0ea4c8aa` after gate Run 2.
- Bundle identity OK, hosted outputs OK, hosting, functions, database rules, and `storage.rules.prod` released. Functions were unchanged and skipped. Tag `26.12.30` was created and pushed at `0ea4c8aa`.

## Post-Deploy

- Prod smoke 10/10. Post-deploy preflight 11 PASS / 2 WARN / 0 FAIL (hosting timestamp and 14 legacy clans).
- Prod `/` is HTTP 200 with `Cache-Control: no-cache, max-age=0, must-revalidate`, no `X-Robots-Tag`, meta robots `index, noimageindex`, canonical `https://lecoursville.com/`, and WebSite JSON-LD. Body has no footer, images, or feature copy.
- Prod `/signin`, `/people`, `/photos/album-1/slideshow`, `/app.html`, `/favicon.png`, and `/assets/img/logo/L.png` carry `X-Robots-Tag: noindex, noimageindex`.
- Prod `/robots.txt` is 200 with the exact `Allow: /` plus `Googlebot-Image` `Disallow: /` content and no sitemap line. `/sitemap.xml` is 404.
- The removed screenshot URL returns the app shell HTML with `X-Robots-Tag: noindex, noimageindex`. The image is no longer deployed.
- Firebase CLI default restored to `lecoursville-dev`, `.firebaserc` clean.
- Tree clean, `origin/main` matches `0ea4c8aa`, tag `26.12.30` points at `0ea4c8aa`.

## Follow-Up Deploy: Signed-In Redirect

- Owner reported signed-in visitors on `/` were not redirected after the trim removed the draft hint per `C-20261230-43`.
- `f494e33e` Restore Signed-In Redirect On Static Landing restores the guarded `localStorage` hint at `scripts/hosting/landing.html:22`, updates `scripts/hosting/stage.test.mjs`, and covers redirect, cached user, and corrupt JSON in `e2e/specs/landing.spec.ts` (8 tests).
- Full gate on `f494e33e`: green. Hosting stage 2, unit 135 files / 1223 tests, functions 35 / 403, rules 34, storage-prod 11, chromium 758, webkit 758, firefox 758, 0 flaky.
- Dev and Prod redeployed from `f494e33e` with `E2E_APPROVED=1 SKIP_GATE=1` after the fresh gate. Dev and Prod smoke 10/10. Live `/` serves the hint script and stays header-free no-cache. `/robots.txt` is 200 and `/sitemap.xml` is 404. Post-deploy preflight 11 PASS / 2 WARN / 0 FAIL.
- Version stayed `26.12.30` and tag `26.12.30` still points at `0ea4c8aa`, so this redeploy reused the date-based version without a new tag.

## Follow-Ups

- Search Console needs owner access: verify property state, cancel any temporary removal request, request indexing for `https://lecoursville.com/`, and remove the old `https://lecoursville.com/sitemap.xml` submission since that URL is now 404.
- Copy `prod-backups/2026-12-30T23-34-15-917Z-lecoursville/` off-machine to durable storage.
- Migrate the 14 legacy clans with `node scripts/migrations/clan-to-family.mjs --project lecoursville` when planned.
- Human preflight checks remain open: Blaze billing, RTDB backups or PITR, GCS versioning, App Check, email enumeration protection, custom domain, and Resend domain.
- Public GitHub history retains the removed screenshots and old README feature copy. Compiled bundles still expose feature labels unless the repo and app go private.

## Discovery Maintenance

- Added `D-20261230-12` for the trim outcome and `D-20261230-13` for the hosting glob trap.
- Deleted superseded `D-20261230-02` whose screenshot evidence was removed.
- `docs/discovery/DISCOVERY.md` is 8163 bytes and markdown lint clean.

## Related Docs And Discovery

- `docs/critique/2026-12-30_LandingSeoPremise.md`
- `docs/handoffs/2026-12-30_LandingSeoPremise.md`
- `docs/handoffs/2026-12-30_LandingSeoAutoshipDeploy.md`
- `docs/runbooks/2026-12-05_ProductionDeploy.md`
- `docs/discovery/DISCOVERY.md` entries `D-20261230-09` to `D-20261230-13`
