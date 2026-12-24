# Handoff: Implement Naked Action Icon Adjustments

## Current State

- Branch `2026-12-13_ProdPolishes` at `31fa0f7d`; tree already had ~36 unrelated uncommitted files from prior polish work before this session, plus this session's verified edits below. Do not fold prior dirty work into one commit.
- Done and verified in this session (`npm run check` PASSED, focused e2e PASSED):
  - Chat flag group moved to Content in `src/app/components/admin-features/admin-features.component.ts:21-22` with unit + `e2e/specs/admin-system.spec.ts` coverage.
  - `/admin/family-trees` lower card title is "Trees" in `src/app/components/admin-family-trees/admin-family-trees.component.html:39` with e2e updated.
  - Redteam ledger `docs/critique/2026-12-23_NakedActionIcons.md` (38 findings, validator PASS, CONVERGED).
- Decisions recorded in `docs/discovery/DISCOVERY.md`: D-20261223-02 (action-icon recommendations) and D-20261223-03 (expression-view has no edit support). Ledger is the source of truth for every finding C-01..C-38.
- **No implementation of the accepted recommendations has started.** This handoff is the implementation brief.

## Key Decisions (non-negotiable)

- Keep explicit per-row Edit/Delete controls on admin tables. Do not convert `admin-families`, `admin-calendars`, `admin-songs` to row click-to-open. Only `admin-users` stays click-to-open.
- Unify one 44px row-action hit token and >=12px gap across admin row actions; delete glyphs use the error/danger token at rest everywhere (not hover-only).
- **`photos-legacy` is out of scope: do not touch any file under `src/app/components/photos-legacy/`** (user ruling). Ledger C-01, C-18, C-25, C-26 are explicitly out of scope.
- **`expression-view` must support no editing at all** (user ruling; admin-only editing). Move the admin edit trigger into `ExpressionsComponent`, guarded by `canEditExpressions` (admin route only). Remove all edit inputs/outputs/handlers/markup/styles from `expression-view`.
- Every user-visible change ships with adjusted/enhanced Playwright e2e coverage in the same change (`AGENTS.md`, `docs/testing/TEST_POLICY.md`). Deterministic waits only, no sleeps, no skips, restore any mutated DB/feature flag state, import `test` from `e2e/helpers/fixture.ts`.

## Next Actions (implement in this order)

### 1. Shared token + delete color (C-09, C-11)

- `src/app/styles/admin-data.scss:172,277-280`: define one row-action size token (e.g. `--admin-row-action-size: 44px`) and apply to table/card row action buttons at all widths; keep the 20/24px glyph. Remove per-page ad-hoc overrides.
- Set delete danger color at rest in `src/app/components/admin-calendars/admin-calendars.component.scss` and `src/app/components/admin-photo-albums/admin-photo-albums.component.scss:542` (use `--color-error` / `--mat-icon-button-icon-color`).
- Keep/replace per-row gaps at 12px minimum.

### 2. `admin-calendars` (C-09, C-11)

- `src/app/components/admin-calendars/admin-calendars.component.html:79-86`: keep Edit/Delete `mat-icon-button`s, add unified token/gap, tooltip+aria-label already present, delete danger at rest.
- Update unit selector in `src/app/components/admin-calendars/admin-calendars.component.spec.ts:178` if markup changes.

### 3. `admin-songs` (C-10, C-11, C-14)

- `src/app/components/admin-songs/admin-songs.component.html:161`: wrap table in `<div class="admin-table-scroll">` (match `admin-families.component.html:141`).
- Add `matTooltip="Edit"` / `matTooltip="Delete"` to the two buttons at `:189-207`; keep `data-testid="admin-edit-song"` / `admin-delete-song` because `e2e/specs/songs.spec.ts:1042,1073,1358` rely on them.
- Unify row-action token/gap.

### 4. `admin-families` (C-11, C-16, C-38)

- `src/app/components/admin-families/admin-families.component.html:159-180`: keep explicit Edit/Delete; unify token.
- Delete duplicate mobile 44px override in `admin-families.component.scss:189` (shared `admin-data.scss:279` already covers it).
- Pick one mobile `data-label` rule across admin tables: remove the `Actions` eyebrow from families (`data-label=""`) so it matches songs/calendars/support, or label every table; do not leave mixed.

### 5. `admin-photo-albums` (C-06, C-07, C-13, C-19, C-20, C-31, C-36)

- `src/app/components/admin-photo-albums/admin-photo-albums.component.html:234-263`: keep segmented `.photo-actions` with 44px slots. While editing a photo, keep cover/download/delete visible and fixed in their slots; show labeled Save and Cancel instead of swapping the whole strip for icon-only Save/Cancel. Preserve no-overflow (`photos.spec.ts:259-286` checks 4 segments/overflow at 1440/1600 - update assertions intentionally if segment count changes).
- Replace the tooltip-only star cover toggle (`:246-253`) with a labeled Cover control or visible badge/cue (e2e `admin-content.spec.ts:220-256` targets `.photo-action-cover` / count 4; update deliberately).
- Download link `:256-259`: add `rel="noopener noreferrer"` and a new-tab cue in aria-label/tooltip.
- `admin-photo-albums.component.ts:624-641`:
  - `onEditPhoto`: if another photo is being edited with unsaved draft, confirm discard or lock to current edit before overwriting `editDraft`.
  - `onSavePhotoEdit`: add in-flight saving flag guard, try/catch/finally; keep edit mode and show `pageError` on failure instead of sticking silently; prevent double-submit. Add unit coverage in `admin-photo-albums.component.spec.ts` if present.
- Dedupe repeated color token triples in `admin-photo-albums.component.scss` (`:505-545`) for save/download-hover/cover. Keep e2e style assertions working or update them.

### 6. `admin-support` (C-08, C-23, C-29, C-35)

- `admin-support.component.html:78-86`: replace lone trash icon with a visible labeled Remove button (keep `aria-label` naming the email or visible text plus context) and `aria-busy` when saving.
- `admin-support.component.ts:91`: inject existing `ConfirmDialogService` (`src/app/services/confirm-dialog.service.ts`; pattern in `admin-families.component.ts:12,62`) and confirm destructive remove before persist. Do not add undo (C-35).
- `admin-support.component.ts`: gate `removeRecipient` on saving and surface disabled reason/status.
- Update `admin-support.component.spec.ts` and `e2e/specs/admin-system.spec.ts:679-728` (the Remove click now opens a confirm dialog; confirm and assert removal + restored DB in finally).

### 7. `admin-user-uploads` (C-02, C-03, C-12, C-21, C-30)

- `admin-user-uploads.component.ts:174-266`:
  - Add early `isProcessing(upload.id)` guard and set processing before the flags lookup/album picker so double-click cannot open two pickers or approve twice (C-02).
  - `onReject`: gate handler on `upload.status === 'pending'` (same as approve) so rejected rows in All cannot re-run reject (C-03).
- `admin-user-uploads.component.html:102-133`: make Approve and Reject visible labeled controls (or visible text labels), keep Preview distinguishable, unify 44px boxes and >=12px gap (remove 32px/overlap; C-12), add `aria-busy` and live status text while processing/disabled (C-30).
- `admin-user-uploads.component.scss:148,157-201`: remove overlap, dedupe repeated hover/tint recipe blocks.
- Update `e2e/specs/admin-system.spec.ts:762-790` which currently asserts 32x32 boxes/tints, and `e2e/specs/admin-consistency.spec.ts:60` selector if needed.

### 8. `admin-users` (C-15, C-27, C-33)

- `admin-users.component.html:110`: keep row click-to-open, but finish interactive semantics: use a real native control (trailing link/button that opens the editor) or add role + Enter and Space handling with `event.target === event.currentTarget` guard. Do not leave a `tabindex=0` row with Enter only.
- Make the chevron a real focusable action or strengthen the row cue (`admin-users.component.scss:17-44`: raise chevron to ink-2, hover/focus underline across the row).
- Update `e2e/specs/admin.spec.ts:124` (currently asserts row aria-label then row.click) and `e2e/specs/admin-system.spec.ts:48` to the new keyboard/action shape; update `admin-users.component.spec.ts:320` (`.user-row`).

### 9. `admin-family-trees` (C-14)

- `admin-family-trees.component.html:54`: wrap the table in `<div class="admin-table-scroll">`. Keep the trailing `open_in_new` anchor (`:79-89`) with its aria-label/tooltip/rel. Keep e2e `admin-family-trees.spec.ts:41` and new-tab target checks green.

### 10. `expressions` / `expression-view` (C-05, C-24, C-28, C-32, C-34, D-20261223-03)

- `src/app/components/expression-view/expression-view.component.ts`: remove `@Input canEdit`, `@Input clickToEdit`, `@Output editEvent`, `editMessage()` override, `onCardKey`.
- `expression-view.component.html`: remove `[class.card-editable]`, `role`, `tabindex`, `aria-label`, `(click)`, `(keydown)` from the card div; remove the whole `@if (canEdit && !clickToEdit)` actions block (`:49-63`) and the `edit-expression` test id.
- `expression-view.component.scss:133,148-150`: delete dead `.expression-actions` / `.card-editable` rules.
- `src/app/components/expressions/expressions.component.html:72-86`: make admin editing live here, guarded by `canEditExpressions` (which is admin && `/admin` route): add admin-only click plus Enter/Space keyboard handler with `event.target === event.currentTarget` target guard, or an admin-only labeled Edit control; wire to existing `onEdit(expression)`. Remove `[canEdit]`, `[clickToEdit]`, `(editEvent)` bindings.
- Update unit specs (`expression-view.component.spec.ts`, `expressions.component.spec.ts`) and e2e: `e2e/specs/expressions.spec.ts:140-175` (member route asserts no `.expression-actions`, no `[role="button"]`, no edit testid; admin route still opens the edit dialog via the moved admin affordance), `e2e/specs/expressions.spec.ts:181+` click paths, `e2e/specs/admin-roles.spec.ts:95-96`. Remove absence assertions that only pinned dead markup (C-34) or update them to assert no edit capabilities on the member route.
- Keep `docs/testing/TEST_POLICY.md` and discovery consistent; do not edit ledger findings.

### 11. Leave untouched

- `src/app/components/photos-legacy/**` - do not modify, do not add specs there.

## Verification Requirements

1. `npm run check` must be PASS (unit suite + static/PII/theme checks).
2. Tier 2 focused e2e for every touched surface and updated spec, e.g.:
   - `npm run e2e:fast -- e2e/specs/admin-system.spec.ts e2e/specs/admin-consistency.spec.ts e2e/specs/admin-content.spec.ts e2e/specs/photos.spec.ts e2e/specs/songs.spec.ts e2e/specs/expressions.spec.ts e2e/specs/admin-roles.spec.ts e2e/specs/admin.spec.ts e2e/specs/admin-family-trees.spec.ts`
   - `export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home` before emulator commands.
   - If a port is still taken after a run, wait briefly and retry once.
3. Add/enhance e2e assertions for each behavior change:
   - 44px row-action targets and no overlap at 390x844 for calendars, songs, families, support, uploads, photo cards (extend `admin-consistency.spec.ts` rowActions and tap-target checks; add uploads gap/overlap check).
   - `admin-support`: Remove opens confirm dialog, cancel leaves recipient, confirm removes and restores DB.
   - `admin-user-uploads`: rejected/non-pending row cannot reject; approve/reject disabled + `aria-busy`/status; double-click approve does not stack dialogs; labels/44px/gap.
   - `admin-photo-albums`: edit keeps cover/download/delete visible and slots stable; Save double-click guarded; second Edit prompts/does not silently discard; cover control labeled; download `rel`/new-tab cue.
   - `admin-users`: keyboard Enter and Space open editor; focus-visible cue/chevron visible.
   - `expressions`: member route has no edit affordance/keyboard edit; admin route still opens edit dialog.
   - Songs/families/calendars tooltips and delete danger color at rest where asserted.
4. Run `npm run e2e:pr` before pushing. Run `npm run e2e:gate` only for push-to-deploy/release (deploy sign-off rules in `AGENTS.md` still apply).
5. Sanity-check `python3 /Users/e/.config/opencode/backup-2026-12-22_185759/skills/redteam/scripts/check_critique.py docs/critique/2026-12-23_NakedActionIcons.md` remains PASS (do not edit ledger).
6. Report each changed file, each updated/added spec, and the exact commands run with results.

## Open Risks / Blockers

- Prior uncommitted tree changes from earlier sessions mix with this work; inspect `git diff` per file before staging and do not revert unrelated changes.
- Existing specs pin old behavior: `e2e/specs/admin-system.spec.ts:762-790` (32x32 upload boxes, tint colors), `e2e/specs/photos.spec.ts:259-286` and `admin-content.spec.ts:220-256` (photo action counts/segments), `e2e/specs/admin.spec.ts:124` (row aria-label/click), `e2e/specs/expressions.spec.ts:144-168`, `e2e/specs/admin-roles.spec.ts:95-96`, `e2e/specs/admin-consistency.spec.ts:24,35,60` (rowActions selectors). Adjust them in the same change, never by weakening assertions without an equivalent behavior assertion.
- `photos-legacy` is intentionally excluded; do not "fix" its findings.
- Ledger C-04, C-17, C-22 were rejected as invalid/duplicate; do not implement them.
