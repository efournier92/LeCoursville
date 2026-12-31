# Admin Analytics User Activity Drilldown Handoff

Date: 2026-12-31 (UTC). Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `main`, clean, in sync with `origin/main`. Prod release `26.12.30`, tag `26.12.30` at `0ea4c8aa`, deployed HEAD `f494e33e`.

## Goal

From `/admin/analytics`, a super admin must be able to drill into one user and see what that user did on a chosen day.

This handoff is for the next agent. Run the `redteam` skill on the goal first to converge decisions in a new ledger under `docs/critique/`, then implement, gate, and ship per the repo rules. Do not start writing code until the redteam decisions are recorded.

## Current State

Existing admin analytics surface:

- Page: `src/app/components/admin-analytics/admin-analytics.component.ts:10`, template `admin-analytics.component.html:1`, spec `admin-analytics.component.spec.ts:35`, styles `admin-analytics.component.scss`.
- Route: `src/app/components/admin/admin.module.ts:145-149` super-only child route `ADMIN_ROUTE.analytics`, defined in `src/app/admin/admin-nav.ts:18,42`.
- Callable `adminAnalyticsSummary` (`functions/src/admin-analytics-summary.ts:208-210`) is super-only (`:211-219`). It returns 30-day GA4 property aggregates (`AnalyticsSummary` at `:16-31`, client types `src/app/services/cloud-functions.service.ts:26-52`). Emulator and dev return `FIXTURE` (`:96-153`). Aggregate only, no per-user rows.
- E2E: `e2e/specs/admin-analytics.spec.ts:5`, super access in `e2e/specs/admin-roles.spec.ts:55-56`, route guard in `e2e/specs/security.spec.ts:292`, loading state in `e2e/specs/loading.spec.ts:38`.

Per-user activity data that exists today (all server-written, super-read only per `database.rules.json:305-352`):

- `loginAudit/{pushKey}`: `functions/src/audit-login.ts:30-40`, `beforeUserSignedIn` trigger. Fields `action: "sign_in"`, `uid`, `email`, `provider`, `ip`, `userAgent`, `createdAt` (ms). Writes fail open (`:36-39`). This is the only dedicated per-user time series today.
- `roleAudit/{pushKey}`: `functions/src/change-user-role.ts:108-117`. `actorId`, `actorEmail`, `targetId`, `targetEmail`, `before`, `after`, `at`.
- `recoveryAudit/{pushKey}`: `functions/src/helpers.ts:394-400` `writeAudit` writes `createdAt` plus action-specific fields (`admin-generate-reset-link.ts:189-193`, `close-recovery-request.ts:68`, `update-alert-recipients.ts:36-39`, `delete-user.ts:155`, `request-password-reset.ts:176`, `submit-recovery-request.ts:132,150`, `account-created.ts:100,111`).
- `accountEvents/{uid}`: `account-created.ts:59-72`, `change-user-role.ts:148-159`, `delete-user.ts:103,152`. Lifecycle timestamps keyed by uid, not a day series.
- `featureFlagAudit/{pushKey}`: client-written super-only (`src/app/services/feature-flags.service.ts:136`, rules `database.rules.json:340-345`). Check its actor field shape during redteam.
- `dataRequests/{id}`: `requesterUid`, `createdAt` (number), `status` (`database.rules.json:188-227`).
- `userUploads/{id}`: `uploader {name,email}` (no uid), `dateAdded` ISO string, `status` (`database.rules.json:296-304`).
- `messages/{id}`: `authorId`, `authorName`, `dateSent` ISO date string, no uid and no numeric timestamp (`scripts/e2e/seed.mjs:403-434`).
- `users/{uid}`: `dateRegistered` only (`src/app/models/user.ts:35`).
- GA4: client `AnalyticsService.logEvent` (`src/app/services/analytics.service.ts:8-17`) sends GA4 events with no per-user identifier. The GA4 Data API used by the summary callable is aggregate only.
- No admin user-detail route exists. `admin-users` row click opens `UserEditComponent` (`src/app/components/admin-users/admin-users.component.html:110`, `admin-users.component.ts:54-68`). `app-user-view` is only the auth profile surface.
- `scripts/e2e/seed.mjs:582-676` seeds no audit nodes today.

## Environment And Tooling Notes

- Gates: `npm run check`, focused `npm run e2e:fast -- <spec>`, full `npm run e2e:gate` before any deploy. Export `JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home` and `/opt/homebrew/opt/openjdk@21/bin` on `PATH`.
- Push transport: SSH publickey auth failed in this shell on 2026-12-30. Pushes work over HTTPS with `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=url.https://github.com/.insteadOf GIT_CONFIG_VALUE_0=git@github.com:` prepended to git network commands. `gh` is authenticated as `efournier92`.
- Prod ADC lives at `/tmp/firebase-adc.json` (mode 600, outside the repo). Export `GOOGLE_APPLICATION_CREDENTIALS=/tmp/firebase-adc.json` and `CLOUDSDK_AUTH_ACCESS_TOKEN=$(gcloud auth application-default print-access-token)` for `prod:preflight` and `prod:backup`. Never write credentials into the repo.
- Read `docs/testing/TEST_POLICY.md`, `docs/design/ADMIN_SURFACES.md`, and `AGENTS.md` before behavior changes. Admin surfaces never sit behind member feature flags.
- `docs/discovery/DISCOVERY.md` is 8157 bytes against the 8 KB cap. Archive an old line before adding entries.
- Do not touch the three stale linked worktrees from 2026-12-17.

## Redteam Questions To Settle First

Run the `redteam` skill on this goal, write a ledger under `docs/critique/`, and record discovery entries. Settle at least:

1. Source of truth: compose the day view from existing RTDB nodes, or add an append-only server-written `userActivity/{uid}/{day}` (or similar) log. Which actions are in scope: sign-ins, role changes, recovery and admin actions, uploads, messages, media, data requests, settings.
2. Identity gaps: `messages.authorId`, `userUploads.uploader.email`, and `dataRequests.requesterUid` are not uniform. Decide whether new events normalize on uid only or also map email. Keep actor versus target semantics clear, for example `roleAudit` target versus actor.
3. GA4: confirm it cannot join events to a uid. Decide whether a future `user_id` contract is worth adding or the feature stays RTDB-only.
4. Authorization boundary: super-only, matching `/admin/analytics` and the existing callable, or admin-tier. Rules and callable must mirror. Never expose activity data to approved members or clients.
5. Day boundaries and timezone: store ms epoch, group by UTC day or browser-local day. Daily labels must follow the admin date-only convention (`docs/design/ADMIN_SURFACES.md:16,24`).
6. Write path and integrity: server timestamps only, append-only, `database.rules.json` `.read` super-only and `.write: false`, no client writes, retention and pruning, payload caps, pagination.
7. Drill-down entry: pick a user inside `/admin/analytics`, deep link `/admin/analytics?uid=...&date=YYYY-MM-DD`, or a row action from `/admin/users`. Back and forward behavior and mobile layout.
8. Fixtures and seeding: extend the dev/emulator fixture or `scripts/e2e/seed.mjs` with two users across two days, an empty day, and a timezone edge.
9. Privacy: avoid new PII in logs. `loginAudit` already stores IP and user agent. Decide whether to display or mask them. Keep activity data off member surfaces.
10. History stance: backfill versus forward-only for existing events, stated explicitly as a decision.

## Next Actions

1. Redteam the goal. Load the `redteam` skill, produce the ledger and discovery entries, and put only human-only decisions to the owner. Do not code before convergence.
2. Implement per the converged ledger.
   - Server: callable(s) under `functions/src/` mirroring `adminAnalyticsSummary` auth, `REGION`, and `isDevProject` fixture conventions. Extend `database.rules.json` if a new node is added.
   - Client: extend `AdminAnalyticsComponent` and `CloudFunctionsService` types and query handling. Follow `docs/design/ADMIN_SURFACES.md` cards, tables, and date rules plus loading and empty states.
   - Fixtures: extend `scripts/e2e/seed.mjs` per the repo seed rule. Never hand-edit emulator data.
   - E2E: update `e2e/specs/admin-analytics.spec.ts` or add `e2e/specs/admin-user-activity.spec.ts`. Cover super access, non-super denial, day change, empty day, timezone edge, and console cleanliness via `../helpers/fixture`. Add `e2e/specs/security.spec.ts` assertions if rules change.
3. Verify: `npm run check`, focused `npm run e2e:fast -- <spec>`, then `npm run e2e:gate`. Never lower the gate. No `test.skip`, no retries.
4. Autoship with the `ship-changes` skill in `autoship` mode only on the owner's explicit `autoship` cue. PR asks stay ask-gated. Deploy Dev, run ADC preflight and backup, deploy Prod, run live smoke, and record outcome docs per `docs/handoffs/2026-12-30_LandingSeoAutoshipDeploy.md`. Never deploy from a dirty tree and never set `E2E_FORCE=1` over a red gate.

## Verify Commands

Run from `/private/mnt/bnk/cs/lecoursville`:

- `git branch --show-current` -> `main`
- `git status --porcelain` -> empty
- `git rev-parse --short HEAD` and `git rev-parse --short origin/main` -> match, at or after `77ed81d0` (docs-only commits allowed)
- `test -f docs/handoffs/2026-12-31_AdminAnalyticsUserActivityDrilldown.md && echo ok` -> `ok`
- `node --test scripts/hosting/stage.test.mjs` -> 2 passed
- `npm run check` -> `[check] PASSED`, unit 135 files and 1223 tests

## Open Risks And Blockers

- Per-user activity data is sparse today. Only `loginAudit` is a true per-user series. A rich day view likely needs new server logging, which is a new privacy-sensitive store and needs owner approval in redteam.
- `loginAudit` writes fail open (`functions/src/audit-login.ts:36-39`), so an audit outage silently drops rows.
- GA4 cannot answer per-user day queries without a user_id contract.
- Scope crosses rules, callables, admin UI, seeds, and e2e. Skipping the redteam risks leaking activity data.
- The edited release date-based version is already `26.12.30` and tag `26.12.30` points at `0ea4c8aa`. A new deploy needs the date-based version rules in `scripts/deploy.sh:98-124` checked before tagging.

## Related Docs And Discovery

- `docs/specs/2026-11-01_AdminTierSplit.md`
- `docs/critique/2026-11-17_AnalyticsReport.md`
- `docs/critique/2026-12-17_AntiBotHandling.md`
- `docs/design/ADMIN_SURFACES.md`
- `docs/testing/TEST_POLICY.md`
- `docs/handoffs/2026-11-17_SupportAndAnalytics.md`
- `docs/handoffs/2026-12-30_LandingSeoAutoshipDeployOutcome.md`
- `docs/discovery/DISCOVERY.md` entries `D-20261230-09` to `D-20261230-14`
