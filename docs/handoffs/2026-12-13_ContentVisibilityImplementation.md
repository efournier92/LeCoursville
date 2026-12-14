# Content Visibility Implementation Handoff

Date: 2026-12-13. Topic: implement the owner-approved tighten set from the unauthorized-content redteam.

Repo: `/private/mnt/bnk/cs/lecoursville`. Branch: `2026-12-12_ProdPolishes`. The working tree is dirty with the admin delete-user change and unrelated in-flight edits. Do not revert unrelated changes.

Source of truth: `docs/critique/2026-12-13_UnauthorizedContentExposure.md` (converged ledger), `docs/handoffs/2026-12-13_UnauthorizedContentExposure.md` (redteam outcome), and discovery entries `D-20261213-01` through `06`.

## Current State

Done:
- Redteam converged with 23 findings and no open items.
- Owner accepted all six tighten decisions. One unified public flag was chosen for media and photo albums.
- Live prod rules were fetched read-only on 2026-12-13 and match the repo. The Dec 6 backup under `prod-backups/` predates the `26.12.5` deploy and is not authoritative.

In progress: none. No tighten code has been written yet.

Branch state:
- `2026-12-12_ProdPolishes` is dirty. The delete-user change is in `functions/src/delete-user.ts` and related files.
- Unrelated in-flight edits exist in auth, seed, and admin user files. Do not revert them.

## Key Decisions

1. One `isPublic` boolean is shared by media records and photo albums. New records default false. The owner will set `isPublic: true` on existing media manually after deploy, so existing media stays non-public until then. There are no existing albums.
2. RTDB `.read` is node-level. Do not use client filtering as an access control. Approved users read `media`, `photoAlbums`, and `photos` directly. Pending and signed-out users read a server-mediated path.
3. Media public reads come from a `publicMedia` index maintained by a Cloud Function trigger. Album public reads come from a `getPublicAlbums` callable plus an `isPublic` check in `getPublicAlbum`.
4. `userUploads` list, get, and delete require a new `admin` custom claim. Client creates are removed and replaced by signed GCS upload URLs.
5. Anonymous uploads use a short-lived signed PUT URL minted by `createUserUpload`. Direct client writes to Storage are denied.
6. Family explorer is approved-only: the route requires auth plus approved membership, the RTDB read requires `roles/user === true`, and there is no public read path, sanitized projection, or living-person redaction.
7. Publication granularity is per album first. Per-photo opt-out is deferred until a real mixed album appears.

## Implementation Order

### Phase 1: Claims And userUploads Access

Files and changes:
- `functions/src/claim-member-role.ts:28`: set `{ approved, admin }`, where `admin = roles.admin === true || roles.super === true`. The callable already reads `users/{uid}/roles`.
- `functions/src/change-user-role.ts:109`: set `{ approved, admin }` in the same `setCustomUserClaims` call so a role change updates storage access.
- `src/app/services/auth.service.ts:415`: the existing `refreshApprovedClaim` already re-mints the token after a role change. Confirm the admin claim is picked up.
- `storage.rules.prod:12-16`: change `userUploads` to `allow get, list, delete: if request.auth != null && request.auth.token.admin == true.` Remove the client `create` rule in Phase 2.

Acceptance:
- A pending account cannot list, get, or delete uploads.
- An approved non-admin member cannot list or delete other uploads.
- An admin or super can list, get, and delete.

E2E: extend `e2e/specs/security.spec.ts` or `e2e/specs/storage-rules.spec.ts` with claim-based rules assertions.

### Phase 2: Anonymous Uploads Through Signed URLs

Files and changes:
- `functions/src/create-user-upload.ts:154`: keep the existing validation and rate limits at `:159-190`.
- `functions/src/create-user-upload.ts:200`: after the path is built, mint a V4 signed PUT URL with `getStorage().bucket().file(path).getSignedUrl({ action: 'write', expires, contentType })`. Return `{ id, path, uploadUrl }`.
- `src/app/services/user-upload.service.ts:120-129`: replace `uploadBytesResumable` with a PUT to `uploadUrl` so progress and cancellation still work. Send the file `Content-Type`.
- `src/app/components/public-upload/public-upload.component.ts:231-260`: keep the UI and swap the uploader transport.
- `storage.rules.prod:13-14`: set `allow create: if false` for client writes. Signed URLs are GCS-signed and bypass Storage rules. Document that they are the only write path.

Acceptance:
- A direct Firebase Storage client upload to `userUploads/...` fails.
- `createUserUpload` returns a URL that accepts exactly one PUT to the returned path.
- Unsafe names, oversize files, and rate-limit breaches are rejected by the callable before a URL is minted.

E2E: extend `e2e/specs/public-upload.spec.ts` with a direct-write denial and a signed-URL success path.

### Phase 3: Media Public Flag And Public Index

Files and changes:
- `src/app/models/media/media.ts:15`: add `isPublic?: boolean` to `UploadableMedia`.
- `src/app/components/admin-media-upload-video/admin-media-upload-video.component.html:165`: add a Public toggle next to the `isHidden` checkbox.
- `src/app/components/admin-media-upload-audio-album/admin-media-upload-audio-album.component.html:250`: same toggle.
- `functions/src/media-public.ts` (new): `onValueWritten` on `/media/{id}`. When `isPublic === true`, mirror the record to `publicMedia/{id}`. Otherwise remove it. Also handle deletion.
- `functions/src/index.ts`: export `onMediaPublic`.
- `database.rules.json:146`: change `media` `.read` to `roles/user === true`. Add `publicMedia` with `.read = true` and `.write = false`.
- `src/app/services/media.service.ts:53`: keep `getMedia()` for approved users. Add `getPublicMedia()` reading `publicMedia`.
- `src/app/components/media-explorer/media-explorer.component.ts:22`, `media-audio.component.ts:16`, `media-video.component.ts:15`: choose the node by `isApprovedUser`. Keep the `isHidden` filter at `media-list.component.ts:116`.
- The owner sets `isPublic: true` on existing media manually after deploy, so existing media stays non-public until then.

Acceptance:
- Signed-out and pending users see only public media.
- Approved users see all media, including hidden and non-public.
- Clearing `isPublic` removes the record from `publicMedia` and the public view.
- Deleting media removes the index record.

E2E: extend `e2e/specs/media.spec.ts` and `e2e/specs/pending-membership.spec.ts`.

### Phase 4: Photo Albums Public Flag And Pending Path

Files and changes:
- `src/app/models/photo-album.ts:1`: add `isPublic?: boolean`.
- `src/app/services/photo-albums.service.ts:64`: default `isPublic: false` on create. `:80`: accept `isPublic` in the update.
- `src/app/components/photo-album-edit-dialog/photo-album-edit-dialog.component.html:8`: add a Public toggle. The dialog is opened from `admin-photo-albums.component.ts:467`.
- `database.rules.json:137` and `:264`: change `photos` and `photoAlbums` `.read` to `roles/user === true`.
- `functions/src/get-public-album.ts:48`: throw not-found unless `album.isPublic === true`.
- `functions/src/get-public-albums.ts` (new): authenticated onCall returning public albums and their photos for pending users. Export from `functions/src/index.ts`.
- `src/app/components/photo-albums/photo-albums.component.ts:59` and `photo-album-detail/photo-album-detail.component.ts:53`: approved users read `photoAlbums` and `photos`. Pending users call `getPublicAlbums` and `getPublicAlbum`.
- Keep the `/photos` route guarded by `AuthGuard` only. Do not add `ApprovedGuard`. The component switches the data source by approval.

Acceptance:
- Pending users see only public albums and their photos.
- Signed-out slideshows work only for public albums.
- Approved users see all albums and photos.

E2E: extend `e2e/specs/photos.spec.ts` and `e2e/specs/pending-membership.spec.ts`.

### Phase 5: Family Explorer Approved-Only Access

Files and changes:
- `database.rules.json:7`: drop the `published === true` clause so a family read requires `auth != null && roles/user === true`. Keep the root super-only read/write and the admin `published` flag rules.
- `src/app/app-routing.module.ts`: guard the family-explorer route with `AuthGuardService` and `ApprovedGuardService`.
- Remove `living` from the model, whitelist, panel guards, bulk upload script, seeds, and specs.

Acceptance:
- Signed-out and pending users cannot read or open the family explorer.
- Approved members can read a single family; only super reads the root list.
- Unpublished trees remain unavailable in the component (`published === true`).

### Phase 6: E2E And Gate

Add or update specs so every user-visible change has coverage:
- `e2e/specs/pending-membership.spec.ts`
- `e2e/specs/photos.spec.ts`
- `e2e/specs/media.spec.ts`
- `e2e/specs/public-upload.spec.ts`
- `e2e/specs/security.spec.ts`
- `e2e/specs/family-explorer.spec.ts` or a close sibling

Rules to follow: deterministic waits only, no `test.skip`, restore mutated state, import `test` from `e2e/helpers/fixture.ts`.

## Verify Commands

Start from the repo root.

```
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export PATH="$JAVA_HOME/bin:$PATH"
npm run check
npm --prefix functions run build
npm --prefix functions test
npm run e2e:fast -- e2e/specs/pending-membership.spec.ts
```

Before pushing a full change set, run `npm run e2e:pr`. Before any deploy, `npm run e2e:gate` is mandatory.

## E2E Coverage Matrix

| Change | Spec | Assertion |
|---|---|---|
| userUploads claims | `security.spec.ts` | pending and member cannot list or delete, admin can |
| signed upload URL | `public-upload.spec.ts` | direct Storage write denied, signed PUT succeeds |
| media public | `media.spec.ts` | signed-out sees only public records |
| pending media | `pending-membership.spec.ts` | pending sees only public media |
| album public | `photos.spec.ts` | pending sees only public albums |
| slideshow public | `photos.spec.ts` | signed-out slideshow only for public albums |
| family approved-only | `family-explorer.spec.ts` | signed-out and pending denied; approved member reads the tree |

## Open Risks And Blockers

- Photo and video bytes remain public by tokenized URL. The `isPublic` flag gates metadata, not object bytes. Claims-based Storage gating is a follow-up.
- The owner sets `isPublic: true` on existing media manually after deploy, so existing media stays non-public until then.
- Custom claim rollout: existing sessions lack `admin` until the token refreshes. `changeUserRole` sets the claim and the client refreshes on role change.
- Signed URL uploads change the public upload transport. Verify large-file progress, retries, and cancellation.
- `publicMedia` duplicates records. The trigger must remove entries when a record becomes non-public and on delete, or the public view drifts.

## Files Expected To Change

- `functions/src/claim-member-role.ts`
- `functions/src/change-user-role.ts`
- `functions/src/create-user-upload.ts`
- `functions/src/get-public-album.ts`
- `functions/src/media-public.ts` (new)
- `functions/src/get-public-albums.ts` (new)
- `functions/src/index.ts`
- `storage.rules.prod`
- `database.rules.json`
- `src/app/models/media/media.ts`
- `src/app/models/photo-album.ts`
- `src/app/services/media.service.ts`
- `src/app/services/photo-albums.service.ts`
- `src/app/services/user-upload.service.ts`
- `src/app/services/family-explorer.service.ts`
- `src/app/services/auth.service.ts`
- `src/app/components/media-list/media-list.component.ts`
- `src/app/components/media-explorer/media-explorer.component.ts`
- `src/app/components/media-audio/media-audio.component.ts`
- `src/app/components/media-video/media-video.component.ts`
- `src/app/components/admin-media-upload-video/admin-media-upload-video.component.html`
- `src/app/components/admin-media-upload-audio-album/admin-media-upload-audio-album.component.html`
- `src/app/components/photo-albums/photo-albums.component.ts`
- `src/app/components/photo-album-detail/photo-album-detail.component.ts`
- `src/app/components/photo-album-edit-dialog/photo-album-edit-dialog.component.html`
- `src/app/components/public-upload/public-upload.component.ts`
- `src/app/components/family-explorer/family-panel.component.html`
- `src/app/components/admin-family-explorer/*`
- The e2e specs listed above
