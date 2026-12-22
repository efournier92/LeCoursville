# Admin Timestamp Format Handoff

Date: 2026-12-22. Branch: `main`. Repo: `/private/mnt/bnk/cs/lecoursville`.

## Goal

Standardize every Admin-platform timestamp display to minute precision in local time as `YYYY-MM-DD-HHmm` (24-hour, e.g. `2026-12-22-1530`).

## Current State

Done.

- Shared helper `src/app/components/shared/timestamp-format.ts` exports `formatAdminTimestamp`, with unit tests in `timestamp-format.spec.ts`.
- Admin templates use Angular `date:'yyyy-MM-dd-HHmm'` and TS formatters delegate to the helper.
- Covered surfaces: Users Last Active and Registered, Edit User dialog, Support Data Requests Received, Approved, Denied and Expires, Support Audit Trail Time, Features Changed tag and Recent Flag Changes When, People Updated, People Import Last import, Songs Updated, Family Trees Updated, User Uploads Added table and preview.
- Design rule added under `## Timestamps` in `docs/design/ADMIN_SURFACES.md`.
- Date-only fields left unchanged by design: person birthdays, death and anniversary dates, media date/year metadata, analytics daily labels, and member-facing `user-view` and `family-trees-index`.
- Working tree has many unrelated uncommitted changes from earlier sessions. `git status --short` shows 161 entries. Stage only the timestamp files below.

## Files

- Source: `src/app/components/shared/timestamp-format.ts`, `src/app/components/shared/timestamp-format.spec.ts`, `src/app/components/admin-users/admin-users.component.html`, `src/app/components/admin-users/admin-users.component.spec.ts`, `src/app/components/user-edit/user-edit.component.html`, `src/app/components/user-edit/user-edit.component.spec.ts`, `src/app/components/admin-data-requests/admin-data-requests.component.html`, `src/app/components/admin-data-requests/admin-data-requests.component.ts`, `src/app/components/admin-recovery/admin-recovery.component.ts`, `src/app/components/admin-recovery/admin-recovery.component.spec.ts`, `src/app/components/admin-features/admin-features.component.html`, `src/app/components/admin-features/admin-features.component.ts`, `src/app/components/admin-features/admin-features.component.spec.ts`, `src/app/components/admin-songs/admin-songs.component.ts`, `src/app/components/admin-people/admin-people.component.ts`, `src/app/components/admin-people-import/admin-people-import.component.ts`, `src/app/components/admin-people-import/admin-people-import.component.spec.ts`, `src/app/components/admin-family-trees/admin-family-trees.component.html`, `src/app/components/admin-user-uploads/admin-user-uploads.component.html`.
- E2E: `e2e/specs/account-recovery.spec.ts`, `e2e/specs/songs.spec.ts`, `e2e/specs/feature-flags.spec.ts`, `e2e/specs/admin-system.spec.ts`, `e2e/specs/admin-people.spec.ts`, `e2e/specs/admin-family-trees.spec.ts`, `e2e/specs/admin-upload.spec.ts`, `e2e/specs/admin-content.spec.ts`, `e2e/specs/pending-membership.spec.ts`.
- Docs: `docs/design/ADMIN_SURFACES.md`, `docs/discovery/DISCOVERY.md`.

## Key Decisions And Why

- Canonical format is 24-hour `YYYY-MM-DD-HHmm`. It matches the existing `admin-users` Last Active format and the user's `YYYY-MM-DD-hhmm` request.
- TS timestamp formatting goes through one helper so local time and padding cannot drift between components.
- `user-edit.component.html` is shared by the Admin Edit User dialog and the member account edit view. Changing it fixes the admin dialog and also gives member account edit the same format.
- Durable rule recorded as `D-20261222-10`.

## Next Actions

1. Review the timestamp diff and run `npm run e2e:gate` before any deploy. Only focused chromium e2e ran here.
2. Commit and ship via `ship-changes` when ready. No commit, push, or deploy was performed.
3. Optional follow-up if member surfaces should match: `src/app/components/user-view/user-view.component.html:27,31` still uses the default `date` pipe and `src/app/components/family-trees/family-trees-index.component.html` shows an updated date.

## Verify Commands

- `npm run check` -> exit 0, 129 test files, 1127 tests passed.
- Focused e2e (chromium, 17 selected tests across the 9 changed specs) -> all passed. The first run had 5 selector failures, fixed in the specs, and the 5 re-ran green.

## Open Risks Or Blockers

- Full `npm run e2e:gate` (WebKit and Firefox included) was not run.
- The working tree is shared with unrelated uncommitted work from earlier sessions. Stage only the timestamp files when committing.

## Discovery IDs

- `D-20261222-10`: Admin timestamps use local 24-hour `YYYY-MM-DD-HHmm` minute precision via `formatAdminTimestamp`.
