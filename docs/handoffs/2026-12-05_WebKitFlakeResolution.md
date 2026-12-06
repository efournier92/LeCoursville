# WebKit E2E Flake Resolution Handoff

Date: 2026-12-05. Topic: eliminate the residual WebKit suite flakes so full
chromium, WebKit, and Firefox runs genuinely pass, and profile the suite for
speed so it runs faster without losing accuracy. Do not paper over flakes with
retries, `test.skip`, or forced sign-off, and do not buy speed by weakening
isolation or coverage.

Repo: `/Users/e/mnt/bnk/cs/lecoursville`. Base commit: `947cf493` (master,
PR #75 merged). The goal is a full `npm run e2e:gate` whose three browser
projects each report `unexpected: 0` with `retries: 0`.

## Current State

Done:

- Readiness commits are merged and pushed: `a806ddd8` (auth guard reload fix plus
  e2e regression) and `9e8d29fd` (deploy runbook, `scripts/prod/*`, package
  aliases, discovery entries), PR #75, merge commit `947cf493`.
- `npm run check` passes: 119 test files, 980 tests, 42s.
- Isolated gate at `947cf493` (worktree `/tmp/lc-gate`): chromium
  `617 expected / 0 unexpected / 0 flaky`, firefox
  `617 expected / 0 unexpected / 0 flaky`. Evidence:
  `/tmp/lc-gate/.gate-results/chromium.json` and `firefox.json`.
- Every observed WebKit flake passes when run in isolation.

In progress (this handoff): the WebKit full suite never reports a fully green
run. Each attempt flakes on 1 to 3 different, unrelated specs. WebKit green is
the only missing gate artifact. `.gate-results/webkit.json` does not exist
because the gate only writes it on a fully green stage.

Branch state:

- `master` is at `947cf493`, synced to `origin/master` (`0 0`).
- The working tree is currently dirty with ANOTHER session's in-progress work
  (39 files: admin components, a new `admin-alert-recipients/`, extra e2e specs).
  Do not stash, revert, amend, or commit those files. Own a clean tree before
  touching anything.

## Observed WebKit Flakes

Each row is a different run. None overlaps a change in `947cf493`; chromium and
firefox pass every one of these consistently.

| Spec | Line | Symptom | Isolation result |
|---|---|---|---|
| `e2e/specs/calendar-print.spec.ts` | 352 | 60s timeout on `calendar-print-customize.click()` after `login()` + `goto(PRINT_URL)` | passed alone |
| `e2e/specs/admin-system.spec.ts` | 487 | `toBeVisible()` fails on `admin-recovery-list` / recovery row | passed alone (1.8s), and passed in the next full run |
| `e2e/specs/account-recovery.spec.ts` | 585 | 60s timeout in the admin alert-recipient add/remove/trigger flow | passed with the other two (7.8s) |
| `e2e/specs/songs.spec.ts` | 315 | `toBeVisible()` on `song-body-chord-over` / `song-body-inline` | passed in isolation |
| `e2e/specs/songs.spec.ts` | 347 | `toBeVisible()` on `song-body-inline` | passed in isolation |

Logs: `/tmp/lc-webkit2.log`, `/tmp/lc-webkit3.log`. The isolated worktree is
`/tmp/lc-gate` (detached `947cf493`, with `src/environments/` copied in because
that directory is gitignored).

## Working Hypothesis

All failures happen on WebKit after `login()` then `goto()` to a data-heavy
admin, print, or song page, where the assertion fires before the destination's
RTDB streams hydrate under load. `e2e/helpers/auth.ts` `login()` proves auth
persistence (pathname changed plus the cached `user` record in localStorage) but
proves nothing about the destination page being data-ready. When the machine is
also running another emulator/Playwright suite, WebKit loses that race and the
page-level locators time out. Firefox and chromium absorb the load, WebKit does
not.

Secondary factor: an unrelated `opencode --agent chief-go` session repeatedly
runs `npm run e2e:fast` on ports 5000/9000/9099/9199/5001 and rewrites
`dist/lecoursville/browser/assets/e2e-fixtures`. That produced a first raw gate
failure with mass `ENOENT` and "multiple instances of the emulator suite". Treat
concurrency as a confound to remove before trusting any diagnosis (see trap
`D-20261205-08`).

## Next Actions (ordered)

1. Get exclusive machine access. Stop or pause the other `chief-go` session and
   confirm no stray processes: `pgrep -fl 'playwright|seed.mjs|emulators:exec'`
   and `lsof -nP -iTCP:5000 -iTCP:9000 -iTCP:9099 -iTCP:9199 -iTCP:5001`.
   Work in a clean worktree at `947cf493`, not the dirty master tree.
2. Reproduce deterministically: run the full WebKit project at least 3 times
   back to back and tabulate which specs fail and how often. Target the set that
   fails under repetition, not a one-off.
3. Diagnose from evidence, not guesses. For each failing run open the trace and
   screenshot (`npx playwright show-trace test-results/<case>/trace.zip`) and
   classify the cause:
   - destination data not hydrated (assertion too early), or
   - auth guard redirect race after `goto`, or
   - animation / layout settle not complete (sub-pixel).
4. Fix at the root, honoring the repo test policy (`retries` stay 0, no
   `test.skip`, no arbitrary sleeps, restore mutated state, import `test` from
   `e2e/helpers/fixture.ts`):
   - Add a destination-ready helper (for example `e2e/helpers/ready.ts`) that
     waits for a stable per-page testid or data-ready marker after `goto`, then
     call it in the failing specs above.
   - Audit `e2e/helpers/auth.ts` `login()`: the navbar settle is bounded and
     best-effort (15s). If the destination can render before its data streams
     hydrate, wait on that page's own readiness marker instead of relying on the
     global settle.
   - If the root cause is load rather than a missing signal, bound the gate's
     parallel workers for WebKit and document why, but still fix the missing
     readiness wait so the spec is correct at `workers: 1` too.
5. Prove it actually passes: 3 consecutive full WebKit runs with
   `unexpected: 0`, then one full `npm run e2e:gate` green across chromium,
   WebKit, and Firefox. Confirm `.gate-results/webkit.json` now exists and its
   `stats.unexpected` is 0. Capture the proof in the commit message.
6. Update or add e2e coverage for any behavior change, per `AGENTS.md`. Read
   `docs/testing/TEST_POLICY.md` first.

## Performance And Speed (Do After Correctness)

Measure first, optimize only after WebKit is genuinely green. Accuracy wins ties:
a faster run with any `unexpected` is a regression, not a win.

Baseline from this session (`947cf493`, otherwise idle machine, `retries: 0`):

- chromium stage ~8.9 min, WebKit ~12 to 14 min, Firefox ~11.4 min.
- Full `npm run e2e:gate` ~35 to 40 min, with four emulator boots (the
  `storage-prod` pass, chromium+rules, WebKit, Firefox) and 617 tests per
  browser project.
- Per-test real form sign-in (`e2e/helpers/auth.ts` `login()`) runs in nearly
  every test and is the dominant app-side cost.
- A fresh `npm --prefix functions ci` runs on every gate, plus functions cold
  starts (`onAdminAlertCreated` polls up to 30s).
- `scripts/e2e/gate.sh` reseeds between the rules, chromium, WebKit, and Firefox
  projects.

Safe speedups (keep accuracy):

1. Auth session reuse. Capture one Playwright `storageState` per role and set it
   in `playwright.config.ts` `use.storageState` so most specs skip the form
   login. `firebase.service.ts` sets `browserLocalPersistence`, so the auth token
   lives in localStorage and survives `storageState`. Keep the real form login
   for the specs that test auth itself (`e2e/specs/auth.spec.ts`,
   `security.spec.ts` login cases, logout flows). Verify the RTDB user record is
   still fetched after restore and that an expiring token refreshes.
2. Cache functions install. Stop running a fresh `npm --prefix functions ci`
   each gate (`scripts/e2e/gate.sh:25`); reuse `functions/node_modules` or
   install with the npm cache (`--prefer-offline`), and still run
   `npm --prefix functions run build` plus the functions tests.
3. Warm functions once per emulator boot before suites that trigger alerts, so
   the first `onAdminAlertCreated` call is not a cold start.
4. Build the e2e bundle once and reuse (already done); `e2e:fast` already reuses
   `dist` when `src` is unchanged (`scripts/e2e/fast.sh:12`). Keep it.
5. Replace auxiliary fixed caps with readiness signals that resolve immediately
   when the app is ready and only pay the cap when it is not. The 15s navbar
   settle in `e2e/helpers/auth.ts` is a cap, not a sleep, so tighten it only
   after the readiness helper from Next Actions lands.

Do not trade accuracy for speed without proof:

- Do not raise Playwright `workers` until the flakes are fixed; the flake rate is
  load-sensitive, so more parallelism hides bugs rather than fixing them.
- Do not merge the per-browser emulator boots. `scripts/e2e/gate.sh:38` uses a
  fresh emulator per browser on purpose because Storage objects and emulator
  process state bleed across projects. Combine only after proving isolation.
- Do not remove the reseeds between projects without equivalent isolation.
- Keep `retries: 0`, no `test.skip`, deterministic waits only (`AGENTS.md`,
  `docs/testing/TEST_POLICY.md`).

Measure the result the same way: parse `test-results/e2e-results.json` durations
to list the slowest specs before and after, and compare per-stage wall time from
the `.gate-results/*.json` `stats.duration`. Report the before and after numbers
alongside the green proof.

## Verify Commands

```bash
git -C /tmp/lc-gate rev-parse --short HEAD          # expect 947cf493
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
npx playwright test --project=webkit                # run at least 3x, exclusive machine
npm run check
npm run e2e:gate
```

Done when three consecutive WebKit runs and one full gate are genuinely green
with `retries: 0`, and `.gate-results/{chromium,webkit,firefox}.json` each report
`unexpected: 0`.

## Open Risks / Blockers

- Concurrent emulator runs (the other `chief-go` session, or a stale `seed.mjs`)
  corrupt `dist` fixtures and share the emulator ports. Remove them first or the
  diagnosis is noise.
- WebKit flake rate appears load-sensitive. A green run obtained by reducing
  parallel load is not proof on its own; the readiness wait must hold at
  `workers: 1`.
- H1 is still unmet: no Admin SDK credentials on this host, so `prod:preflight`,
  `prod:backup`, and the roles tools cannot read production. Out of scope for
  this handoff.
- Discovery is opted in (`docs/discovery/` exists). Candidate entry to log when
  you own a clean tree: WebKit full-suite flakes vary per run and localize to
  post-`goto` assertions on data-heavy pages; chromium and firefox stay green.
  Link trap `D-20261205-08` for the concurrent-seed failure mode.
