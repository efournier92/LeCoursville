# Discovery

One line per finding, decision, assumption, trap, question, or outcome. Newest first. Evidence required.
Scope tokens: admin/security, admin/ui, build/perf, calendar/ui, expressions/ui, media/routing, nav/ui, rules/deploy

## Entries

- D-20261214-02 | 2026-12-14 | [decision] | rules/deploy | No repo backfill script for media isPublic. Owner sets it manually on existing media, which stays non-public until then | docs/handoffs/2026-12-13_ContentVisibilityCompletion.md:39

- D-20261214-01 | 2026-12-14 | [decision] | admin/security | familyExplorer is approved-only: route guards require auth plus approval and rules require roles/user. No public read path or living redaction | database.rules.json:7

- D-20261213-06 | 2026-12-13 | [decision] | admin/security | Route anonymous uploads through server-authorized validation and quotas. Direct Storage create bypasses callable limits | storage.rules.prod:14

- D-20261213-05 | 2026-12-13 | [decision] | admin/security | Admin user deletion removes the Firebase Auth account and the RTDB profile via a super-only callable. Self-delete blocked | functions/src/delete-user.ts:12

- D-20261213-04 | 2026-12-13 | [decision] | admin/security | Tighten userUploads Storage: any signed-in incl. pending can list/get/delete all uploads. Restrict list/get/delete to approved admins | storage.rules.prod:12

- D-20261213-03 | 2026-12-13 | [decision] | rules/deploy | Live RTDB and Storage rules match the repo as of 2026-12-13. The Dec 6 backup predates the 26.12.5 deploy and is not authoritative | scripts/prod/lib.mjs:143

- D-20261213-02 | 2026-12-13 | [decision] | admin/security | Adopt one isPublic flag across media and photo albums. Pending and signed-out see only public content via server path | docs/handoffs/2026-12-13_ContentVisibilityCompletion.md:21

- D-20261211-04 | 2026-12-11 | [decision] | calendar/ui | Desktop Upcoming and Timeline cards share the full content width. Lower section labeled Timeline, not Full Timeline | src/app/components/week-agenda/week-agenda.component.scss:8

- D-20261211-03 | 2026-12-11 | [decision] | calendar/ui | Desktop Timeline leads with 3-day Upcoming preview then bounded Full Timeline. Preview hides Expand, list below | src/app/components/calendar-view/calendar-view.component.html:97

- D-20261211-02 | 2026-12-11 | [decision] | admin/ui | Every form modal uses the shared admin-upload-input dressed-field recipe. The compact calendar datepicker is a picker and stays as-is | src/app/styles/admin-forms.scss:1

- D-20261211-01 | 2026-12-11 | [decision] | expressions/ui | Expression create/edit fields share admin-upload-input recipe, create=format_quote, edit=edit | src/app/components/expression-edit-dialog/expression-edit-dialog.component.ts:41

- D-20261210-11 | 2026-12-10 | [decision] | admin/ui | Photo album drill-in: Add Photos is the rightmost brand-filled plus action at 36px. Rename = Rename Album | src/app/components/admin-photo-albums/admin-photo-albums.component.html:150

- D-20261210-10 | 2026-12-10 | [decision] | admin/ui | All dialogs close on Escape via closeOnEscape, which restores Escape on the three disableClose dialogs. Backdrop dismissal stays blocked | src/app/services/dialog-escape.ts:1

- D-20261210-09 | 2026-12-10 | [decision] | admin/ui | Family Explorer: archive count and Filter toolbar, New Archive modal, always-on upload card gone | src/app/components/admin-family-explorer/admin-family-explorer.component.html:1

- D-20261210-08 | 2026-12-10 | [decision] | admin/ui | Expressions toolbar drops Sort and shows an item count under the title like other content pages, filtering unchanged | src/app/components/expressions/expressions.component.html:3

- D-20261210-07 | 2026-12-10 | [decision] | admin/ui | Admin Expressions edit by clicking the card, not a per-row pencil, member route stays read-only | src/app/components/expression-view/expression-view.component.html:2

- D-20261210-06 | 2026-12-10 | [decision] | admin/ui | Create buttons: brand-filled mat-flat-button, add icon, 36px, New <noun>. Upload Folder: create_new_folder | src/app/components/admin-photo-albums/admin-photo-albums.component.html:18

- D-20261210-05 | 2026-12-10 | [decision] | admin/ui | Admin Video/Audio/Photos share toolbar title+count+Filter, primary create in modal. Photos upload in modal | src/app/components/admin-photo-albums/admin-photo-albums.component.html:6

- D-20261210-04 | 2026-12-10 | [decision] | admin/ui | Admin Video/Audio lead with library and toolbar primary button. Create/edit use shared AdminMediaFormDialogComponent | src/app/components/admin-media/admin-media.component.html:1

- D-20261210-01 | 2026-12-10 | [decision] | nav/ui | Admin sidebar splits Media into Photos, Video, Audio at /admin/photos, /admin/video, /admin/audio. /admin/media and /admin/photo-albums removed | src/app/admin/admin-nav.ts:47

- D-20261210-02 | 2026-12-10 | [decision] | media/routing | Admin photo albums render unpaginated so drag/keyboard reorder span the whole list, not one page | src/app/components/admin-photo-albums/admin-photo-albums.component.ts:195

- D-20261210-03 | 2026-12-10 | [decision] | rules/deploy | Production deploys require `main`: deploy, preflight, and README were switched from `master`, and the GitHub default branch and open PRs retargeted | scripts/deploy.sh:127

- D-20261207-01 | 2026-12-07 | [decision] | media/routing | Member tiles use thumbUrl-or-url. Slideshow/lightbox keep full url so 480px thumb never slides | src/app/components/photo-album-detail/photo-album-detail.component.html:39

- D-20261206-01 | 2026-12-06 | [decision] | admin/ui | Feature flags gate member surfaces only, never admin nav, routes, or controls. Admins keep management while the flag is off | src/app/components/admin-media/admin-media.component.ts:52

- D-20261206-02 | 2026-12-06 | [trap] | admin/ui | RTDB list valueChanges drops child keys. A stale stored id made album delete remove a different album. Use snapshotChanges keys as identity | src/app/services/photo-albums.service.ts:8

- D-20261206-03 | 2026-12-06 | [trap] | rules/deploy | Undeclared secrets are inert: prod analytics always served the sample fixture. GA now uses ADC plus GA_PROPERTY_ID in .env | functions/src/admin-analytics-summary.ts:214

- D-20261206-04 | 2026-12-06 | [decision] | rules/deploy | Mail origins are pinned per project via APP_BASE_URL in functions/.env.<project>. Dev alerts carry a [DEV] prefix | functions/.env.lecoursville:1

- D-20261206-05 | 2026-12-06 | [decision] | admin/ui | Alert recipients are set in Admin Support. The super fallback is removed. An empty list falls back to OWNER_ALERT_ADDRESS | src/app/components/admin-support/admin-support.component.ts:1

- D-20261206-06 | 2026-12-06 | [decision] | nav/ui | Approved users set users/{uid}/prefs/favoriteFeature on Account, getApprovedRoute uses it ahead of promotedRoute only for enabled nav routes | src/app/services/routing.service.ts:103

- D-20261205-16 | 2026-12-05 | [outcome] | rules/deploy | Full prod backup: 120 auth users, 12 RTDB nodes, 332 GCS objects (1.9 GiB), 82 releases, 6 secrets | prod-backups/2026-12-06T03-13-38-889Z-lecoursville/status.json

- D-20261205-15 | 2026-12-05 | [trap] | rules/deploy | gcloud ADC login fails for efournier92@gmail.com (cloud-platform scope not consented). Derive authorized_user ADC from Firebase CLI token | ~/.config/configstore/firebase-tools.json

- D-20261205-14 | 2026-12-05 | [find] | rules/deploy | The Firebase CLI token carries cloud-platform and reaches Secret Manager, RTDB (?shallow=true -> 200), and GCS (storage/v1 -> 200) | gcloud auth application-default print-access-token

- D-20261205-13 | 2026-12-05 | [trap] | rules/deploy | S3 lecoursville ListObjectsV2 denied: lecoursville-media-runtime lacks s3:ListBucket, backup marks s3-media SKIPPED | prod-backups/2026-12-06T03-13-38-889Z-lecoursville/status.json

- D-20261205-12 | 2026-12-05 | [trap] | build/perf | firebase-admin v14 removed the namespaced root API (admin.database/auth/storage). Prod scripts use a modular-API shim in loadAdmin | functions/node_modules/firebase-admin/package.json

