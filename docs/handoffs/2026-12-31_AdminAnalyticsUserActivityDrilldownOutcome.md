# Admin Analytics User Activity Drilldown Outcome

Date: 2026-12-31 (UTC). Repo: `/private/mnt/bnk/cs/lecoursville`.

## Summary

Autoship, gate, Dev deploy, Prod deploy, and post-deploy verification all completed for `26.12.31`.

## Verify Commands

All handoff verify commands matched. `/tmp/firebase-adc.json` was present, where the handoff listed it as unknown.

## Ship

- Six commits on `main`: `44e7c022` through `1665a82e`.
- Pushed `origin/main` at `1665a82e`.
- PR chain skipped because the pushed branch is `main` itself.

## Gate

- Gate on `main` at `1665a82e`: green.
- Theme check PASS, PII canary clean, hosting stage 2 passed.
- Client unit 135 files and 1229 tests, functions 36 files and 409 tests.
- Prod storage rules 11 passed, rules 35 passed.
- Chromium 766, WebKit 766, Firefox 766.

## Dev Deploy

- `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev` completed.
- Release commit `de4dccdc` `Release 26.12.31` pushed to `origin/main`.
- Bundle identity OK, dev smoke 10/10 passed.

## Prod Deploy

- Preflight before deploy: 9 PASS, 4 WARN, 0 FAIL.
- Backup: `/private/mnt/bnk/cs/lecoursville/prod-backups/2026-12-31T18-45-31-181Z-lecoursville`.
- `E2E_APPROVED=1 npm run deploy:prod` gated `de4dccdc`: green with the same counts.
- Hosting, database rules, functions (including `adminUserActivity` and `onDataRequestUpdated`), and storage rules deployed.
- Tag `26.12.31` created locally by `deploy.sh`. The script tag push failed on SSH publickey, so the tag was pushed manually with the HTTPS URL rewrite.
- Post-deploy smoke 10/10 passed.
- Post-deploy preflight: 11 PASS, 2 WARN, 0 FAIL. WARN are stale hosting check and 14 legacy clans.
- `lecoursville.com/` and `/signin` return 200. `.firebaserc` restored to `lecoursville-dev` and clean.

## Notes

- `adminUserActivity` callable and `onDataRequestUpdated` created on both projects.
- Owner manual check remains: spot-check `/admin/analytics` user activity as the super admin.
