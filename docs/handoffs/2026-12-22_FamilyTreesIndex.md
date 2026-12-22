# Family Trees Index Handoff

Date: 2026-12-22. Branch: `main`. Repo: `/private/mnt/bnk/cs/lecoursville`.

## Goal

Bare `/family-trees` shows an approved member a card index of available family trees. When none are available it shows a friendly empty state.

## What Shipped

- New `familyTreeIndex` RTDB node with approved-member read (`roles/user`) and super-admin write (`roles/super`). The `familyTrees` root stays super-only so members still cannot list raw archives.
- `FamilyTreesService.listTreeIndex()` reads the index. `FamilyTreesService.ingest()` now writes `familyTrees/<id>` and `familyTreeIndex/<id>` atomically via `updateRoot`.
- Bare `/family-trees` loads `FamilyTreesModule`. The module owns `''` (`FamilyTreesIndexComponent`) and `:familyId` (`FamilyTreesComponent`).
- Index lists published entries only, sorted by title. Cards link to `/family-trees/<id>` and show people count and updated date. Loading skeleton, `app-load-error` retry, and a friendly `No family trees yet` empty state are included.
- The active context link, auth return note, and approved guard recognize bare `/family-trees` and legacy bare `/family-explorer`. Existing deep-link redirects are preserved.
- E2E seed, dev seed, and `scripts/family/upload-people.mjs` keep the index in sync.

## Files

- Data and rules: `src/app/services/family-trees.service.ts`, `src/app/services/family-trees.service.spec.ts`, `database.rules.json`.
- Member UI and routing: `src/app/app-routing.module.ts`, `src/app/components/family-trees/family-trees.module.ts`, `src/app/components/family-trees/family-trees-index.component.ts`, `.html`, `.scss`, `.spec.ts`, `src/app/app.component.ts`, `src/app/app.component.spec.ts`, `src/app/components/auth/auth.component.ts`, `src/app/components/auth/auth.component.spec.ts`, `src/app/services/approved-guard.service.ts`, `src/app/services/approved-guard.service.spec.ts`.
- Seeds and scripts: `scripts/e2e/seed-fixtures.mjs`, `scripts/e2e/seed.mjs`, `scripts/dev-seed/index.mjs`, `scripts/family/upload-people.mjs`.
- E2E: `e2e/specs/family-trees.spec.ts`, `e2e/specs/admin-family-trees.spec.ts`, `e2e/specs/rules.spec.ts`, `e2e/specs/security.spec.ts`, `e2e/specs/nav.spec.ts`.
- Docs: `docs/discovery/DISCOVERY.md`, `docs/discovery/archive/D-20261206-02.md`, and this handoff.

## Verification

- `npm run check` exited 0 with 128 files and 1120 tests passed.
- Focused e2e exited 0 with 144 passed and 0 failed (`family-trees`, `admin-family-trees`, `rules`, `security`, `nav`, `auth`).
- Full `npm run e2e:gate` was not run.

## Deploy Note

Deploy the app and `database.rules.json` together. `familyTrees` is a fresh node after the rename because old `familyExplorer` data is disposable per `D-20261222-08`, so the index populates on upload with no backfill.

## Follow-Ups

- Human review, then commit and ship via `ship-changes`.
- Run `npm run e2e:gate` before deploy.
- No commit, push, or deploy was performed.

## Discovery IDs

- `D-20261222-09`: member `/family-trees` index uses the `familyTreeIndex` node while the `familyTrees` root stays super-only.
