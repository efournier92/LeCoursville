# Unauthorized Content Exposure Handoff

Date: 2026-12-13. Topic: what signed-out and unapproved users can see, and what to tighten based on content sensitivity.

Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `2026-12-12_ProdPolishes`. Working tree is dirty with the admin delete-user change plus unrelated in-flight edits. Do not revert unrelated changes.

Ledger: `docs/critique/2026-12-13_UnauthorizedContentExposure.md`. Verdict: CONVERGED, all findings settled, no open human items.

## Scope

Unauthorized means signed-out visitors plus authenticated accounts with no `roles.user` ("pending"). Surface covered: rendered UI, RTDB rules, Storage rules, public callables, and bundled content. Priority was PII and privacy harm.

## Live Rules Are Current

The Dec 6 backup under `prod-backups/` is stale. It predates the `26.12.5` deploy and does not reflect current prod. A read-only fetch on 2026-12-13 shows live RTDB and Storage rules match the repo (`database.rules.json`, `storage.rules.prod`). Do not use the Dec 6 snapshot to judge current rules. See `scripts/prod/lib.mjs:143`.

## What Unauthorized Users Can See

Signed-out:

- The public media library: 366 records including 59 videos and named family recordings, with asset URLs. `database.rules.json:146`
- Public album slideshows by album id through `getPublicAlbum`, which has no public check. `functions/src/get-public-album.ts:37`
- Family explorer archives in `familyExplorer/{id}`. `database.rules.json:7`. Now closed: reads require an approved member (`roles/user === true`) and the route requires auth plus approved membership.
- The public upload page and the anonymous Storage create path. `storage.rules.prod:14`
- Personal Gmail `efournier92@gmail.com` in the sign-out error dialog shipped in the bundle. Deliberate support contact.

Pending:

- All 243 photo records with tokenized URLs, 51 named captions, street-level Hardwick VT locations, and years. `database.rules.json:137`
- All photo albums via `photoAlbums` read `auth != null`. `database.rules.json:264`
- The storage `photos` list and `videoScreenshots` list. `storage.rules.prod:20`
- Every `userUploads` object: list and get, plus delete. `storage.rules.prod:15`

## Settled Tighten Set

1. userUploads: restrict `list`, `get`, and `delete` to approved admins via custom claims or server mediation. Remove universal delete first. Finding C-01.
2. Anonymous upload: route through a server-authorized validation path so filename, path, size, and rate limits enforce. Direct Storage create bypasses the callable. Finding C-03.
3. Unified public flag: add one `isPublic` flag used by media records and photo albums. Default false. Finding C-06, C-07, C-19, C-21.
4. Media reads: expose only public records. RTDB `.read` is node-level, so serve public media through a derived index or callable rather than filtering the client. Finding C-07.
5. Photos and albums: keep `photoAlbums` and `photos` reads at `roles.user`. Pending access goes through a server-mediated callable that returns only public albums and photos. Finding C-06, C-19, C-22.
6. Album publication: add the flag to the album model, create path, and admin control. Default non-public. Finding C-21.
7. Family explorer: require auth plus approved membership (`roles/user === true`) on the route and RTDB read, with no public read path, no sanitized projection, and no living flag or redaction. Finding C-13.
8. Album granularity: publish at album level first. Split mixed albums or add a per-photo flag only if a real mixed album appears. Finding C-23.

## Rejected Or Settled Without Action

- `media` world-read as a whole, `isHidden` client filter, and FeatureFlagGuard fail-open: rejected because the media node is intentionally public. Veto on request.
- Hardcoded support Gmail: deliberate support text, not an incidental leak.
- Pending Videos nav dead end: not a dead end, `/media/video` reads the public media node.
- Duplicate findings C-08, C-09, C-11, C-12, C-14: rejected as duplicates.

## Open Follow-Up

Photo and video bytes remain public by tokenized URL. The `isPublic` flag hides the metadata, not the object. URLs are unguessable and live only in gated metadata, so this was folded as a trusted default: keep bytes public for now and revisit claims-based `photos/**` get gating later. Veto if it should be in scope now.

## Next Actions

1. Implement in this order: userUploads access, anonymous upload mediation, unified public flag and admin controls, media read path, album and photo read path, family explorer approved-only access.
2. Add the e2e coverage the repo requires: pending sees only public media and albums, pending cannot list or delete other uploads, anonymous upload rejects direct Storage writes or enforces quotas, and pending and signed-out users cannot read or open the family explorer.
3. Run `npm run check` and `npm run e2e:fast -- <spec>` per change, then `npm run e2e:pr` before pushing.

## Discovery

- D-20261213-01: family explorer is approved-only with no public read path or living redaction.
- D-20261213-02: one public flag across media and photo albums.
- D-20261213-03: live rules match repo, Dec 6 backup is stale.
- D-20261213-04: restrict userUploads list/get/delete.
- D-20261213-05: admin user deletion removes Auth and profile.
- D-20261213-06: server-authorized anonymous uploads.

## What Not To Do

- Do not trust the Dec 6 backup for current rules.
- Do not filter albums or media in the client as an access control. RTDB `.read` is all-or-nothing at the node.
- Do not gate admin surfaces behind member feature flags.
