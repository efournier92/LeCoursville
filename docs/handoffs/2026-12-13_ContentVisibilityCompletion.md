# Content Visibility Implementation Completion

Date: 2026-12-13. Branch: `2026-12-12_ProdPolishes`. Plan: `docs/handoffs/2026-12-13_ContentVisibilityImplementation.md`.

## Status

Phases 1 through 5 are implemented, committed, and pushed. The full gate passes on a clean worktree of the branch head. The pre-existing dirty-tree edits were excluded from the commits and remain unstaged.

## Baseline And Divergence

The starting state matched the handoff. All four verify commands passed before any change.

Planned divergence from the handoff:

- Phase 2 signed uploads cannot use GCS `getSignedUrl` in the emulator because the e2e harness has no GCP credentials. Production mints a real V4 signed PUT URL as specified. The emulator mints a one-time ticket and returns a URL to a new `emulatorUploadSink` HTTP function, which writes through the Admin SDK and bypasses Storage rules. This mirrors the existing `emulatorMediaSink` pattern.

Additional implementation choices:

- The `onMediaPublished` trigger mirrors a record to `publishedMedia` only when `published === true` and `isHidden !== true`, so hidden records never enter the world-readable index.
- The media data-source switch lives in `MediaService`, the single real `mediaObservable` subscription. It waits for auth to resolve before choosing `media` or `publishedMedia`.
- Pending album lists use the `getPublishedAlbums` callable. Pending and signed-out album detail and slideshow use `getPublicAlbum`, which now requires `album.published === true`.
- The family admin surface has no per-person editor, so no per-person Living toggle was built. `living` rides through the ingest whitelist and the bulk upload script. Admins set it in the uploaded JSON.
- The e2e seed now writes Storage fixtures through the Admin SDK and sets both `approved` and `admin` custom claims.

## Verification

- `npm run check`: passed, 124 files and 1076 tests on the dirty tree (1074 on the clean commit).
- `npm --prefix functions run build`: clean.
- `npm --prefix functions test`: 365 passed.
- Targeted `e2e:fast` runs: media and pending (81), photos and pending (45), family and admin-family (22), public-upload (7).
- `npm run e2e:pr`: prod storage rules pass, rules pass, full chromium suite passed with 671 tests.
- `npm run e2e:gate` on a clean worktree at `a1b94db4`: green. Unit 124 files and 1074 tests, functions 356 tests, prod storage rules 11, rules 31, and 669 tests each for chromium, WebKit, and Firefox.
- The earlier dirty-tree gate exposed a pre-existing Firefox flake in `e2e/specs/data-rights.spec.ts:107`. A separate commit hardens it by polling the settled button centers, and the full Firefox project then passed 671 of 671 under load.

## Remaining Risks

- Photo and video bytes remain reachable by tokenized URL. Publication gates metadata, not object bytes. Claims-based Storage gating is a follow-up.
- Exact living-person dates and places remain in the published `familyExplorer` raw tree. Redaction is render-time only, so a direct database reader can still see them. Moving the public tree behind a server-mediated read is the real fix.
- Existing media is unpublished until the owner runs `node scripts/migrations/publish-existing-media.mjs --project <id>` and then `--apply`. Confirm the intent to publish the whole existing archive first.
- Existing sessions lack the `admin` claim until the token refreshes. `changeUserRole` and `claimMemberRole` set it, and the client refreshes on role change.

## Next Steps

1. Owner runs the media backfill dry-run, then applies it.
2. Run `scripts/deploy.sh` when ready. The gate is green, and deploy still needs the human sign-off.
