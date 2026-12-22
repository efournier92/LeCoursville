# App Check And reCAPTCHA Enterprise Rollout

Date: 2026-12-17. Status: deferred follow-up. Captures the accepted CAPTCHA decision from the anti-bot redteam so a later session can execute it without re-deriving context.

## Current State

- `main` includes PR #81 and `Release 26.12.17`.
- Dev is deployed at `26.12.17` with Identity Platform enabled.
- Prod has not been deployed with the anti-bot package.
- Both `lecoursville` and `lecoursville-dev` are on Identity Platform (`subtype: IDENTITY_PLATFORM`).
- `guardSignup` (`beforeCreate`) and `auditLogin` (`beforeSignIn`) blocking triggers are registered on Dev.
- App Check is not active. `src/app/services/firebase.service.ts:15` imports `ReCaptchaV3Provider`, and `src/environments/environment.prod.ts:5-7` leaves `appCheckSiteKey` commented out.
- `guardSignup` reads `additionalUserInfo.recaptchaScore` at `functions/src/signup-guard.ts:68-71` but absent score passes, so that gate is inert until Identity Platform reCAPTCHA Enterprise is configured.

## Decision

- Use invisible, score-based reCAPTCHA Enterprise through Firebase App Check on Authentication.
- Leave "Use checkbox challenge" off. Real users get no click and no puzzle.
- Reject click-only "Not a robot" widgets. They are bypassable by relay or farm services, add accessibility and privacy cost, and do not protect direct Identity Platform `accounts:signUp` calls.
- Site keys are public identifiers, not secrets.
- Free tier is 10,000 assessments per month per Google Cloud organization. Paid tiers apply above that.

## Console Prerequisites

Complete for both `lecoursville` (Prod) and `lecoursville-dev` (Dev).

1. Open Google Cloud Console, reCAPTCHA Enterprise, and enable the API if prompted.
2. Create a score-based web key.
   - Leave "Use checkbox challenge" off.
   - Prod domains: `lecoursville.com`, `lecoursville.web.app`, `lecoursville.firebaseapp.com`.
   - Dev domains: `lecoursville-dev.web.app`, `lecoursville-dev.firebaseapp.com`, `localhost`.
3. Record the site key. It is safe to place in local environment files but not required in git.
4. Open Firebase Console, App Check, the web app, and choose the reCAPTCHA Enterprise provider.
5. Paste the matching site key.
6. Leave App Check enforcement for Authentication off until the rollout reaches that step.

## Environment Keys

- Dev key goes in `src/environments/environment.ts` at the `appCheckSiteKey` field. The current value is `undefined` at line 9.
- Prod key goes in `src/environments/environment.prod.ts` by uncommenting the field at line 7.
- Environment files are gitignored and local to the deploy host.
- The key is a public site key. No API secret or service account key is needed.

## Required Code Changes

Not implemented yet. Do these in a follow-up branch.

1. Switch `src/app/services/firebase.service.ts` from `ReCaptchaV3Provider` to `ReCaptchaEnterpriseProvider`.
2. Keep the existing `env.appCheckSiteKey` guard and auth-emulator debug-token path.
3. Add a deploy or preflight guard so Prod cannot build with App Check enforcement intended but no site key in the bundle.
4. Resolve the score check gap.
   - App Check rejects tokenless Authentication requests at the platform layer.
   - App Check does not populate `additionalUserInfo.recaptchaScore` in the Auth blocking event by itself.
   - Either enable Identity Platform reCAPTCHA Enterprise bot protection as a second integration or remove the inert score branch.
   - If the score branch stays, fix C-20261217-01 so the score check runs before the IP rate-limit commit.
   - Define and test the missing-score and non-numeric-score behavior.
5. Keep the existing invisible client honeypot and 1200ms dwell check. They were explicitly kept in the redteam walkthrough.

Sketch:

```ts
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
...
provider: new ReCaptchaEnterpriseProvider(env.appCheckSiteKey),
```

## Rollout Order

1. Dev with enforcement off
   - Confirm Dev functions are deployed. They are live at `26.12.17`.
   - Deploy the web app with the Dev Enterprise key.
   - Leave App Check Authentication enforcement off.
   - Monitor App Check token issue and verification metrics for at least one day.
   - Smoke test sign-in, sign-up, password reset, admin flows, and Google sign-in if enabled.
2. Prod with enforcement off
   - Deploy functions first, then the web app with the Prod Enterprise key, under the normal gate and deploy sign-off.
   - Leave enforcement off and monitor for the same period.
3. Dev enforcement on
   - Firebase Console, App Check, Authentication, enable enforcement.
   - Allow up to 15 minutes to propagate.
   - Re-run all smoke flows.
   - Prove direct API rejection with a tokenless `accounts:signUp` request using the public web API key. It must fail.
4. Prod enforcement on
   - Enable in a low-traffic window.
   - Watch sign-in and sign-up failures immediately.
   - Roll back by turning Authentication enforcement off in the console. No deploy is needed.
5. Optional later phases
   - Enable Identity Platform reCAPTCHA Enterprise bot protection if a numeric risk score is needed in `guardSignup`.
   - Enable Identity Platform activity logging if failed sign-ins must be audited. Blocking functions currently fire only on successful sign-up and sign-in.
   - Do not enable App Check enforcement for RTDB, Storage, or Functions as part of this rollout.

## Verification

- App Check metrics show verified browser tokens before enforcement.
- Dev and Prod Auth flows pass after enforcement.
- A tokenless REST request to Identity Platform fails once enforcement is on.
- Dev Identity Platform config still lists `beforeCreate` as `guardSignup` and `beforeSignIn` as `auditLogin`.
- Rollback is confirmed by disabling Authentication enforcement and retesting one sign-in.

## Open Risks

- App Check enforcement for Authentication is Preview according to Google Cloud documentation.
- App Check token refresh is roughly hourly per active client, so the 10,000 monthly assessment free tier covers normal family traffic.
- The Auth emulator hardcodes IP and user agent values, so e2e cannot prove the production attestation path.
- No reCAPTCHA Enterprise site keys exist yet.
- `loginAudit` retention and purge policy is still deferred.

## References

- `docs/critique/2026-12-17_AntiBotHandling.md`
- `docs/handoffs/2026-12-17_AntiBotRedteam.md`
- Discovery entries D-20261217-01 through D-20261217-04
