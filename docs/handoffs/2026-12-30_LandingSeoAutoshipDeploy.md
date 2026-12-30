# Landing SEO Autoship And Deploy Handoff

Date: 2026-12-30. Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `2026-12-30` at `79261927`. Local `main` and `origin/main` also sit at `79261927`.

## Goal

Finish the accepted 2026-12-30 landing redteam changes, autoship the full working tree to `main`, run the full e2e gate, deploy Dev then Prod, verify the live sites, and record the outcome. Owner directed autonomous autoship and deploy in this session.

## Current State

Done:

- Fresh redteam of the static landing premise converged. Ledger `docs/critique/2026-12-30_LandingSeoPremise.md` has findings `C-20261230-01` through `C-20261230-48`, 40 addressed and 8 rejected, 0 open or escalated. `check_critique.py` passes. Size is 16,129 bytes against the 16 KB cap.
- Discovery entries `D-20261230-09`, `D-20261230-10`, and `D-20261230-11` record the fresh decisions and outcome. `docs/discovery/DISCOVERY.md` is 7,981 bytes and markdown lint clean.
- `docs/handoffs/2026-12-30_LandingSeoPremise.md` describes the premise, findings, and post-deploy GSC follow-ups.
- Verify commands passed on the dirty tree: `node --test scripts/hosting/stage.test.mjs` 2 passed, `npm run check` printed `[check] PASSED` with 135 files and 1221 tests, landing e2e 5 passed, critique check PASS, markdown lint clean, and `npm start` served the landing at `/` and the noindex shell at `/signin` after killing a stale `ng serve` process on port 4200.
- No application code changes were made during the fresh redteam. No commit, push, or deploy ran.
- Host tools are ready: `gh` is authenticated as `efournier92`, and `firebase projects:list` works. `/tmp/firebase-adc.json` is currently missing.

Current git state:

- Branch `2026-12-30` at `79261927`, equal to `main` and `origin/main`, 0 ahead and 0 behind.
- Staged: `scripts/hosting/landing.html`, `e2e/specs/landing.spec.ts`.
- Modified unstaged: `angular.json`, `scripts/deploy.sh`, `scripts/hosting/robots.dev.txt`, `scripts/hosting/stage.test.mjs`, `docs/discovery/DISCOVERY.md`.
- Untracked: `scripts/hosting/dev-proxy.cjs`, `docs/critique/2026-12-30_LandingSeoPremise.md`, `docs/handoffs/2026-12-30_LandingSeoPremise.md`, `docs/handoffs/2026-12-30_LandingSeoAutoshipDeploy.md`, and three `docs/discovery/archive/D-20261213-0*.md` files.
- `package.json` version is `26.12.28`. Latest tag is `26.12.28` at `84c6bc0d`. Tag `26.12.30` does not exist yet.
- Live prod still serves the old feature-list landing from release `26.12.28`. The current branch is unshipped.

Not done:

- The accepted landing redteam trim and fixes are still unimplemented in the working tree.
- No autoship, full gate, deploy, or live smoke ran for this tree. Full `npm run e2e:gate` has not run on the current diff.

## Key Decisions And Constraints

- Owner decisions from the fresh redteam are recorded in `docs/critique/2026-12-30_LandingSeoPremise.md` and `D-20261230-09` through `D-20261230-11`.
- Keep a minimal prod-only indexable signpost at `/` with static HTML and `WebSite` JSON-LD to hold site-name/SERP presence. Trim unearned machinery: one-URL sitemap, `scripts/hosting/dev-proxy.cjs`, and heavy staging and assert layers.
- Widen privacy scope for fixable exposures: remove or scrub `src/assets/img/screenshots/Screenshot_Calendar.png`, `Screenshot_Contacts.png`, README feature and demo references, and bare `firebase deploy` instructions, then add `X-Robots-Tag: noindex, noimageindex` to non-HTML assets. Accept compiled bundle labels as inherent unless the repo and app go private.
- Keep footer removed and the private-family cue meta-only.
- Delete the localStorage redirect script at `scripts/hosting/landing.html:22-27` and the signed-in `/` e2e test at `e2e/specs/landing.spec.ts:52-59`. Signed-in visitors see the signpost, click Sign In once, and the app routes to the promoted route.
- Dev policy stays crawlable noindex. Add `X-Robots-Tag: noindex, noimageindex` to all dev responses including assets. Do not restore `Disallow`.
- Fix cache headers in `firebase.json:9-18`. Header rules match request paths before rewrites, so `/`, `/signin`, and deep links miss the existing no-cache rules.
- Guard `JSON.parse` in `src/app/services/auth.service.ts:468-470`. Corrupt cached user JSON currently breaks `/signin` boot.
- Add `**/assets/e2e-fixtures/**` to `firebase.json` ignore. Do not leave bare `firebase deploy` as a documented deploy path because `firebase.json` wires open `storage.rules`.
- Deleting the prod sitemap conflicts with live prod currently serving `/sitemap.xml` from `26.12.28`. The catch-all rewrite at `firebase.json:29-34` would return `app.html` as 200 HTML for a missing sitemap. Add explicit handling or do not ship the trim until that is resolved.
- Search Console needs a human verify-first step. If the landing stays indexable, cancel any temporary removal and request indexing for `https://lecoursville.com/`. Handle sitemap state consistently with the trim.
- Use `ship-changes` in `autoship` mode with the explicit cue "autoship". Stage untracked files explicitly. Do not use `git add -A` or `git add .` if the git guard blocks it. Never commit credentials.
- Never deploy from a dirty tree. `scripts/deploy.sh` has no clean-tree check (`D-20261222-12`). Commit and push everything first.
- Autoship to `main` first. `deploy.sh` requires `main` for production and only warns for dev.
- Full gate on the exact `main` HEAD before deploy. Never set `E2E_FORCE=1` over a red gate. Owner directed non-interactive sign-off, so `E2E_APPROVED=1` is authorized. Use `SKIP_GATE=1` only after a fresh green gate on the exact same HEAD.
- Deploy Dev before Prod. `deploy:dev` bumps `package.json` to the date-based version and commits `Release <version>` on `main`. Prod must gate that release commit, not the pre-deploy merge commit.
- `deploy.sh` pushes only the tag. Push `main` yourself after the release commit and after any docs commit.
- Prod deploy leaves the Firebase CLI default on `lecoursville`. Restore `lecoursville-dev` and confirm `.firebaserc` is clean.
- Prod preflight, backup, and smoke need Admin SDK ADC. Derive it with the recipe in `docs/handoffs/2026-12-05_ProductionDeployNextSteps.md:33-52` and export `GOOGLE_APPLICATION_CREDENTIALS` plus `CLOUDSDK_AUTH_ACCESS_TOKEN` in the shell only. Never write credentials into the repo. The 2026-12-28 deploy skipped preflight and backup with owner approval because ADC was missing.
- Leave the three stale linked worktrees from 2026-12-17 untouched.

## Next Actions

1. Run the Verify Commands and report any divergence before proceeding.
2. Apply the accepted landing redteam trim and fixes before autoship unless the owner explicitly narrows scope.
   - Keep `scripts/hosting/landing.html` minimal with meta-only cue and `WebSite` JSON-LD. Remove the localStorage redirect script.
   - Delete `scripts/hosting/dev-proxy.cjs` and `proxyConfig` in `angular.json:156`.
   - Remove the sitemap chain from `scripts/hosting/sitemap.xml`, `robots.prod.txt`, `stage.mjs`, `deploy.sh`, and tests. Simplify staging and heavy asserts while preserving the accepted dev crawlable noindex plus `X-Robots-Tag` policy.
   - Remove or move `src/assets/img/screenshots/`. Scrub `README.md:121,129` and the demo feature prose. Remove or guard the bare deploy instructions in `README.md:195-198`.
   - Add `X-Robots-Tag` headers for non-HTML assets and ignore `**/assets/e2e-fixtures/**` in `firebase.json`.
   - Fix no-cache coverage for `/` and rewritten routes in `firebase.json`.
   - Guard `JSON.parse` in `src/app/services/auth.service.ts:468-470`.
   - Update tests for copy allowlist, exact robots content, header assertions, localStorage behavior removal, and dev stage coverage. Update deploy validation so the built production content is checked after rebuild.
   - Resolve `/sitemap.xml` behavior on prod before shipping the sitemap removal. Verify it returns 404 or an intentional response rather than `app.html` 200.
   - Run `node --test scripts/hosting/stage.test.mjs`, `npm run check`, and the focused landing e2e until green. Update discovery only if needed and keep it under 8 KB.
3. Autoship the full working tree to `main`.
   - Load the `ship-changes` skill and run it in `autoship` mode on `/private/mnt/bnk/cs/lecoursville` with the literal cue "autoship".
   - Chunk all dirty and untracked work by intent, including both handoffs, the ledger, discovery updates, archive files, hosting scripts, tests, and `angular.json`.
   - Use PR base `main` or fast-forward as the skill allows. Push the branch, merge to `main`, delete the branch if created, switch to `main`, and pull fast-forward.
   - Confirm `git status --porcelain` is empty, `main` equals `origin/main`, and every changed path is in the merge commit.
4. Run the full gate on the exact `main` HEAD.

```bash
cd /private/mnt/bnk/cs/lecoursville
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export PATH=/opt/homebrew/opt/openjdk@21/bin:$PATH
npm run e2e:gate
```

   Expect theme check, PII canary, prod storage rules pass, unit tests (at least 135 files and 1221 tests), functions build and tests, rules, chromium, webkit, and firefox all green. Budget about 45 minutes. If a browser flakes, check for a stale seed or Playwright process, rerun the failing spec in isolation, then rerun the full gate. Fix real failures, commit to `main`, push, and re-gate. Do not override a red gate.
5. Deploy Dev from clean `main` with a fresh green gate on the exact same HEAD.

```bash
cd /private/mnt/bnk/cs/lecoursville
E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev
git push origin main
npm run prod:smoke -- --project lecoursville-dev --url https://lecoursville-dev.web.app
curl -sI https://lecoursville-dev.web.app/
curl -sI https://lecoursville-dev.web.app/assets/img/screenshots/Screenshot_Contacts.png
curl -s https://lecoursville-dev.web.app/robots.txt
```

   Expect a `Release 26.12.30` commit on `main` if run on 2026-12-30, otherwise the date-based release version. Expect bundle identity OK, dev deploy success, and green dev smoke. Verify dev shows the minimal signpost with meta-only cue, no footer, no old feature copy, the accepted dev robots or X-Robots-Tag policy, and screenshot assets removed or blocked.
6. Prepare ADC and run prod preflight plus backup before any prod write.

```bash
cd /private/mnt/bnk/cs/lecoursville
node -e "const fs=require('fs'),os=require('os');const c=require(os.homedir()+'/.config/configstore/firebase-tools.json');const api=require('./node_modules/firebase-tools/lib/api.js');const adc={type:'authorized_user',client_id:api.clientId(),client_secret:api.clientSecret(),refresh_token:c.tokens.refresh_token};fs.writeFileSync('/tmp/firebase-adc.json',JSON.stringify(adc));fs.chmodSync('/tmp/firebase-adc.json',0o600)"
export GOOGLE_APPLICATION_CREDENTIALS=/tmp/firebase-adc.json
export CLOUDSDK_AUTH_ACCESS_TOKEN=$(gcloud auth application-default print-access-token)
npm run prod:preflight
npm run prod:backup
```

   Read every FAIL and WARN. Do not write data unless preflight requires an approved idempotent step. Record the backup path. If ADC derivation fails, stop and get an explicit owner decision before skipping preflight or backup.
7. Deploy Prod from the release HEAD created by Dev deploy.

```bash
cd /private/mnt/bnk/cs/lecoursville
E2E_APPROVED=1 npm run deploy:prod
```

   This runs the full gate on the release HEAD, bumps only if the version differs, builds and validates prod, deploys hosting, functions, database, and `storage.rules.prod`, then creates and pushes tag `26.12.30` or the actual release tag. If you have just passed a fresh full gate on this exact release HEAD, `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:prod` is allowed. Expect `validate_bundle_config prod` OK and no `E2E_FORCE`.
8. Run post-deploy verification.

```bash
cd /private/mnt/bnk/cs/lecoursville
git push origin main
npm run prod:smoke
npm run prod:preflight
npx firebase use lecoursville-dev
git diff --quiet .firebaserc && echo "firebaserc clean"
curl -sI https://lecoursville.com/
curl -s https://lecoursville.com/robots.txt
curl -sI https://lecoursville.com/signin
curl -sI https://lecoursville.com/sitemap.xml
git status --porcelain
git log --oneline -5
git tag --points-at HEAD
```

   Expect green prod smoke and only known preflight differences, both sites reachable, minimal prod landing with no footer and no old feature copy, `/signin` noindex shell, deliberate `/sitemap.xml` response, clean tree, `origin/main` matching, and the release tag on HEAD. Confirm `/` has no-cache and the expected assets have `X-Robots-Tag`.
9. Verify Search Console state and record human follow-ups. With the landing retained indexable, cancel any temporary removal and request indexing for `https://lecoursville.com/`. Align sitemap state with the final implementation. Record any step that needs owner access.
10. Update records and push.
    - Write `docs/handoffs/2026-12-30_LandingSeoAutoshipDeployOutcome.md` with gate counts, release commit, tag, dev and prod deploy results, smoke results, backup path, and follow-ups. Alternatively update this handoff in place with an outcome section.
    - Add a deploy log row to `docs/runbooks/2026-12-05_ProductionDeploy.md`.
    - Add discovery entries only if they carry durable value. Keep `docs/discovery/DISCOVERY.md` under 8 KB by archiving or removing an already archived line first.
    - Commit docs, push `main`, and confirm `git status --porcelain` is empty and `origin/main` matches.

## Verify Commands

```bash
cd /private/mnt/bnk/cs/lecoursville
git branch --show-current                      # 2026-12-30 before autoship, main after
git rev-parse --short HEAD                     # 79261927
git rev-parse --short origin/main              # 79261927
git status --short                             # staged, modified, and untracked paths listed above
node -p "require('./package.json').version"    # 26.12.28 before deploy
git tag --points-at HEAD                       # empty
git tag --list '26.12.30'                      # empty
node --test scripts/hosting/stage.test.mjs     # 2 passed
npm run check                                  # PASSED, 135 files, 1221 tests
JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home npm run e2e:fast -- e2e/specs/landing.spec.ts  # 5 passed
python3 /Users/e/.config/opencode/backup-2026-12-22_185759/skills/redteam/scripts/check_critique.py docs/critique/2026-12-30_LandingSeoPremise.md  # PASS
python3 /Users/e/.config/opencode/scripts/lint-markdown.py docs/discovery/DISCOVERY.md docs/critique/2026-12-30_LandingSeoPremise.md docs/handoffs/2026-12-30_LandingSeoPremise.md docs/handoffs/2026-12-30_LandingSeoAutoshipDeploy.md  # clean
test -f /tmp/firebase-adc.json && echo adc-present || echo adc-missing  # missing at handoff
gh auth status
firebase projects:list
```

## Open Risks And Blockers

- The accepted redteam changes are not implemented yet. Autoship of the current tree alone would leave the pending trim, X-Robots-Tag, cache header, exposure, and auth guard findings unresolved.
- Full `npm run e2e:gate` has never run on this tree. Only `npm run check` and the focused landing spec passed.
- ADC is missing at handoff time. Prod preflight, backup, and smoke fail without it. Account for the 2026-12-28 precedent where the owner approved skipping preflight and backup because credentials were unavailable.
- Removing the prod sitemap while live prod serves `/sitemap.xml` risks Search Console reading `app.html` 200 HTML through the catch-all rewrite. Resolve before deploying.
- `deploy:dev` creates the release commit. Prod must gate and deploy that commit.
- `deploy.sh` pushes only the tag. Push `main` after the release commit and after any outcome docs commit.
- Deploying prod switches the Firebase CLI default to `lecoursville`. Restore `lecoursville-dev` and confirm `.firebaserc` is clean.
- `docs/discovery/DISCOVERY.md` is near its 8 KB cap and the ledger is near its 16 KB cap. Archive or compact before adding entries.
- Public GitHub history and compiled bundles still expose feature labels and screenshots unless the owner makes the repo private or accepts the residual exposure.
- Live prod still serves the old feature-list landing until this deploy completes.
- Linked worktrees for the 2026-12-17 branches hold stale dirty files. Do not touch or delete them.

## Related Docs And Discovery

- `docs/handoffs/2026-12-30_LandingSeoPremise.md`
- `docs/critique/2026-12-30_LandingSeoPremise.md`
- `docs/discovery/DISCOVERY.md` entries `D-20261230-09`, `D-20261230-10`, `D-20261230-11`, and deploy trap `D-20261222-12`
- `docs/handoffs/2026-12-05_ProductionDeployNextSteps.md`
- `docs/runbooks/2026-12-05_ProductionDeploy.md`
- `docs/handoffs/2026-12-28_AutoshipDeployOutcome.md`
- `docs/handoffs/2026-12-23_OvernightAutoshipDeploy.md`
