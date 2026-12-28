# Autoship Deploy Outcome

Date: 2026-12-28. Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `main`. Release commit `84c6bc0d` (`Release 26.12.28`). Tag: `26.12.28`.

## Summary

The SEO landing split and the prod backup manifest default are committed and pushed to `main`. The full e2e gate is green. Dev and prod are deployed, tag `26.12.28` is pushed, and post-deploy smoke checks are green. Prod preflight and backup were skipped with owner approval because Application Default Credentials were missing.

## Commits

- `16f60d7b` Serve Static Landing And Hide Dev Hosting, merged via PR #85 as `990d2998`.
- `8c616582` Default Prod Backup To Media Manifests.
- `84c6bc0d` Release 26.12.28.

## Discovery Maintenance

- Added `D-20261228-01` for the landing and app shell split.
- Deleted superseded `D-20261223-10`.
- `docs/discovery/DISCOVERY.md` is 7987 bytes and markdown lint clean.

## Gate History

- Run 1 on `990d2998`: WebKit went red after a concurrent external build rebuilt `dist` and wiped `e2e-fixtures`. Chromium, unit, functions, rules, and storage-prod were green. No code change. Reran on a clean tree.
- Run 2 on `8c616582`: green. Unit 1221, functions 403, rules 34, storage-prod 11, chromium 754, webkit 754, firefox 754.
- Prod deploy gate on `84c6bc0d`: green with the same counts.

## Dev Deploy

`E2E_APPROVED=1 npm run deploy:dev` ran the full gate and deployed `lecoursville-dev`. Release commit `84c6bc0d` (`Release 26.12.28`). Dev smoke 10/10. Live dev `/` serves the `noindex, noimageindex` landing, `/robots.txt` is `Disallow: /`, and no sitemap file is shipped.

## Prod Precheck

- `npm run prod:preflight` timed out in Admin SDK credential lookup: no gcloud accounts and no Application Default Credentials file.
- `npm run prod:backup` was not run for the same reason.
- Owner approved proceeding with the prod deploy without preflight and backup. The existing `2026-12-24` clean backup remains the rollback baseline.

## Prod Deploy

`E2E_APPROVED=1 npm run deploy:prod` ran on `84c6bc0d`. The full gate re-ran green, bundle identity OK, hosted outputs OK, hosting and database rules deployed, functions unchanged so all skipped, and `storage.rules.prod` compiled and released. Tag `26.12.28` was created and pushed at `84c6bc0d`. Prod smoke 10/10.

## Post-Deploy

- Prod `/` returns HTTP 200 with title `LeCoursville`, `index, noimageindex`, canonical `https://lecoursville.com/`, and zero `<img>` tags.
- Prod `robots.txt` allows crawling but blocks `Googlebot-Image`, and `sitemap.xml` contains only `https://lecoursville.com/`.
- Prod `/signin` returns the `noindex, noimageindex` app shell.
- Dev `/` stays noindex with a `Disallow: /` robots file.
- Firebase CLI default restored to `lecoursville-dev`, `.firebaserc` clean.
- Tree clean, `origin/main` matches `84c6bc0d`, tag `26.12.28` points at `84c6bc0d`.

## Follow-Ups

- Configure ADC and run `npm run prod:preflight` and `npm run prod:backup` when credentials are available.
- In Google Search Console: cancel any temporary removal request, submit `https://lecoursville.com/sitemap.xml`, and request indexing for `https://lecoursville.com/`.
- Owner manual sign-in and 30-minute log checks remain.

## Related Docs And Discovery

- `docs/handoffs/2026-12-28_ProdBackupMediaOverhead.md`
- `docs/runbooks/2026-12-05_ProductionDeploy.md`
- `docs/discovery/DISCOVERY.md` entry `D-20261228-01`
