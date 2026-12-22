# Anti-Bot Redteam Handoff

## Current State

Three uncommitted feature branches exist as worktrees off `main` at `e9cc8bd5`. The main tree still has unrelated uncommitted auth typo and dev-seed edits that were not touched.

- `2026-12-17_BotSignupDefense` at `/private/mnt/bnk/cs/lecoursville-wt-bot-signup-defense`: client honeypot and 1200ms dwell guard plus `guardSignup` Auth blocking function with UA blocklist, 10-per-IP-hour rate limit, soft reCAPTCHA score check, unit tests, and auth e2e. Auth e2e passed 43.
- `2026-12-17_DenyPendingAccount` at `/private/mnt/bnk/cs/lecoursville-wt-deny-pending-account`: super-admin Deny button in the pending account modal, destructive confirm, `deleteUser` callable reuse, email copy update, unit tests, and pending-membership e2e passed 16.
- `2026-12-17_LoginAudit` at `/private/mnt/bnk/cs/lecoursville-wt-login-audit`: `beforeUserSignedIn` blocking function writing `loginAudit` rows with IP and user agent, super-only read rules, unit tests, auth e2e passed 41, rules e2e passed 32.
- Redteam ledger: `docs/critique/2026-12-17_AntiBotHandling.md` (24 findings, 14 settled, 10 human-facing collapsed to 5 decisions plus 2 folded defaults). Ledger validates with `check_critique.py`.
- Discovery entries D-20261217-01 through D-20261217-04 are in `docs/discovery/archive/` because the index is at the 8 KB cap.

## Key Decisions

- Human choices from redteam walkthrough: implement App Check with invisible reCAPTCHA Enterprise for the server bot signal, add login audit TTL plus purge and per-UID write cadence, add short-lived hashed-email deny cooldown with admin override, add coalesced new-account alert digest with global send budget, keep Angular honeypot and dwell checks, and keep `loginAudit`.
- Folded defaults accepted: keep the client test scaffolding because the dwell check stays, and keep the reCAPTCHA score check under Enterprise.
- Settled reversible fixes still to implement: move score check before rate-limit commit (C-01), fix auth/internal-error message when Auth user already exists (C-03), add `loginAudit` client-write rules tests (C-17), add rendered deny alert and concurrency tests (C-18), keep UA list (C-22), optionally remove redundant `loginAudit` `id` field (C-24).
- Discovery links: D-20261217-01, D-20261217-02, D-20261217-03, D-20261217-04.

## Next Actions

1. Settle D-20261217-04 branch layout, then implement accepted fixes on the chosen branch(es).
2. On BotSignupDefense: reorder score check before rate limit, enable App Check with reCAPTCHA Enterprise and explicit missing/invalid score behavior, add tests.
3. On LoginAudit: add TTL sweep, per-UID cadence cap, deny/delete purge, and client-write rules tests.
4. On DenyPendingAccount plus shared functions: add hashed-email re-signup cooldown with admin override, new-account alert digest with global send budget, and missing deny tests.
5. Re-run redteam convergence after fixes and update the ledger statuses.
6. Execute the deferred CAPTCHA rollout from `docs/runbooks/2026-12-17_AppCheckReCaptchaRollout.md`.

## Verify Commands

- `python3 /Users/e/.config/opencode/skills/redteam/scripts/check_critique.py docs/critique/2026-12-17_AntiBotHandling.md`
- `git -C /private/mnt/bnk/cs/lecoursville-wt-bot-signup-defense status -sb`
- `git -C /private/mnt/bnk/cs/lecoursville-wt-deny-pending-account status -sb`
- `git -C /private/mnt/bnk/cs/lecoursville-wt-login-audit status -sb`
- `npm --prefix /private/mnt/bnk/cs/lecoursville-wt-bot-signup-defense/functions test`
- `npm --prefix /private/mnt/bnk/cs/lecoursville-wt-login-audit/functions test`
- `JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home npm --prefix /private/mnt/bnk/cs/lecoursville-wt-bot-signup-defense run e2e:fast -- e2e/specs/auth.spec.ts`

## Open Risks

- App Check enforcement for Authentication is Preview and needs manual console setup plus a real site key. The current score check is inert until configured.
- Auth emulator hardcodes `127.0.0.1` and `NotYetSupportedInFirebaseAuthEmulator`, so production UA and IP paths cannot be exercised end to end in e2e.
- Ledger verdict remains NOT-CONVERGED until the accepted fixes are implemented and statuses reconciled.
- Main ledger, discovery archive entries, and this handoff are uncommitted.
