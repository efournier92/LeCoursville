# Family Trees Rename Handoff

Date: 2026-12-22. Branch: `main`. Repo: `/private/mnt/bnk/cs/lecoursville`.

## Current State

- Rename executed on 2026-12-22. This handoff began as a work order and now records final paths and results.
- Owner decision: the live feature name is **Family Trees**, replacing **Family Explorer** everywhere live, including user-facing copy, routes, Admin, code identifiers, tests, scripts, and the RTDB node.
- Prior work is uncommitted in the working tree, including family explorer polish and auth return flow. See `docs/handoffs/2026-12-22_FamilyExplorerPolishAndAuthReturn.md` and discovery entries `D-20261222-01` through `D-20261222-05`.
- The working tree also contains unrelated pre-existing admin, media, photo, calendar, rules, and docs edits. Leave them untouched and do not mix them into this rename.
- Prior baseline before the rename was green: `npm run check` passed 127 files and 1112 tests, and 162 focused e2e tests passed. Full `npm run e2e:gate` was not run.
- No commit, push, or deploy was performed.

## Final Result (2026-12-22)

- Final member paths: `src/app/components/family-trees/` with `FamilyTreesModule` and `FamilyTreesComponent`, plus `src/app/services/family-trees.service.ts`. Single-tree domain helpers `family-tree.model.ts` and `family-tree-node.component.ts` stay singular.
- Final admin paths: `src/app/components/admin-family-trees/` and `src/app/components/admin-family-trees-upload-dialog/`, with `AdminFamilyTreesComponent` and `AdminFamilyTreesUploadDialogComponent`.
- Canonical routes: `/family-trees/:familyId` and `/admin/family-trees`. Legacy redirects: `/family-explorer/:familyId` and `/admin/family-explorer`, preserving params and query strings. Legacy `returnUrl` and pending `authReturnUrl` values land on `/family-trees/:familyId`.
- RTDB node: `familyTrees` in rules, services, seeds, scripts, and tests.
- E2E specs: `e2e/specs/family-trees.spec.ts` and `e2e/specs/admin-family-trees.spec.ts`.
- Verification: `npm run check` exited 0 with 127 files and 1113 tests. Focused e2e exited 0 with 281 passed. Legacy Explorer search shows only allowed redirect, legacy returnUrl, historical docs, and rename-doc hits. Singular Family Tree scan shows only single-tree domain types. Markdown lint clean.
- Starting-state divergence: the initial search found 240 hits across 52 files, not roughly 144 across 49.
- Discovery: added `D-20261222-06` and `D-20261222-07`, archived `D-20261206-05` and `D-20261206-04` to stay under the 8 KB index cap.
- Owner follow-up: old familyExplorer RTDB data is disposable. No data copy, transitional rules, or legacy node retention is needed. Deploy the familyTrees app and rules together. No commit, push, deploy, or live database operation was performed by this session.

## Key Decisions And Constraints

- Canonical member route: `/family-trees/:familyId`.
- Canonical admin route: `/admin/family-trees`.
- Keep old shared links working. Redirect `/family-explorer/:familyId` to `/family-trees/:familyId` and `/admin/family-explorer` to `/admin/family-trees`, preserving params and query strings. Previously shared links and in-flight `returnUrl` values must still land on the new route after auth.
- Rename the RTDB node from `familyExplorer` to `familyTrees` in repo code, rules, seeds, scripts, and tests. Old `familyExplorer` data is disposable per owner decision, so no data migration or legacy node retention is needed. Do not touch live Firebase projects or databases.
- Do not rename the separate media explorer (`MediaExplorerComponent`, `/media/explorer`). It is unrelated.
- Do not rewrite historical records: `docs/critique/**`, `docs/discovery/archive/**`, older handoffs, dated specs, and `database-rules/2026-11-08/*.json` snapshots stay as history. Add a new decision entry instead.
- Keep archive terminology where it is generic domain language, such as `archiveId`, "Upload Archive", and archive payload fields. Rename only names that carry `Explorer` or `explorer`.
- No feature flag id exists for this feature. The member route is guarded by `AuthGuardService` and `ApprovedGuardService`. The admin route is super-admin only.
- Rename feature-owned selectors, test ids, CSS class prefixes, and symbols, not just visible copy.

## Rename Inventory

### App Shell, Routes, Auth

- `src/app/app-routing.module.ts:91-96`: comment, `path: 'family-explorer/:familyId'`, lazy import `FamilyExplorerModule`. Add legacy redirect routes here. Prefer a redirect function so `:familyId` and query params survive, and verify old signed-out links run the new route guards.
- `src/app/app.component.ts:39,267-268`: comment, prefix check, and context link title `Family Explorer`. The active nav context link should read `Family Tree` and match `/family-tree/`.
- `src/app/components/auth/auth.component.ts:152`: family return note detection checks `/family-explorer/`. Support the new prefix, and keep legacy prefix recognition if old `returnUrl` values can arrive before redirect.
- `src/app/services/approved-guard.service.ts:32`: pending return-url check uses `/family-explorer/`. Update to `/family-tree/` and note legacy behavior if needed.
- `src/app/services/routing.service.ts`: verify no hard-coded family explorer path remains. None matched the inventory on 2026-12-22.

### Member Feature Module

- Move `src/app/components/family-explorer/` to `src/app/components/family-tree/`.
- Rename `family-explorer.component.ts`, `.html`, `.scss`, `.spec.ts` to `family-tree.component.*`.
- Rename `family-explorer.module.ts` to `family-tree.module.ts` and `FamilyExplorerModule` to `FamilyTreeModule`.
- Rename `FamilyExplorerComponent` to `FamilyTreeComponent`, selector `app-family-explorer` to `app-family-tree`, and update `src/app/app-routing.module.ts`.
- Rename service `src/app/services/family-explorer.service.ts` to `family-tree.service.ts`, plus its spec.
- Rename `FamilyExplorerService` to `FamilyTreeService`, `FamilyExplorer` to `FamilyTree`, and `FamilyExplorerListItem` to `FamilyTreeListItem`.
- Update imports in `family-chart.component.ts`, `family-panel.component.ts`, `family-tree-node.component.ts`, `family-tree.model.ts`, and their specs.
- Rename feature-owned test ids: `family-explorer-page` to `family-tree-page`, `family-explorer-empty` to `family-tree-empty`, and admin `family-explorer-loading` to `family-tree-loading`.
- Rename feature-owned CSS classes `.explorer-page`, `.explorer-content`, `.explorer-context-row`, `.explorer-search`, `.explorer-hint`, `.explorer-body`, `.explorer-drawer` to `.family-tree-*` equivalents. Update every template and spec reference.
- Internal component field names such as `explorer` and `explorers` can become `familyTree` and `familyTrees` if the diff stays contained. Update templates and unit specs.

### Admin Feature

- Move `src/app/components/admin-family-explorer/` to `src/app/components/admin-family-tree/`.
- Move `src/app/components/admin-family-explorer-upload-dialog/` to `src/app/components/admin-family-tree-upload-dialog/`.
- Rename `AdminFamilyExplorerComponent` to `AdminFamilyTreeComponent`, `AdminFamilyExplorerUploadDialogComponent` to `AdminFamilyTreeUploadDialogComponent`, `AdminFamilyExplorerUploadDialogData` to `AdminFamilyTreeUploadDialogData`, and `AdminFamilyExplorerUploadDialogResult` to `AdminFamilyTreeUploadDialogResult`.
- Rename selectors `app-admin-family-explorer` and `app-admin-family-explorer-upload-dialog`, plus template and style filenames.
- `src/app/components/admin-family-explorer/admin-family-explorer.component.html:2,41`: page toolbar title `Family Explorer` becomes `Family Tree`, loading test id becomes `family-tree-loading`.
- `src/app/admin/admin-nav.ts:10,52`: `ADMIN_ROUTE.familyExplorer` becomes `familyTree: 'family-tree'`, nav key `familyExplorer` becomes `familyTree`, label becomes `Family Tree`.
- `src/app/admin/admin-nav.spec.ts:34,44`: update expected content keys and denied keys.
- `src/app/components/admin/admin.module.ts:25-26,110-112,160-161`: imports, `ADMIN_ROUTE.familyTree`, component declarations.
- `src/app/admin/admin-nav.ts` route uses super-only. Add the old admin redirect so bookmarked `/admin/family-explorer` reaches the new guarded page.

### Data Path And Scripts

- `database.rules.json:3`: rename node key `familyExplorer` to `familyTree`. Keep read/write rules behavior identical.
- `functions/src/admin-analytics-summary.ts:131`: sample top-page label `/family-explorer` becomes `/family-tree`.
- `scripts/e2e/seed.mjs:535-623` and `scripts/e2e/seed-fixtures.mjs:2`: seed the `familyTree` node, update variable names and comments.
- `scripts/dev-seed/index.mjs:46,184,386,394`: replace `familyExplorer` tree keys with `familyTree`. Decide whether `summary.familyArchives` stays as legacy summary wording. Do not widen scope beyond explorer naming without asking.
- `scripts/family/upload-people.mjs:3,64,83`: comment, service path reference, and RTDB path `familyTree/${values.family}`.
- `scripts/mobile/routes.mjs:45,104-105`: public and admin paths and screenshot slugs become family-tree names.
- `scripts/prod/smoke.mjs:28`: deep route becomes `/family-tree/archive-1`.

### Unit And E2E Tests

- Rename `e2e/specs/family-explorer.spec.ts` to `e2e/specs/family-tree.spec.ts` and update every route, test id, and description.
- Rename `e2e/specs/admin-family-explorer.spec.ts` to `e2e/specs/admin-family-tree.spec.ts`. Update route, toolbar title, RTDB node reads and writes, test names, and comments.
- `e2e/specs/auth.spec.ts:155-200`: update deep-link path and `returnUrl` regex to `/family-tree/archive-1`. Add a legacy-link case if redirects are implemented.
- `e2e/specs/nav.spec.ts:35-36,339-377`: label and path assertions for the active `Family Tree` context link. Keep the assertion that it is absent on other routes.
- `e2e/specs/pending-membership.spec.ts:161-175`: title, path, and remembered return url.
- `e2e/specs/dark-mode.spec.ts:525-616`: route, `family-tree-page` test id, admin route.
- `e2e/specs/admin-consistency.spec.ts:73-74`, `e2e/specs/admin.spec.ts:159`, `e2e/specs/admin-content.spec.ts:105,910`, `e2e/specs/admin-roles.spec.ts:59`, `e2e/specs/loading.spec.ts:39,113`: path, title, nav key, and `admin-nav-link-familyExplorer` to `admin-nav-link-familyTree`.
- `e2e/specs/security.spec.ts:293,450-488` and `e2e/specs/rules.spec.ts:830-845`: route allowlists and every `familyExplorer` RTDB probe become `familyTree`.
- `src/app/app.component.spec.ts:87-97`, `src/app/components/navbar-links/navbar-links.component.spec.ts:109-110`, `src/app/services/auth-guard.service.spec.ts:15,64,67`, `src/app/services/approved-guard.service.spec.ts:39,50,56`, `src/app/services/auth.service.spec.ts:45-47`, and all `family-explorer` unit specs.
- Keep `family-context`, `family-roots`, `family-chart`, `family-panel`, `family-node-*`, `family-root-*`, `family-unit-*` unless renamed under the feature class prefix. They encode the family tree data, not the product name. Be consistent if you rename them.

## Next Actions

1. Run the starting-state commands below. Confirm branch, dirty worktree, and occurrence counts. Do not revert unrelated edits.
2. Add legacy redirects for member and admin routes. Update auth return handling so old and new shared links land on `/family-tree/:familyId` after sign-in, sign-up, or pending approval.
3. Move and rename the member module, admin module, upload dialog, service, specs, selectors, test ids, and feature CSS prefix. Use `git mv` where possible so history follows the files.
4. Rename the app shell context link, admin nav key and label, guards, and tests.
5. Rename the RTDB node to `familyTree` in rules, seeds, fixtures, scripts, and tests. Do not run anything against dev or prod databases.
6. Update scripts, functions fixture data, and focused specs. Add redirect coverage for old member link, old admin link, and old `returnUrl` values.
7. Run the verification commands. Classify every remaining search hit. Only these are allowed to remain: redirect definitions and redirect tests, legacy `returnUrl` compatibility, production migration notes, and untouched historical docs or snapshots.
8. Add a new discovery entry superseding the label in `D-20261222-01` and `D-20261222-04` without rewriting those entries. Update this handoff with final paths and results. Do not commit, push, or deploy unless the owner asks.

## Verify Commands

Starting state:

```bash
git -C /private/mnt/bnk/cs/lecoursville branch --show-current
git -C /private/mnt/bnk/cs/lecoursville status --short
rg -n "Family Explorer|family-explorer|familyExplorer|FamilyExplorer" /private/mnt/bnk/cs/lecoursville/src /private/mnt/bnk/cs/lecoursville/e2e /private/mnt/bnk/cs/lecoursville/scripts /private/mnt/bnk/cs/lecoursville/functions /private/mnt/bnk/cs/lecoursville/database.rules.json
```

Expected: branch `main`, dirty worktree from prior work, and roughly 144 current hits across 49 files before redirects and historical exclusions.

Finish gate:

```bash
cd /private/mnt/bnk/cs/lecoursville && npm run check
```

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export PATH=/opt/homebrew/opt/openjdk@21/bin:$PATH
npm run e2e:fast -- e2e/specs/auth.spec.ts e2e/specs/nav.spec.ts e2e/specs/family-tree.spec.ts e2e/specs/admin-family-tree.spec.ts e2e/specs/admin-consistency.spec.ts e2e/specs/admin.spec.ts e2e/specs/admin-content.spec.ts e2e/specs/admin-roles.spec.ts e2e/specs/dark-mode.spec.ts e2e/specs/loading.spec.ts e2e/specs/pending-membership.spec.ts e2e/specs/rules.spec.ts e2e/specs/security.spec.ts
```

Expected: `npm run check` exits 0 and all renamed and affected e2e specs pass. Run `npm run e2e:gate` before shipping if time allows.

Final search:

```bash
rg -n "Family Explorer|family-explorer|familyExplorer|FamilyExplorer" /private/mnt/bnk/cs/lecoursville -g '!node_modules' -g '!dist' -g '!.git' -g '!docs/critique/**' -g '!docs/discovery/archive/**' -g '!docs/handoffs/2026-10-*' -g '!docs/handoffs/2026-11-*' -g '!docs/handoffs/2026-12-13_*' -g '!docs/handoffs/2026-12-15_*' -g '!docs/handoffs/2026-12-22_FamilyExplorerPolishAndAuthReturn.md' -g '!docs/specs/**' -g '!database-rules/2026-11-08/**'
```

Expected: only redirect routes, redirect tests, legacy `returnUrl` handling, migration notes, and files that intentionally document the rename.

```bash
python3 /Users/e/.config/opencode/scripts/lint-markdown.py docs/handoffs/2026-12-22_FamilyTreeRename.md docs/discovery/DISCOVERY.md docs/discovery/archive/D-20261206-06.md
```

Expected: markdown lint clean.

## Open Risks And Blockers

- Owner confirmed nothing useful was live under `familyExplorer`, so old RTDB data is disposable. No migration, data copy, or legacy node retention is required. Deploy the `familyTrees` app and rules together. This task edits repo files only and performed no live database operation.
- Existing shared links `/family-explorer/:familyId` and `/admin/family-explorer` may already be in messages or bookmarks. Redirects are required, not optional.
- Pending sign-up sessions may hold an old `/family-explorer/...` value in `sessionStorage` under `authReturnUrl`. Redirect handling must convert that to the new route after approval.
- Deploy the `familyTrees` app and rules together so cached bundles and rules stay consistent. Old `familyExplorer` data can be removed after cutover.
- `docs/discovery/DISCOVERY.md` is at the 8 KB cap. Archive another oldest entry before adding more entries after `D-20261222-05`.
