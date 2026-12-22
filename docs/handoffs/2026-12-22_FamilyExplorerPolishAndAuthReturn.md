# Family Explorer Polish And Auth Return Handoff

Date: 2026-12-22. Branch: `main`. Repo: `/private/mnt/bnk/cs/lecoursville`.

## Worktree Context

The work is uncommitted in the `main` working tree. Other unrelated edits are also present, including `docs/handoffs/2026-12-17_AntiBotRedteam.md`, `docs/runbooks/2026-12-17_AppCheckReCaptchaRollout.md`, and `database.rules.json`. Leave those out when shipping this work.

## Goal

Move Family Explorer into the regular app shell, make shared deep links return through sign-in and sign-up, and finish the explorer visual polish.

## Current State

- Family Explorer now renders in the regular app shell instead of a standalone route chrome.
- Top navigation changes are in place: the toolbar logo routes home, mobile shows a single labeled `Menu` trigger, the active Family Explorer link appears as an explicit context link, and Upload is separated from Account by a utility divider.
- Auth return flow preserves `returnUrl` across sign-in, sign-up, and Google redirect. New sign-ups stay pending and remember the link in `sessionStorage` under `authReturnUrl` so they land on the original page once approved live.
- Explorer visual polish is done: page fills the viewport, the Material drawer ground is transparent, dark elevation is scoped to the explorer, the text floor is 12px, mobile touch targets are 44px, founder years are restored, meta is flat, and the selected state is visible.

## Key Decisions

- The logo always routes home.
- Use a single labeled `Menu` trigger instead of stacked icon buttons.
- Family Explorer appears as an active context link for `/family-explorer/...` routes.
- Keep the Upload and Account utility divider in the nav.
- `AuthGuard` preserves `returnUrl` via a `UrlTree` redirect to `/` with the query parameter.
- New signups stay pending, remember `returnUrl` in `sessionStorage` key `authReturnUrl`, and auto-land once approval arrives live.
- No auto-approval or security rule changes. Pending accounts still require approval.
- Explorer fills the viewport, forces a transparent Material drawer ground, and applies dark elevation only inside the explorer scope.
- Enforce a 12px font floor, 44px mobile touch targets, restored founder years, flat meta, and a visible selected state.

## Task Files

These are the files this task touched and the only ones to include in its ship.

- App shell and nav: `src/app/app.component.ts`, `src/app/app.component.html`, `src/app/app.component.scss`, `src/app/app.component.spec.ts`, `src/app/app-routing.module.ts`, `src/app/components/navbar-links/navbar-links.component.ts`, `src/app/components/navbar-links/navbar-links.component.html`, `src/app/components/navbar-links/navbar-links.component.scss`, `src/app/components/navbar-links/navbar-links.component.spec.ts`, `src/app/services/routing.service.ts`, `src/app/services/routing.service.spec.ts`, `src/styles.scss`.
- Auth return and pending: `src/app/components/auth/auth.component.ts`, `src/app/components/auth/auth.component.html`, `src/app/components/auth/auth.component.scss`, `src/app/services/auth.service.ts`, `src/app/services/auth.service.spec.ts`, `src/app/services/auth-guard.service.ts`, `src/app/services/auth-guard.service.spec.ts`, `src/app/services/approved-guard.service.ts`, `src/app/services/approved-guard.service.spec.ts`.
- Family Explorer polish: `src/app/components/family-explorer/family-explorer.component.ts`, `src/app/components/family-explorer/family-explorer.component.html`, `src/app/components/family-explorer/family-explorer.component.scss`, `src/app/components/family-explorer/family-explorer.component.spec.ts`, `src/app/components/family-explorer/family-chart.component.ts`, `src/app/components/family-explorer/family-chart.component.html`, `src/app/components/family-explorer/family-chart.component.scss`, `src/app/components/family-explorer/family-chart.component.spec.ts`, `src/app/components/family-explorer/family-panel.component.ts`, `src/app/components/family-explorer/family-panel.component.html`, `src/app/components/family-explorer/family-panel.component.scss`, `src/app/components/family-explorer/family-panel.component.spec.ts`, `src/app/components/family-explorer/family-tree-node.component.ts`, `src/app/components/family-explorer/family-tree-node.component.html`, `src/app/components/family-explorer/family-tree-node.component.scss`, `src/app/components/family-explorer/family-tree-node.component.spec.ts`, `src/app/components/family-explorer/family-tree.model.ts`, `src/app/components/family-explorer/family-tree.model.spec.ts`, `src/app/components/family-explorer/family-explorer.module.ts`.
- Shared and related surfaces: `src/app/components/shared/person-name.ts`, `src/app/components/shared/person-name.spec.ts`, `src/app/components/shared/shared.module.ts`, `src/app/components/shared/person-detail-header/`, `src/app/components/shared/page-toolbar/page-toolbar.component.scss`, `src/app/components/site-footer/site-footer.component.scss`.
- E2E: `e2e/specs/auth.spec.ts`, `e2e/specs/nav.spec.ts`, `e2e/specs/family-explorer.spec.ts`, `e2e/specs/dark-mode.spec.ts`, `e2e/specs/pending-membership.spec.ts`.
- Docs: `docs/discovery/DISCOVERY.md`, `docs/discovery/archive/D-20261205-13.md`, `docs/discovery/archive/D-20261205-14.md`, `docs/discovery/archive/D-20261205-15.md`, `docs/discovery/archive/D-20261205-16.md`, and this handoff.

## Pre-Existing Unrelated Worktree Changes

These uncommitted changes were already present in the worktree and are not part of this task. Leave them out of this ship.

- Rules and docs: `database.rules.json`, `docs/handoffs/2026-12-17_AntiBotRedteam.md`, `docs/handoffs/2026-12-18_DevPublicDomainMediaUpload.md`, `docs/runbooks/2026-12-17_AppCheckReCaptchaRollout.md`, `docs/critique/2026-12-21_PlaceStringFormat.md`, `docs/discovery/archive/D-20261221-01.md`.
- Admin, media, photo, calendar, and related surfaces: `src/app/components/shared/admin-filter-bar/admin-filter-bar.component.scss`, `src/app/components/admin-features/admin-features.component.ts`, `src/app/components/admin-features/admin-features.component.spec.ts`, `src/app/components/admin-photo-albums/admin-photo-albums.component.ts`, `src/app/components/admin-photo-albums/admin-photo-albums.component.html`, `src/app/components/admin-photo-albums/admin-photo-albums.component.spec.ts`, `src/app/components/admin-users/admin-users.component.html`, `src/app/components/admin-users/admin-users.component.spec.ts`, `src/app/components/admin-media-upload-audio-album/admin-media-upload-audio-album.component.scss`, `src/app/components/calendar-print/calendar-print.component.ts`, `src/app/components/calendar-print/calendar-print.component.scss`, `src/app/components/calendar/calendar.component.scss`, `src/app/components/expressions/expressions.component.scss`, `src/app/components/media-list/media-list.component.html`, `src/app/components/media-list/media-list.component.scss`, `src/app/components/photo-album-detail/photo-album-detail.component.ts`, `src/app/components/photo-album-detail/photo-album-detail.component.spec.ts`, `src/app/components/photos-legacy/photos-legacy.component.html`, `src/app/components/photos-legacy/photos-legacy.component.scss`, `src/app/styles/admin-data.scss`, `src/app/services/photo-albums.service.ts`, `src/app/services/photo-albums.service.spec.ts`, `src/app/services/photos.service.ts`, `src/app/services/photos.service.spec.ts`.
- E2E and fixtures: `e2e/specs/admin-consistency.spec.ts`, `e2e/specs/admin-content.spec.ts`, `e2e/specs/admin-family-explorer.spec.ts`, `e2e/specs/admin-system.spec.ts`, `e2e/specs/calendar-print.spec.ts`, `e2e/specs/calendar.spec.ts`, `e2e/specs/feature-flags.spec.ts`, `e2e/specs/media.spec.ts`, `e2e/specs/photos.spec.ts`, `e2e/specs/rules.spec.ts`, `scripts/e2e/seed-fixtures.mjs`.

## Verification

- `npm run check` exited 0 with 127 files and 1112 tests passed in 41s.
- `JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home PATH=/opt/homebrew/opt/openjdk@21/bin:$PATH npm run e2e:fast -- e2e/specs/auth.spec.ts e2e/specs/nav.spec.ts e2e/specs/family-explorer.spec.ts e2e/specs/dark-mode.spec.ts e2e/specs/pending-membership.spec.ts` passed 162 tests in 1.8m.
- `npm run e2e:gate` was not run.

## Screenshots And Visual Review

- Visual-critic rounds ran on the explorer work. P0 and P1 findings were fixed.
- Final mobile, desktop, and dark captures were reviewed.

## Discovery IDs

- `D-20261222-01`: app shell nav, context link, logo home, and single Menu trigger.
- `D-20261222-02`: returnUrl preservation across auth flows plus pending auto-land.
- `D-20261222-03`: AppComponent root bounce must skip `/?returnUrl=`.
- `D-20261222-04`: explorer polish verified by check and focused e2e.

## Follow-Ups

- Human review of the uncommitted worktree changes.
- Commit and ship via the `ship-changes` skill.
- Run `npm run e2e:gate` before deploy.
- Deploy was not run.
