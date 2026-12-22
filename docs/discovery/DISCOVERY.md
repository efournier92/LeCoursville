# Discovery

One line per finding, decision, assumption, trap, question, or outcome. Newest first. Evidence required.
Scope tokens: admin/security, admin/ui, build/perf, calendar/ui, expressions/ui, media/routing, nav/ui, rules/deploy

## Entries

- D-20261222-12 | 2026-12-22 | [trap] | rules/deploy | deploy.sh never checks for a clean tree. A dirty deploy builds the worktree, commits only version files as Release, and tags a commit without the code | scripts/deploy.sh:109

- D-20261222-10 | 2026-12-22 | [decision] | admin/ui | Admin timestamps use local 24-hour YYYY-MM-DD-HHmm minute precision via formatAdminTimestamp. Calendar dates stay date-only | src/app/components/shared/timestamp-format.ts:1

- D-20261222-09 | 2026-12-22 | [decision] | admin/security | Bare /family-trees index reads new familyTreeIndex node (approved read, super write). The familyTrees root stays super-only | src/app/app-routing.module.ts:98

- D-20261222-08 | 2026-12-22 | [decision] | rules/deploy | Old familyExplorer data is disposable: no data migration or legacy RTDB node/rules. Deploy familyTrees app and rules together | docs/handoffs/2026-12-22_FamilyTreeRename.md:1

- D-20261222-07 | 2026-12-22 | [decision] | nav/ui | Live feature name is Family Trees plural: routes, admin, labels, identifiers, tests and RTDB node familyTrees. Supersedes D-20261222-06 label | src/app/app-routing.module.ts:97

- D-20261222-06 | 2026-12-22 | [outcome] | nav/ui | Family Tree rename done with redirects for legacy links and returnUrl. Supersedes Family Explorer labels in D-20261222-01 and D-20261222-04 | docs/handoffs/2026-12-22_FamilyTreeRename.md:1

- D-20261222-05 | 2026-12-22 | [decision] | nav/ui | Rename Family Explorer to Family Tree everywhere live, including routes, admin, identifiers, tests and RTDB key. Keep redirects for old shared links | docs/handoffs/2026-12-22_FamilyTreeRename.md:1

- D-20261222-04 | 2026-12-22 | [outcome] | nav/ui | Family Explorer polish verified: `npm run check` 127 files/1112 tests and 162 focused e2e passed, full `e2e:gate` not run | docs/handoffs/2026-12-22_FamilyExplorerPolishAndAuthReturn.md:1

- D-20261222-03 | 2026-12-22 | [trap] | nav/ui | AppComponent root bounce must skip `/?returnUrl=` or an auth return is rewritten before the flow consumes it | src/app/app.component.ts:237

- D-20261222-02 | 2026-12-22 | [decision] | nav/ui | AuthGuard keeps returnUrl via UrlTree on sign-in, sign-up, Google. Pending signups keep sessionStorage `authReturnUrl`, auto-land on approval | src/app/services/auth-guard.service.ts:28

- D-20261222-01 | 2026-12-22 | [decision] | nav/ui | Family Explorer renders in the regular app shell: logo routes home, one labeled Menu trigger, active context link, Upload/Account utility divider | src/app/app.component.ts:265

- D-20261218-01 | 2026-12-18 | [outcome] | media/routing | Dev media seed uses curated public-domain assets staged in ignored tmp/public-domain-media, pending ledger sign-off | docs/handoffs/2026-12-18_DevPublicDomainMediaUpload.md:1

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
