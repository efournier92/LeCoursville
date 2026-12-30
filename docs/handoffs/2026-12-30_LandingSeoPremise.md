# Static Landing Premise Redteam Handoff

Date: 2026-12-30. Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `2026-12-30`.

Fresh redteam on the static landing premise is complete. Ledger `docs/critique/2026-12-30_LandingSeoPremise.md` holds findings `C-20261230-01` through `C-20261230-48` and the referee verdict is `CONVERGED`. No application code was changed during this redteam. Nothing was committed or pushed. `ship-changes` review remains paused at chunk 1.

## Current State

- Working tree: chunk 1 is still staged (`scripts/hosting/landing.html`, `e2e/specs/landing.spec.ts`). Unstaged: `angular.json`, `scripts/deploy.sh`, `scripts/hosting/robots.dev.txt`, `scripts/hosting/stage.test.mjs`, `docs/discovery/DISCOVERY.md`. Untracked: `scripts/hosting/dev-proxy.cjs`, `docs/critique/2026-12-30_LandingSeoPremise.md`, `docs/handoffs/2026-12-30_LandingSeoPremise.md`, and three `docs/discovery/archive/D-20261213-0*.md` files.
- Ledger state: 48 findings, 40 addressed and 8 rejected, 0 open or escalated. `check_critique.py` passes. Size is 16,129 bytes against the 16 KB cap.
- Discovery entries: `D-20261230-09` and `D-20261230-10` carry the fresh decisions, `D-20261230-11` the outcome. `D-20261230-05` marks the signed-in hint as superseded by `D-20261230-10`.
- Verify commands all passed in this session: hosting stage tests 2 passed, `npm run check` printed `[check] PASSED` with 135 files and 1221 tests, landing e2e 5 passed, critique check passed, markdown lint clean, and `npm start` served the landing at `/` and the noindex shell at `/signin` after killing a stale `ng serve` process on port 4200.

## Key Decisions And Why

- Scope widened for fixable exposures (`D-20261230-09`, findings `C-23`, `C-28` to `C-31`): remove or scrub `src/assets/img/screenshots/Screenshot_Calendar.png`, `Screenshot_Contacts.png`, and README feature and demo references, then add `X-Robots-Tag: noindex, noimageindex` to non-HTML assets. Accept compiled bundle labels as inherent unless the repo and app go private.
- Existence settled after a Dig deeper mini-round (`C-46` to `C-48`): keep a minimal prod-only indexable signpost at `/` with static HTML and `WebSite` JSON-LD to hold site-name/SERP presence. Trim unearned machinery: the one-URL sitemap, `scripts/hosting/dev-proxy.cjs`, and heavy staging and assert layers. Ship a later change to replace the live old feature-copy landing. The alternative noindex shell at `/` needed zero code and deleted 8 files and 429 lines, and that tradeoff was weighed and declined.
- Dev policy (`D-20261230-10`, `C-31`): keep dev crawlable with `noindex, noimageindex` and add `X-Robots-Tag: noindex, noimageindex` to all dev responses including assets. Do not restore `Disallow`.
- Search Console (`D-20261230-10`, `C-25`): verify current state first, then align cancellation, sitemap, and indexing with the deciding landing policy. Since the landing stays indexable, cancel any temporary removal and request indexing after deploy. Verify first and handle the trimmed sitemap as noted below.
- Footer (`D-20261230-10`, `C-24`): owner override keeps the footer removed and the private-family cue meta-only.
- Folded default accepted (`D-20261230-10`, `C-43`): delete the localStorage redirect script at `scripts/hosting/landing.html:22-27` and its signed-in `/` e2e test. Signed-in visitors see the signpost and click Sign In once, then the app routes to the promoted route.
- Cache and headers (`C-17`, `C-40`): Firebase header rules match request paths before rewrites. The emulator showed `/` and `/signin` miss the no-cache rule at `firebase.json:9-18`. Add coverage for `/` and rewritten routes.
- Exposure and auth gaps (`C-19`, `C-29`, `C-32`, `C-41`): screenshots serve as public assets with no `X-Robots-Tag`, public GitHub raw URLs return 200, `e2e-fixtures` is not ignored in `firebase.json`, README documents bare `firebase deploy` while `storage.rules` is deliberately open, and `AuthService.getUserFromLocalStorage` at `src/app/services/auth.service.ts:468-470` parses cached user JSON without a guard.

## Next Actions

1. Apply the accepted trim and fixes before resuming ship review.
   - Remove `scripts/hosting/dev-proxy.cjs` and `proxyConfig` in `angular.json:156`.
   - Remove the sitemap chain (`scripts/hosting/sitemap.xml`, sitemap lines in `robots.prod.txt`, `stage.mjs`, `deploy.sh`, and tests) and simplify staging while preserving the dev crawlable noindex plus `X-Robots-Tag` policy.
   - Delete the localStorage redirect script in `scripts/hosting/landing.html:22-27` and the signed-in `/` test in `e2e/specs/landing.spec.ts:52-59`.
   - Keep the landing HTML minimal with meta-only cue and `WebSite` JSON-LD.
2. Close the exposure gaps.
   - Move or delete `src/assets/img/screenshots/` and scrub `README.md:121,129` plus the demo feature prose and `README.md:195-198` bare deploy instructions.
   - Add `X-Robots-Tag: noindex, noimageindex` for non-HTML asset paths in `firebase.json`, and ignore `**/assets/e2e-fixtures/**`.
   - Guard `JSON.parse` in `src/app/services/auth.service.ts:468-470` so corrupt cached user JSON cannot break `/signin` boot.
3. Fix validation and tests.
   - Add no-cache coverage for `/` and rewritten routes in `firebase.json`.
   - Strengthen copy allowlist and robots asserts, add header checks, stale or corrupt localStorage coverage if the hint stays removed, and a dev-stage test after the trim.
   - Update `scripts/deploy.sh:191-207` to validate staged content after the production rebuild, or at minimum check the trimmed signpost and robots outputs.
4. Handle the sitemap removal with Search Console in mind. Live prod currently serves `/sitemap.xml` from release `26.12.28`. Without a file, the catch-all rewrite `firebase.json:29-34` returns `app.html` as 200 HTML for that path. Remove the old submission or provide an explicit 404 before relying on a missing sitemap.
5. Resume `ship-changes` only when the owner asks. Run `npm run check`, the landing spec, then `npm run e2e:gate` before any push.

## Verify Commands

- `git status --short --branch` shows branch `2026-12-30` with chunk 1 staged and the rest unstaged or untracked.
- `node --test scripts/hosting/stage.test.mjs` reports 2 passed.
- `npm run check` prints `[check] PASSED`.
- `JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home npm run e2e:fast -- e2e/specs/landing.spec.ts` reports 5 passed.
- `python3 /Users/e/.config/opencode/backup-2026-12-22_185759/skills/redteam/scripts/check_critique.py docs/critique/2026-12-30_LandingSeoPremise.md` prints PASS.
- `python3 /Users/e/.config/opencode/scripts/lint-markdown.py docs/discovery/DISCOVERY.md docs/critique/2026-12-30_LandingSeoPremise.md docs/handoffs/2026-12-30_LandingSeoPremise.md` is clean.
- `npm start` on port 4200 shows the landing at `/` with no footer and the Angular noindex shell at `/signin`. Kill any stale `ng serve` process first.

## Open Risks And Blockers

- Full `npm run e2e:gate` has not run. Only `npm run check` and the chromium landing spec passed.
- Nothing is committed or pushed. Live prod still serves the old feature-list landing from `26.12.28`.
- Search Console state is unverified. Temporary removal, sitemap state, and indexing request need human confirmation.
- The public GitHub repo and git history retain screenshots and feature copy even after removal unless the repo becomes private. Compiled app bundles still expose feature labels.
- Trimming the sitemap while live prod serves one can leave Search Console reading `app.html` HTML as a sitemap through the catch-all rewrite. Resolve before deploy.
- The trim must still satisfy the accepted dev policy of crawlable noindex plus `X-Robots-Tag` on all dev responses including assets.
- Ledger is near the 16 KB cap, so compact old lines before adding findings on the next touch.
