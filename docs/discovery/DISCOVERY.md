# Discovery

One line per finding, decision, assumption, trap, question, or outcome. Newest first. Evidence required.
Scope tokens: admin/security, admin/ui, build/perf, expressions/ui, media/routing, nav/ui, rules/deploy

## Entries

- D-20261230-13 | 2026-12-30 | [trap] | rules/deploy | Real Firebase Hosting matched glob `**/!(*.*)` on `/`, emulator did not. Use regex `^/[^.]+$` for route headers | firebase.json:39
- D-20261230-12 | 2026-12-30 | [outcome] | rules/deploy | Landing trim applied: sitemap/proxy/dev robots/screenshots removed, headers + auth guard fixed. check 135/1223, landing e2e 6 pass | scripts/hosting/stage.mjs:1
- D-20261230-11 | 2026-12-30 | [outcome] | rules/deploy | C-17..48 converged. verify commands pass. emulator finds / and /signin cache miss, screenshots public 200. no commit | docs/critique/2026-12-30_LandingSeoPremise.md:1
- D-20261230-10 | 2026-12-30 | [decision] | rules/deploy | Dev crawlable noindex + X-Robots-Tag. GSC verify first. footer meta-only. drop signed-in hint script and test | docs/critique/2026-12-30_LandingSeoPremise.md:1
- D-20261230-09 | 2026-12-30 | [decision] | rules/deploy | Widen scope to screenshots/README + X-Robots-Tag. keep minimal prod signpost. trim sitemap/proxy/staging | docs/critique/2026-12-30_LandingSeoPremise.md:1
- D-20261230-05 | 2026-12-30 | [decision] | rules/deploy | Landing is a brand signpost with no visible footer. Dev deindex uses crawlable noindex not Disallow. Signed-in hint superseded by D-20261230-10 | scripts/hosting/landing.html:1
- D-20261230-03 | 2026-12-30 | [outcome] | rules/deploy | Landing redteam C-01..16 converged. Landing, dev robots, stage and deploy checks updated. check and landing e2e 5 pass | docs/critique/2026-12-30_LandingSeoPremise.md:1
- D-20261230-04 | 2026-12-30 | [decision] | rules/deploy | Supersedes D-20261228-01. Landing is static index.html at /, shell is app.html via rewrite, /signin is auth | angular.json:46, firebase.json:29
- D-20261223-16 | 2026-12-23 | [outcome] | build/perf | Initial bundle error budget raised 2.7mb to 2.8mb for production and e2e. check, functions tests, and admin-upload e2e pass. Updates D-20261223-05 | angular.json:102
- D-20261223-15 | 2026-12-23 | [trap] | admin/security | Upload Approve used browser getBlob, CORS-blocked on Firebase Storage. approveUserUpload callable copies server-side. ZIP still uses getBlob | functions/src/approve-user-upload.ts:1
- D-20261223-12 | 2026-12-23 | [decision] | media/routing | Songs filter labeled Filter with right-aligned Play opens filtered/sorted rows as playlist | src/app/components/media-explorer/media-explorer.component.html:170
- D-20261223-11 | 2026-12-23 | [decision] | media/routing | One shared queue-driven app-audio-player. AudioSongsPlayerComponent removed. Supersedes D-20261223-10 | src/app/components/audio-player/audio-player.component.ts:1
- D-20261223-09 | 2026-12-23 | [decision] | media/routing | Queue is a frozen snapshot of filtered sorted visibleSongs at click. No shuffle or repeat. Search and sort leave queue unchanged | docs/specs/2026-12-23_AudioSongsPlayerUx.md:1
- D-20261223-08 | 2026-12-23 | [decision] | media/routing | Now-playing metadata is stripped title plus artist, album title, year and optional cover. Download and Share target current track | docs/specs/2026-12-23_AudioSongsPlayerUx.md:1
- D-20261223-07 | 2026-12-23 | [decision] | media/routing | Share link /media/audio?id=<trackId> opens Songs title-ascending queue. Hidden shows only This song isn't available. | docs/specs/2026-12-23_AudioSongsPlayerUx.md:1
- D-20261223-06 | 2026-12-23 | [decision] | media/routing | Media Audio has Albums default plus Songs table view. Clicking a song reuses the album player with track preselected | src/app/components/audio-songs/audio-songs.component.ts:35
- D-20261223-05 | 2026-12-23 | [outcome] | admin/ui | Click-to-open edit modals verified for admin Families, Family Trees, Alert Recipients, Photos, Expressions. Unit/focused e2e pass. npm run check stops at bundle budget | angular.json:102
- D-20261223-04 | 2026-12-23 | [decision] | admin/ui | Admin Families, Family Trees, Alert Recipients, Photos, Expressions use clickable rows opening shared edit dialogs | src/app/components/admin-families/admin-families.component.html:142
- D-20261223-03 | 2026-12-23 | [decision] | expressions/ui | expression-view supports no editing. Admin editing lives only on admin surfaces | src/app/components/expression-view/expression-view.component.html:49
- D-20261223-02 | 2026-12-23 | [decision] | admin/ui | Naked edit/delete redteam: keep explicit per-row Edit/Delete controls with 44px action token. Row click-to-open stays admin-users only | docs/critique/2026-12-23_NakedActionIcons.md:8
- D-20261223-01 | 2026-12-23 | [decision] | admin/ui | Admin Users rows are click-to-open with trailing chevron. Edit/delete live in User Edit modal | src/app/components/admin-users/admin-users.component.html:110
- D-20261222-12 | 2026-12-22 | [trap] | rules/deploy | deploy.sh never checks for a clean tree. A dirty deploy builds the worktree, commits only version files as Release, and tags a commit without the code | scripts/deploy.sh:109
- D-20261222-10 | 2026-12-22 | [decision] | admin/ui | Admin timestamps use local 24-hour YYYY-MM-DD-HHmm minute precision via formatAdminTimestamp. Calendar dates stay date-only | src/app/components/shared/timestamp-format.ts:1
- D-20261222-09 | 2026-12-22 | [decision] | admin/security | Bare /family-trees index reads new familyTreeIndex node (approved read, super write). The familyTrees root stays super-only | src/app/app-routing.module.ts:98
- D-20261222-08 | 2026-12-22 | [decision] | rules/deploy | Old familyExplorer data is disposable: no data migration or legacy RTDB node/rules. Deploy familyTrees app and rules together | docs/handoffs/2026-12-22_FamilyTreeRename.md:1
- D-20261222-07 | 2026-12-22 | [decision] | nav/ui | Live feature name is Family Trees plural: routes, admin, labels, identifiers, tests and RTDB node familyTrees. Supersedes D-20261222-06 label | src/app/app-routing.module.ts:97
- D-20261222-06 | 2026-12-22 | [outcome] | nav/ui | Family Tree rename done with redirects for legacy links and returnUrl. Supersedes Family Explorer labels in D-20261222-01 and D-20261222-04 | docs/handoffs/2026-12-22_FamilyTreeRename.md:1
- D-20261222-05 | 2026-12-22 | [decision] | nav/ui | Rename Family Explorer to Family Tree everywhere live: routes, admin, identifiers, tests, RTDB key. Keep old link redirects | docs/handoffs/2026-12-22_FamilyTreeRename.md:1
- D-20261222-04 | 2026-12-22 | [outcome] | nav/ui | Family Explorer polish verified: `npm run check` 127 files/1112 tests and 162 focused e2e passed, full `e2e:gate` not run | docs/handoffs/2026-12-22_FamilyExplorerPolishAndAuthReturn.md:1
- D-20261222-03 | 2026-12-22 | [trap] | nav/ui | AppComponent root bounce must skip `/?returnUrl=` or an auth return is rewritten before the flow consumes it | src/app/app.component.ts:237
- D-20261222-02 | 2026-12-22 | [decision] | nav/ui | AuthGuard keeps returnUrl via UrlTree on sign-in, sign-up, Google. Pending signups keep sessionStorage `authReturnUrl`, auto-land on approval | src/app/services/auth-guard.service.ts:28
- D-20261222-01 | 2026-12-22 | [decision] | nav/ui | Family Explorer renders in the regular app shell: logo routes home, one labeled Menu trigger, active context link, Upload/Account utility divider | src/app/app.component.ts:265
- D-20261218-01 | 2026-12-18 | [outcome] | media/routing | Dev media seed uses curated public-domain assets staged in ignored tmp/public-domain-media, pending ledger sign-off | docs/handoffs/2026-12-18_DevPublicDomainMediaUpload.md:1
- D-20261214-02 | 2026-12-14 | [decision] | rules/deploy | No repo backfill script for media isPublic. Owner sets it manually on existing media, which stays non-public until then | docs/handoffs/2026-12-13_ContentVisibilityCompletion.md:39
- D-20261214-01 | 2026-12-14 | [decision] | admin/security | familyExplorer is approved-only: route guards require auth plus approval and rules require roles/user. No public read path or living redaction | database.rules.json:7
