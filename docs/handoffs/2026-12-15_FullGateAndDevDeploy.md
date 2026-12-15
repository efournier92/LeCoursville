# Full Gate And Dev Deploy Handoff

Date: 2026-12-15. Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `main`.

## Current State

- `2026-12-12_ProdPolishes` was squash merged into `main` as `8389aadf` through PR #80.
- The local and remote feature branches are deleted and `main` tracks `origin/main` cleanly at `8389aadf`.
- Working tree is clean on `main` except this untracked handoff file.
- The last full `npm run e2e:gate` ran at `a1b94db4`. The follow-up commits in the merged head have not run the full gate yet.
- Session checks passed: `npm run check` (124 files, 1075 tests), `npm --prefix functions test` (365 tests), and targeted e2e (54 passed).

## Key Decisions

- Media and album visibility uses one `isPublic` flag with `publicMedia`, `onMediaPublic`, and `getPublicAlbums` (D-20261214-02).
- `familyExplorer` is approved-only at route guards and RTDB rules. There is no public read path, `living` flag, or redaction (D-20261214-01).
- No repo media backfill script remains. The owner sets `isPublic: true` on existing media manually after deploy.
- `deleteUser` is super-only and removes the Auth account plus `users/{uid}` while logging `recoveryAudit`.
- Media upload forms order Public first, start Advanced open, and place Duration in Details.
- Toolbars use Search instead of Filter.

## Next Actions

1. Commit and push this handoff so the tree is clean before the gate and deploy (`git add docs/handoffs/2026-12-15_FullGateAndDevDeploy.md && git commit -m "Add Full Gate And Dev Deploy Handoff" && git push origin main`).
2. Run the full gate on `main` at `8389aadf`.
   - `export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home`
   - `npm run e2e:gate`
   - Expected: theme and PII checks pass, unit and functions suites pass, storage-prod and rules pass, and chromium, WebKit, and Firefox all pass.
3. Deploy to dev after a green gate.
   - Interactive: `npm run deploy:dev` and approve the sign-off prompt.
   - Non-interactive: `E2E_APPROVED=1 npm run deploy:dev`.
   - If the gate just passed on this HEAD: `E2E_APPROVED=1 SKIP_GATE=1 npm run deploy:dev`.
   - The script bumps `package.json` to `26.12.15`, commits `Release 26.12.15` on `main`, builds the dev bundle, deploys hosting, functions, database, and storage rules to `lecoursville-dev`, and leaves the Firebase CLI on `lecoursville-dev`.
4. Push the release commit if the dev deploy created `Release 26.12.15` with `git push origin main`.
5. Run post-deploy dev checks.
   - `npm run prod:smoke -- --project lecoursville-dev --url https://lecoursville-dev.web.app`
   - Confirm signed-out and pending users cannot read `familyExplorer`, `media`, `photos`, or `photoAlbums` directly.
   - Confirm pending sees `publicMedia` and public albums through the callables.
   - Confirm an approved member opens `/family-explorer/archive-1` after sign-in.
   - Confirm an admin reload picks up the `admin` claim and `userUploads` works.
   - Confirm the admin delete-user flow removes the Auth account on dev.
6. Tell the owner to set `isPublic: true` on existing dev media if the dev archive should show public media. Existing media stays non-public until then.

## Verify Commands

- `git status -sb` should show `main` tracking `origin/main` with only this handoff untracked before action 1.
- `git log --oneline -1` should show `8389aadf` before the dev release commit.
- `git branch -a | rg 2026-12-12_ProdPolishes` should print nothing.
- `gh pr view 80 --json state --jq .state` should print `MERGED`.

## Open Risks And Blockers

- The full gate has not run on `8389aadf`. Any failure must be fixed and re-gated before deploy.
- `deploy:dev` requires a clean tree, Firebase CLI authentication, and interactive sign-off or `E2E_APPROVED=1`.
- `deploy:dev` mutates `main` with a `Release 26.12.15` version commit.
- Photo and video bytes remain reachable by tokenized URL. Visibility gates metadata only.
- Approved members can read an unpublished family at the database rule level, though the component hides it unless `published === true`.
- Existing media has no `isPublic` field until the owner sets it manually.
- Existing admin sessions need a reload to pick up the `admin` claim.
