import { createHash } from 'node:crypto';
import { test, expect, type Page } from '../helpers/fixture';
import { login, logout, E2E_USERS } from '../helpers/auth';
import { deleteDb, findOutboundEmails, readDb, writeDb } from '../helpers/admin-db';

const E2E_API_KEY = 'AIzaSyDBhEg8J_knZVdhEWCIbtcKJak3glu_TKA';
const DB_NS = 'ns=lecoursville-dev-default-rtdb';

async function signUpNewAccount(email: string): Promise<{ uid: string; token: string }> {
  const res = await fetch(
    `http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${E2E_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'E2e-pass-2026', returnSecureToken: true }),
    },
  );
  const body = await res.json();
  if (!body.localId || !body.idToken) {
    throw new Error(`signUp failed: ${JSON.stringify(body)}`);
  }
  return { uid: body.localId, token: body.idToken };
}

async function deleteAuthAccount(token: string): Promise<void> {
  await fetch(
    `http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:delete?key=${E2E_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token }),
    },
  );
}

/** Finds the seeded user UID by scanning the users tree for its email. */
async function findUserUid(email: string): Promise<string> {
  const users = (await readDb<Record<string, { email?: string }>>('users')) ?? {};
  const found = Object.entries(users).find(([, u]) => u?.email === email);
  if (!found) {
    throw new Error(`seed user ${email} not found`);
  }
  return found[0];
}

/** True when the auth emulator still has an account for this email/password. */
async function accountExists(email: string): Promise<boolean> {
  const res = await fetch(
    `http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${E2E_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'E2e-pass-2026', returnSecureToken: true }),
    },
  );
  return res.ok;
}

/** Removes every trace a signup may have left, including audit and rate limits. */
async function cleanupSignup(email: string): Promise<void> {
  const res = await fetch(
    `http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${E2E_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'E2e-pass-2026', returnSecureToken: true }),
    },
  );
  const body = await res.json();
  const uid = body.localId as string | undefined;
  if (uid) {
    await deleteDb(`users/${uid}`);
    await deleteDb(`accountEvents/${uid}`);
    await deleteDb(`rateLimits/accountCreatedNotify/${uid}`);
    const loginAudit = (await readDb<Record<string, { uid?: string }>>('loginAudit')) ?? {};
    for (const [key, entry] of Object.entries(loginAudit)) {
      if (entry?.uid === uid) {
        await deleteDb(`loginAudit/${key}`);
      }
    }
  }
  await deleteDb('rateLimits/signupIp');
  if (body.idToken) {
    await deleteAuthAccount(body.idToken);
  }
  for (const mail of await findOutboundEmails('account_created')) {
    if ((mail.text ?? '').includes(email)) {
      await deleteDb(`outboundEmails/${mail.key}`);
    }
  }
  const audit = (await readDb<Record<string, { email?: string }>>('recoveryAudit')) ?? {};
  for (const [key, entry] of Object.entries(audit)) {
    if (entry?.email === email) {
      await deleteDb(`recoveryAudit/${key}`);
    }
  }
}

const MIN_SIGNUP_FILL_MS = 1200;

async function installSignupClock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let now = 1_700_000_000_000;
    Date.now = () => now;
    (window as unknown as { __advanceSignupClock: (ms: number) => void }).__advanceSignupClock = (ms) => {
      now += ms;
    };
  });
}

async function advanceSignupClock(page: Page, ms: number): Promise<void> {
  await page.evaluate((delta) => {
    (window as unknown as { __advanceSignupClock: (ms: number) => void }).__advanceSignupClock(delta);
  }, ms);
}

async function fillHoneypot(page: Page, value: string): Promise<void> {
  await page.getByTestId('auth-honeypot').evaluate((element, next) => {
    const input = element as HTMLInputElement;
    input.value = next;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

function signupIpHash(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 32);
}

test.describe('auth', () => {
  test('anonymous redirect: /contacts lands on the sign-in page', async ({ page }) => {
    await page.goto('/contacts');
    await expect(page).toHaveURL('/signin?returnUrl=%2Fcontacts');
    await expect(page.getByTestId('auth-email')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  });

  test('anonymous unknown URL still shows the sign-in page', async ({ page }) => {
    await page.goto('/definitely-not-a-route');
    await expect(page).toHaveURL('/signin');
    await expect(page.getByTestId('auth-email')).toBeVisible();
  });

  test('signed-out admin deep link returns to /admin/support after sign-in', async ({ page }) => {
    await page.goto('/admin/support');
    // A signed-out visitor is redirected promptly to the sign-in page with the
    // attempted URL preserved, without waiting for an RTDB record.
    await expect(page.getByTestId('auth-email')).toBeVisible({ timeout: 15000 });
    await expect(page).toHaveURL(/returnUrl=/);
    await page.getByTestId('auth-email').fill(E2E_USERS.admin.email);
    await page.getByTestId('auth-password').fill(E2E_USERS.admin.password);
    await page.getByTestId('auth-submit').click();
    await expect(page).toHaveURL('/admin/support', { timeout: 15000 });
  });

  test('signed-out family link preserves returnUrl and explains signing in', async ({ page }) => {
    await page.goto('/family-trees/archive-1');
    await expect(page.getByTestId('auth-email')).toBeVisible({ timeout: 15000 });
    await expect(page).toHaveURL(/returnUrl=%2Ffamily-trees%2Farchive-1/);
    await expect(page.getByTestId('family-chart')).toHaveCount(0);
    const note = page.getByTestId('auth-return-note');
    await expect(note).toContainText('Sign in or create an account to open this family page.');
    await page.getByTestId('auth-mode-create').click();
    await expect(note).toContainText(
      'New accounts are reviewed before opening family pages and will continue there once approved.',
    );
  });

  test('signed-out legacy family link redirects returnUrl to the family trees page and lands there after sign-in', async ({ page }) => {
    await page.goto('/family-explorer/archive-1');
    await expect(page.getByTestId('auth-email')).toBeVisible({ timeout: 15000 });
    await expect(page).toHaveURL(/returnUrl=%2Ffamily-trees%2Farchive-1/);
    await expect(page.getByTestId('family-chart')).toHaveCount(0);
    await page.getByTestId('auth-email').fill(E2E_USERS.user.email);
    await page.getByTestId('auth-password').fill(E2E_USERS.user.password);
    await page.getByTestId('auth-submit').click();
    await expect(page).toHaveURL('/family-trees/archive-1', { timeout: 15000 });
    await expect(page.getByTestId('family-chart')).toBeVisible();
  });

  test('approved email sign-in from a shared family link returns to the family page', async ({ page }) => {
    await page.goto('/family-trees/archive-1');
    await expect(page.getByTestId('auth-email')).toBeVisible({ timeout: 15000 });
    await expect(page).toHaveURL(/returnUrl=%2Ffamily-trees%2Farchive-1/);
    await page.getByTestId('auth-email').fill(E2E_USERS.user.email);
    await page.getByTestId('auth-password').fill(E2E_USERS.user.password);
    await page.getByTestId('auth-submit').click();
    await expect(page).toHaveURL('/family-trees/archive-1', { timeout: 15000 });
    await expect(page.getByTestId('family-chart')).toBeVisible();
  });

  test('approved sign-in from a legacy returnUrl lands on the family trees page', async ({ page }) => {
    await page.goto('/signin?returnUrl=%2Ffamily-explorer%2Farchive-1');
    await expect(page.getByTestId('auth-email')).toBeVisible({ timeout: 15000 });
    await page.getByTestId('auth-email').fill(E2E_USERS.user.email);
    await page.getByTestId('auth-password').fill(E2E_USERS.user.password);
    await page.getByTestId('auth-submit').click();
    await expect(page).toHaveURL('/family-trees/archive-1', { timeout: 15000 });
    await expect(page.getByTestId('family-chart')).toBeVisible();
  });

  test('signup from a shared family link stays pending then lands there after approval', async ({ page }) => {
    const email = `family-signup-${Date.now()}@e2e.local`;
    try {
      await installSignupClock(page);
      await page.goto('/family-trees/archive-1');
      await expect(page.getByTestId('auth-email')).toBeVisible({ timeout: 15000 });
      await expect(page).toHaveURL(/returnUrl=%2Ffamily-trees%2Farchive-1/);
      await page.getByTestId('auth-mode-create').click();
      await page.getByTestId('auth-name').fill('Family Signup');
      await page.getByTestId('auth-email').fill(email);
      await page.getByTestId('auth-password').fill('E2e-pass-2026');
      await page.getByTestId('auth-confirm-password').fill('E2e-pass-2026');
      await advanceSignupClock(page, MIN_SIGNUP_FILL_MS);
      await page.getByTestId('auth-submit').click();
      await expect(page).toHaveURL('/photos', { timeout: 15000 });

      const uid = await page.evaluate(
        () => JSON.parse(localStorage.getItem('user') || 'null')?.id as string | undefined,
      );
      expect(uid, 'signup must cache its uid').toBeTruthy();
      expect(await readDb(`users/${uid}/roles/user`)).not.toBe(true);
      await writeDb(`users/${uid}/roles/user`, true);
      await expect(page).toHaveURL('/family-trees/archive-1', { timeout: 15000 });
      await expect(page.getByTestId('family-chart')).toBeVisible();
    } finally {
      await cleanupSignup(email);
    }
  });

  test('pending signup with a legacy remembered family link lands on the family trees page after approval', async ({ page }) => {
    const email = `family-legacy-signup-${Date.now()}@e2e.local`;
    try {
      await installSignupClock(page);
      await page.goto('/signin');
      await page.evaluate(() => sessionStorage.setItem('authReturnUrl', '/family-explorer/archive-1'));
      await page.getByTestId('auth-mode-create').click();
      await page.getByTestId('auth-name').fill('Legacy Family Signup');
      await page.getByTestId('auth-email').fill(email);
      await page.getByTestId('auth-password').fill('E2e-pass-2026');
      await page.getByTestId('auth-confirm-password').fill('E2e-pass-2026');
      await advanceSignupClock(page, MIN_SIGNUP_FILL_MS);
      await page.getByTestId('auth-submit').click();
      await expect(page).toHaveURL('/photos', { timeout: 15000 });

      const uid = await page.evaluate(
        () => JSON.parse(localStorage.getItem('user') || 'null')?.id as string | undefined,
      );
      expect(uid, 'signup must cache its uid').toBeTruthy();
      expect(await readDb(`users/${uid}/roles/user`)).not.toBe(true);
      await writeDb(`users/${uid}/roles/user`, true);
      await expect(page).toHaveURL('/family-trees/archive-1', { timeout: 15000 });
      await expect(page.getByTestId('family-chart')).toBeVisible();
    } finally {
      await cleanupSignup(email);
    }
  });

  test('signed-in unknown URL shows the not-found card with a route home', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/definitely-not-a-route');
    await expect(page.getByTestId('not-found-card')).toBeVisible();
    await expect(page).toHaveURL('/definitely-not-a-route');
    await page.getByTestId('not-found-cta').click();
    await expect(page).toHaveURL('/calendar');
  });

  test('signed-in /media with no sub-route shows the not-found card', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media');
    await expect(page.getByTestId('not-found-card')).toBeVisible();
    await expect(page).toHaveURL('/media');
  });

  test('login success (admin) lands on the promoted route /calendar', async ({ page }) => {
    await page.goto('/signin');
    await page.getByTestId('auth-email').fill(E2E_USERS.admin.email);
    await page.getByTestId('auth-password').fill(E2E_USERS.admin.password);
    await page.getByTestId('auth-submit').click();
    await expect(page).toHaveURL(/\/calendar/);
    await expect(page.locator('#lecoursville-navbar-links')).toBeVisible();
  });

  test('sign-in persists dateLastActive as epoch millis', async ({ page }) => {
    const uid = await findUserUid(E2E_USERS.user.email);
    await writeDb(`users/${uid}/dateLastActive`, Date.UTC(2020, 0, 1));
    const startedAt = Date.now();
    await login(page, 'user');
    await expect
      .poll(async () => {
        const value = await readDb<unknown>(`users/${uid}/dateLastActive`);
        return typeof value === 'number' && value >= startedAt;
      }, { timeout: 20000 })
      .toBe(true);
  });

  test('login audit records IP and user agent for an existing sign-in', async ({ page }) => {
    const uid = await findUserUid(E2E_USERS.user.email);
    const startedAt = Date.now();
    try {
      await login(page, 'user');

      let matched: Record<string, any> | undefined;
      await expect
        .poll(async () => {
          const rows = (await readDb<Record<string, Record<string, any>>>('loginAudit')) ?? {};
          matched = Object.values(rows).find(
            (row) => row?.uid === uid && typeof row?.createdAt === 'number' && row.createdAt >= startedAt,
          );
          return !!matched;
        }, { timeout: 20000 })
        .toBe(true);

      expect(matched).toMatchObject({
        action: 'sign_in',
        uid,
        email: E2E_USERS.user.email,
        provider: 'password',
        ip: '127.0.0.1',
        userAgent: 'NotYetSupportedInFirebaseAuthEmulator',
      });
    } finally {
      const rows = (await readDb<Record<string, { uid?: string; createdAt?: number }>>('loginAudit')) ?? {};
      for (const [key, row] of Object.entries(rows)) {
        if (row?.uid === uid && typeof row?.createdAt === 'number' && row.createdAt >= startedAt) {
          await deleteDb(`loginAudit/${key}`);
        }
      }
    }
  });

  test('a hard reload of a guarded route keeps the session', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar');
    const print = page.getByRole('button', { name: 'Print', exact: true });
    await expect(print).toBeVisible();

    await page.reload();

    await expect(page.getByTestId('auth-email')).toHaveCount(0);
    await expect(print).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/calendar');
  });

  test('a fresh sign-in survives a direct navigation to a deep admin route', async ({ page }) => {
    // Regression for the WebKit flake: after sign-in, a hard navigation to a
    // deep guarded route intermittently restored no session and bounced to
    // Sign In. The route must render and keep rendering across a reload.
    await login(page, 'admin');
    await page.goto('/admin/support');
    const list = page.getByTestId('admin-recovery-list');
    await expect(list).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/admin/support');

    await page.reload();

    await expect(page.getByTestId('auth-email')).toHaveCount(0);
    await expect(list).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/admin/support');
  });

  test('returning user at the base page never sees the login form', async ({ page }) => {
    await login(page, 'user');
    // Hold RTDB so the reload boots with a cached session whose record
    // cannot land: the sign-in page must hold its interstitial instead of
    // flashing the login form (or the account card) before redirecting.
    let release!: () => void;
    const gate = new Promise<void>(resolve => (release = resolve));
    await page.routeWebSocket(/ws:\/\/[^/]*:9000\/.*/, async ws => {
      await gate;
      ws.connectToServer();
    });

    await page.goto('/signin');
    await expect(page.getByTestId('auth-email')).toHaveCount(0);
    await expect(page.getByTestId('session-interstitial')).toBeVisible();

    release();
    await expect(page).toHaveURL(/\/calendar/);
    await expect(page.getByTestId('session-interstitial')).toHaveCount(0);
  });

  test('login failure shows the error banner', async ({ page }) => {
    await page.goto('/signin');
    await page.getByTestId('auth-email').fill(E2E_USERS.admin.email);
    await page.getByTestId('auth-password').fill('definitely-wrong');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('auth-error')).toContainText('Incorrect email or password.');
  });

  test('unknown email switches to create account with the email prefilled', async ({ page }) => {
    const email = `unknown-${Date.now()}@e2e.local`;
    await page.goto('/signin');
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('Some-pass-2026');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('auth-mode-create')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: 'Create Account', exact: true })).toBeVisible();
    await expect(page.getByTestId('auth-email')).toHaveValue(email);
    await expect(page.getByTestId('auth-switch-notice')).toContainText("didn't recognize");
    await expect(page.getByTestId('auth-switch-notice')).toContainText('typo');
    await expect(page.getByTestId('auth-password')).toHaveValue('');
    await expect(page.getByTestId('auth-error')).toHaveCount(0);

    const notice = page.getByTestId('auth-switch-notice');
    await expect(notice).toHaveClass(/auth-banner--warning/);
    const noticeBox = await notice.boundingBox();
    const formBox = await page.locator('#auth-tabpanel').boundingBox();
    expect(noticeBox && formBox).toBeTruthy();
    expect(noticeBox!.y + noticeBox!.height, 'notice sits fully above the form').toBeLessThanOrEqual(formBox!.y);

    const colors = await notice.evaluate(el => {
      const resolve = (value: string) => {
        const probe = document.createElement('div');
        probe.style.color = value;
        document.body.appendChild(probe);
        const resolved = getComputedStyle(probe).color;
        probe.remove();
        return resolved;
      };
      const style = getComputedStyle(el);
      return {
        color: style.color,
        background: style.backgroundColor,
        expectedColor: resolve('var(--color-on-warn-container)'),
        expectedBackground: resolve('var(--color-warn-container)'),
      };
    });
    expect(colors.color).toBe(colors.expectedColor);
    expect(colors.background).toBe(colors.expectedBackground);
  });

  test('unknown email notice lets the user retype the email', async ({ page }) => {
    const email = `unknown-${Date.now()}@e2e.local`;
    await page.goto('/signin');
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('Some-pass-2026');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('auth-switch-notice')).toBeVisible();

    await page.getByTestId('auth-retype-email').click();
    await expect(page.getByTestId('auth-mode-signin')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('auth-switch-notice')).toHaveCount(0);

    const input = page.getByTestId('auth-email');
    await expect(input).toHaveValue(email);
    await expect(input).toBeFocused();
    await page.keyboard.type('x');
    await expect(input).toHaveValue('x');

    await input.fill('someone-else@e2e.local');
    await expect(input).toHaveValue('someone-else@e2e.local');
  });

  test('password toggle reveals and re-hides the password', async ({ page }) => {
    await page.goto('/signin');
    const password = page.getByTestId('auth-password');
    await password.fill('secret-one');
    await expect(password).toHaveAttribute('type', 'password');
    await page.getByTestId('auth-password-toggle').click();
    await expect(password).toHaveAttribute('type', 'text');
    await page.getByTestId('auth-password-toggle').click();
    await expect(password).toHaveAttribute('type', 'password');
  });

  test('password toggle is inset from the field edge', async ({ page }) => {
    await page.goto('/signin');
    const toggle = page.getByTestId('auth-password-toggle');
    const field = page.locator('.auth-field').filter({ has: page.getByTestId('auth-password') });
    const toggleBox = await toggle.boundingBox();
    const fieldBox = await field.boundingBox();
    expect(toggleBox && fieldBox).toBeTruthy();
    const inset = fieldBox!.x + fieldBox!.width - (toggleBox!.x + toggleBox!.width);
    expect(inset, 'toggle right edge inset from the field box').toBeGreaterThanOrEqual(4);
  });

  test('missing fields shows the validation error', async ({ page }) => {
    await page.goto('/signin');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('auth-error')).toContainText('Enter your email and password.');
  });

  test('sign out returns to the sign-in page and re-protects routes', async ({ page }) => {
    await login(page, 'admin');
    await expect(page).toHaveURL(/\/calendar/);
    // The Sign out button lives on the Account page (route '/account').
    await page.getByRole('link', { name: 'Account' }).click();
    await expect(page).toHaveURL('/account');
    await logout(page);
    await expect(page).toHaveURL('/signin');
    // Protected route redirects again.
    await page.goto('/contacts');
    await expect(page).toHaveURL('/signin?returnUrl=%2Fcontacts');
    await expect(page.getByTestId('auth-email')).toBeVisible();
  });

  test('admin guard negative: non-admin cannot open /admin', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/admin');
    // Guard bounces to sign-in ('/signin'), which for a signed-in user resolves to
    // the promoted route (/calendar). The point: /admin must never render.
    await expect(page).not.toHaveURL(/\/admin/);
    await expect(page).toHaveURL(/\/calendar/);
  });

  test('login page shows a labelled Google button with an inline icon', async ({ page }) => {
    await page.goto('/signin');
    const google = page.getByTestId('auth-google');
    await expect(google).toBeVisible();
    await expect(google).toContainText('Sign in with Google');
    await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
    await expect(google.locator('svg')).toHaveCount(1);
  });

  test('approved user picks and clears a favorite feature on /account', async ({ page }) => {
    const uid = await findUserUid(E2E_USERS.user.email);
    const before = await readDb(`users/${uid}/prefs/favoriteFeature`);
    try {
      await login(page, 'user');
      await page.goto('/account');
      const select = page.getByTestId('account-favorite-feature');
      await expect(select).toBeVisible();
      const selectBox = (await select.boundingBox())!;
      const editBox = (await page.getByRole('button', { name: 'Edit profile' }).boundingBox())!;
      expect(selectBox.y).toBeLessThan(editBox.y);

      // One optical centre line for label and control, centred between the
      // row's top rule and the action bar's rule.
      const label = page.locator('.account-favorite-label');
      const labelBox = (await label.boundingBox())!;
      const favoriteBox = (await page.locator('.account-favorite').boundingBox())!;
      const actionsBox = (await page.locator('.account-action-bar').boundingBox())!;
      const labelCenter = labelBox.y + labelBox.height / 2;
      const selectCenter = selectBox.y + selectBox.height / 2;
      expect(Math.abs(labelCenter - selectCenter)).toBeLessThanOrEqual(1);
      expect(Math.abs(labelCenter - (favoriteBox.y + actionsBox.y) / 2)).toBeLessThanOrEqual(1);
      expect(selectBox.height).toBeGreaterThanOrEqual(44);
      await expect(label).toHaveCSS('text-transform', 'uppercase');

      await select.click();
      const fallback = page.getByRole('option', { name: '(Default)', exact: true });
      await expect(fallback).toBeVisible();
      await expect(fallback).toHaveText('(Default)');
      await expect(page.getByRole('option', { name: 'Calendar', exact: true })).toBeVisible();
      await expect(page.getByRole('option', { name: 'Photos', exact: true })).toBeVisible();
      await expect(page.getByRole('option', { name: 'Upload', exact: true })).toBeVisible();
      await expect(page.getByRole('option', { name: 'Chat', exact: true })).toHaveCount(0);

      await page.getByRole('option', { name: 'Calendar', exact: true }).click();
      await expect
        .poll(async () => await readDb(`users/${uid}/prefs/favoriteFeature`))
        .toBe('/calendar');

      // Wait for the value to apply and the first overlay to close before reopening.
      await expect(select).toContainText('Calendar');
      await expect(page.locator('mat-option')).toHaveCount(0);

      await select.click();
      await fallback.click();
      await expect
        .poll(async () => await readDb(`users/${uid}/prefs/favoriteFeature`))
        .toBeNull();
    } finally {
      await writeDb(`users/${uid}/prefs/favoriteFeature`, before);
    }
  });

  test('account theme control is full width on the surface color', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'user');
    await page.goto('/account');
    await expect(page).toHaveURL('/account');

    const pref = page.locator('.account-theme-pref');
    const out = page.getByRole('button', { name: 'Sign Out', exact: true });
    await expect(pref).toBeVisible();
    await expect(out).toBeVisible();

    const [prefBox, outBox] = await Promise.all([pref.boundingBox(), out.boundingBox()]);
    expect(prefBox && outBox).toBeTruthy();
    expect(Math.abs(prefBox!.width - outBox!.width)).toBeLessThanOrEqual(2);

    const { background, surface, surfaceMuted } = await pref.evaluate((el) => {
      const resolve = (token: string): string => {
        const probe = document.createElement('span');
        probe.style.backgroundColor = getComputedStyle(document.documentElement)
          .getPropertyValue(token)
          .trim();
        document.body.append(probe);
        const value = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return value;
      };
      return {
        background: getComputedStyle(el).backgroundColor,
        surface: resolve('--color-surface'),
        surfaceMuted: resolve('--color-surface-muted'),
      };
    });
    expect(background).toBe(surface);
    expect(background).not.toBe(surfaceMuted);
  });

  test('only a super admin sees the account admin link', async ({ page }) => {
    await login(page, 'admin');
    await page.getByRole('link', { name: 'Account' }).click();
    const adminLink = page.getByTestId('account-admin-link');
    await expect(adminLink).toBeVisible();
    await expect(adminLink).toHaveAttribute('href', '/admin');

    const barOrder = await page.locator('.account-action-bar').evaluate((bar) => {
      const admin = bar.querySelector('[data-testid="account-admin-link"]')!;
      const theme = bar.querySelector('.account-theme-pref')!;
      const out = bar.querySelector('.auth-signout')!;
      const follows = (a: Element, b: Element): boolean =>
        (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      return follows(admin, theme) && follows(theme, out);
    });
    expect(barOrder, 'account bar reads Admin then theme then Sign Out').toBe(true);

    await adminLink.click();
    // /admin redirects a super admin to the support page.
    await expect(page).toHaveURL(/\/admin\/support$/);

    await page.goto('/account');
    await logout(page);
    await login(page, 'user');
    await page.getByRole('link', { name: 'Account' }).click();
    await expect(page.getByTestId('account-admin-link')).toHaveCount(0);
  });

  test('signed-in email/password user sees their profile on the account page', async ({ page }) => {
    await login(page, 'user');
    await page.getByRole('link', { name: 'Account' }).click();
    await expect(page).toHaveURL('/account');
    await expect(page.locator('.account-name')).toHaveText('Regular User');
    await expect(page.locator('.account-email')).toHaveText(E2E_USERS.user.email);
    await expect(page.getByRole('button', { name: 'Edit profile' })).toBeVisible();

    await page.getByRole('button', { name: 'Edit profile' }).click();
    await expect(page.locator('.user-edit-display-field').filter({ hasText: 'Email' }))
      .toContainText(E2E_USERS.user.email);
    await expect(page.locator('input[type="email"]')).toHaveCount(0);
  });

  test('account page pins the privacy footer to the bottom of the first screen', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, 'user');
    await page.goto('/account');
    await expect(page).toHaveURL('/account');

    const footer = page.getByTestId('site-footer');
    await expect(footer).toBeVisible();
    const footerBox = await footer.boundingBox();
    expect(footerBox).not.toBeNull();
    expect(footerBox!.y + footerBox!.height).toBeLessThanOrEqual(901);
    expect(footerBox!.y + footerBox!.height).toBeGreaterThanOrEqual(898);

    const linkBox = await page.getByTestId('data-privacy-link').boundingBox();
    expect(linkBox).not.toBeNull();
    expect(linkBox!.x + linkBox!.width).toBeGreaterThan(1280 * 0.9);
  });

  test('sign-in footer sits just below the card instead of the viewport bottom', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/signin');
    await expect(page.getByRole('heading', { name: 'Sign In', exact: true })).toBeVisible();
    const footer = page.getByTestId('site-footer');
    await expect(footer).toBeVisible();

    const cardBox = await page.locator('.auth-card--login').boundingBox();
    const footerBox = await footer.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(footerBox).not.toBeNull();
    const gap = footerBox!.y - (cardBox!.y + cardBox!.height);
    expect(gap).toBeGreaterThanOrEqual(8);
    expect(gap).toBeLessThanOrEqual(40);
    expect(footerBox!.y + footerBox!.height).toBeLessThan(890);
  });

  test('sign-in card orders Google above email and uses the exact copy', async ({ page }) => {
    await page.goto('/signin');
    await expect(page.getByRole('heading', { name: 'Sign In', exact: true })).toBeVisible();
    await expect(page.getByText('Welcome to LeCoursville', { exact: true })).toBeVisible();
    await expect(page.getByTestId('auth-submit')).toHaveText('Sign In');
    await expect(page.getByTestId('auth-mode-signin')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('auth-mode-create')).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByTestId('auth-google')).toContainText('Sign in with Google');
    const googleContent = page.getByTestId('auth-google').locator('.auth-google-content');
    const googleIconBox = (await googleContent.locator('svg.auth-google-icon').boundingBox())!;
    const googleWordBox = (await googleContent.locator('span').boundingBox())!;
    expect(
      Math.abs((googleIconBox.y + googleIconBox.height / 2) - (googleWordBox.y + googleWordBox.height / 2)),
    ).toBeLessThan(6);
    expect(googleIconBox.x + googleIconBox.width).toBeLessThanOrEqual(googleWordBox.x + 1);
    const emailBox = (await page.getByTestId('auth-email').boundingBox())!;
    const googleBox = (await page.getByTestId('auth-google').boundingBox())!;
    expect(googleBox.y, 'Google button renders above the email field').toBeLessThan(emailBox.y);
  });

  test('mode tabs expose tab semantics, roving tabindex, and arrow navigation', async ({ page }) => {
    await page.goto('/signin');
    const signin = page.getByTestId('auth-mode-signin');
    const create = page.getByTestId('auth-mode-create');

    await expect(signin).toHaveAttribute('role', 'tab');
    await expect(signin).toHaveAttribute('aria-controls', 'auth-tabpanel');
    await expect(signin).toHaveAttribute('tabindex', '0');
    await expect(create).toHaveAttribute('tabindex', '-1');
    await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'auth-tab-signin');

    await signin.focus();
    await page.keyboard.press('ArrowRight');
    await expect(create).toHaveAttribute('aria-selected', 'true');
    await expect(create).toBeFocused();
    await expect(create).toHaveAttribute('tabindex', '0');
    await expect(signin).toHaveAttribute('tabindex', '-1');
    await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'auth-tab-create');

    await page.keyboard.press('ArrowLeft');
    await expect(signin).toHaveAttribute('aria-selected', 'true');
    await expect(signin).toBeFocused();
  });

  test('create mode hides help controls, shows the pending notice, and restores the toggle', async ({ page }) => {
    await page.goto('/signin');
    await page.getByTestId('auth-mode-create').click();
    await expect(page.getByTestId('auth-pending-notice')).toContainText('pending until an admin approves');
    await expect(page.getByTestId('auth-help-toggle')).toHaveCount(0);
    await expect(page.getByTestId('auth-forgot')).toHaveCount(0);
    await expect(page.getByTestId('auth-recovery-open')).toHaveCount(0);

    await page.getByTestId('auth-mode-signin').click();
    await expect(page.getByTestId('auth-pending-notice')).toHaveCount(0);
    await expect(page.getByTestId('auth-help-toggle')).toBeVisible();
    await expect(page.getByTestId('auth-help-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('auth-forgot')).toHaveCount(0);
  });

  test('help controls stay hidden until the sign-in help toggle is pressed', async ({ page }) => {
    await page.goto('/signin');
    const toggle = page.getByTestId('auth-help-toggle');
    await expect(toggle).toBeVisible();
    await expect(toggle.locator('mat-icon')).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('auth-forgot')).toHaveCount(0);
    await expect(page.getByTestId('auth-recovery-open')).toHaveCount(0);

    await toggle.click();
    // F8: the toggle retires for this page load; the reset form it opened stays.
    await expect(toggle).toBeHidden();
    await expect(page.getByTestId('auth-forgot')).toBeVisible();
    await expect(page.getByTestId('auth-recovery-open')).toBeVisible();
    await expect(page.getByTestId('auth-recovery-open').locator('mat-icon')).toHaveText('local_hospital');
    await expect(page.getByText('Still locked out?', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Contact Us' })).toBeVisible();
  });

  test('reset request without an email asks for it first', async ({ page }) => {
    await page.goto('/signin');
    await page.getByTestId('auth-help-toggle').click();
    await expect(page.getByTestId('auth-forgot')).toBeVisible();
    await page.getByTestId('auth-forgot').click();
    await expect(page.getByTestId('auth-error')).toContainText('Please enter your email first.');
  });

  test('password reset shows the new confirmation copy', async ({ page }) => {
    await page.goto('/signin');
    await page.getByTestId('auth-email').fill(E2E_USERS.sparse.email);
    await page.getByTestId('auth-help-toggle').click();
    await page.getByTestId('auth-forgot').click();
    await expect(page.getByTestId('auth-reset-info')).toContainText(
      "We just sent a reset link. It can take a few minutes. If missing, ensure you've entered the correct email, and check your spam and junk folders.",
    );
  });

  test('form errors are announced by role and associated with the failing field', async ({ page }) => {
    await page.goto('/signin');
    await page.getByTestId('auth-mode-create').click();
    await page.getByTestId('auth-name').fill('Error Probe');
    await page.getByTestId('auth-email').fill(`error-${Date.now()}@e2e.local`);
    await page.getByTestId('auth-password').fill('E2e-pass-2026');
    await page.getByTestId('auth-confirm-password').fill('E2e-pass-2027');
    await page.getByTestId('auth-submit').click();

    const error = page.getByTestId('auth-error');
    await expect(error).toHaveAttribute('role', 'alert');
    await expect(error).toContainText('Passwords do not match.');
    await expect(page.getByTestId('auth-confirm-password')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('auth-confirm-password')).toHaveAttribute(
      'aria-describedby',
      'auth-error-message',
    );
    await expect(page.getByTestId('auth-email')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('auth-email')).not.toHaveAttribute('aria-describedby', 'auth-error-message');
  });

  test('password visibility toggles stay in sync across both fields', async ({ page }) => {
    await page.goto('/signin');
    await page.getByTestId('auth-mode-create').click();
    const confirm = page.getByTestId('auth-confirm-password');
    const password = page.getByTestId('auth-password');
    const passwordToggle = page.getByTestId('auth-password-toggle');
    const confirmToggle = page.getByTestId('auth-confirm-password-toggle');
    await expect(confirm).toBeVisible();
    await expect(password).toHaveAttribute('type', 'password');
    await expect(confirm).toHaveAttribute('type', 'password');

    await passwordToggle.click();
    await expect(password).toHaveAttribute('type', 'text');
    await expect(confirm).toHaveAttribute('type', 'text');

    await confirmToggle.click();
    await expect(password).toHaveAttribute('type', 'password');
    await expect(confirm).toHaveAttribute('type', 'password');
  });

  test('create account writes the bound profile, stays pending, and survives reload', async ({ page }) => {
    const email = `new-account-${Date.now()}@e2e.local`;
    const name = 'New E2E Person';
    try {
      await installSignupClock(page);
      await page.goto('/signin');
      await page.getByTestId('auth-mode-create').click();
      await expect(page.getByRole('heading', { name: 'Create Account', exact: true })).toBeVisible();
      await page.getByTestId('auth-name').fill(name);
      await page.getByTestId('auth-email').fill(email);
      await page.getByTestId('auth-password').fill('E2e-pass-2026');
      await page.getByTestId('auth-confirm-password').fill('E2e-pass-2026');
      await advanceSignupClock(page, MIN_SIGNUP_FILL_MS);
      await page.getByTestId('auth-submit').click();
      await expect(page).toHaveURL('/photos');
      await expect(page.getByRole('status').filter({ hasText: /we review all accounts/i })).toBeVisible();
      await expect(page.locator('#lecoursville-navbar-links')).toBeVisible();

      const uid = await page.evaluate(
        () => JSON.parse(localStorage.getItem('user') || 'null')?.id as string | undefined,
      );
      expect(uid, 'signup must cache its uid').toBeTruthy();
      // The profile write must actually land, bound to the auth uid and name.
      expect(await readDb<Record<string, any>>(`users/${uid}`)).toMatchObject({
        id: uid,
        email,
        name,
      });

      const loginAudit = (await readDb<Record<string, Record<string, any>>>('loginAudit')) ?? {};
      expect(
        Object.values(loginAudit).find(
          (row) => row?.uid === uid && row?.email === email,
        ),
      ).toMatchObject({
        action: 'sign_in',
        uid,
        email,
        provider: 'password',
        ip: '127.0.0.1',
        userAgent: 'NotYetSupportedInFirebaseAuthEmulator',
      });

      // Reload: the session must resolve to the same pending record, with no
      // membership granted behind the banner's back.
      await page.reload();
      await expect(page).toHaveURL('/photos');
      await expect(page.getByRole('status').filter({ hasText: /we review all accounts/i })).toBeVisible();
      expect(await readDb(`users/${uid}/roles/user`)).not.toBe(true);
      expect(await readDb<Record<string, any>>(`users/${uid}`)).toMatchObject({ id: uid, name });
    } finally {
      await cleanupSignup(email);
    }
  });

  test('mode tabs are disabled while the create request is in flight', async ({ page }) => {
    const email = `inflight-${Date.now()}@e2e.local`;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/accounts:signUp**', async (route) => {
      await gate;
      await route.continue();
    });
    try {
      await installSignupClock(page);
      await page.goto('/signin');
      await page.getByTestId('auth-mode-create').click();
      await page.getByTestId('auth-name').fill('In Flight');
      await page.getByTestId('auth-email').fill(email);
      await page.getByTestId('auth-password').fill('E2e-pass-2026');
      await page.getByTestId('auth-confirm-password').fill('E2e-pass-2026');
      await advanceSignupClock(page, MIN_SIGNUP_FILL_MS);
      await page.getByTestId('auth-submit').click();

      await expect(page.getByTestId('auth-mode-signin')).toBeDisabled();
      await expect(page.getByTestId('auth-mode-create')).toBeDisabled();

      release();
      await expect(page).toHaveURL('/photos');
    } finally {
      release();
      await cleanupSignup(email);
    }
  });

  test('create account rejects a short password and a mismatch without creating an account', async ({ page }) => {
    const email = `weak-${Date.now()}@e2e.local`;
    try {
      await page.goto('/signin');
      await page.getByTestId('auth-mode-create').click();
      await page.getByTestId('auth-name').fill('Weak Probe');
      await page.getByTestId('auth-email').fill(email);
      await page.getByTestId('auth-password').fill('short7');
      await page.getByTestId('auth-confirm-password').fill('short7');
      await page.getByTestId('auth-submit').click();
      await expect(page.getByTestId('auth-error')).toContainText('at least 8 characters');
      // The component never reaches Firebase, so no auth account may exist.
      expect(await accountExists(email)).toBe(false);

      await page.getByTestId('auth-password').fill('E2e-pass-2026');
      await page.getByTestId('auth-confirm-password').fill('E2e-pass-2027');
      await page.getByTestId('auth-submit').click();
      await expect(page.getByTestId('auth-error')).toContainText('Passwords do not match.');
      await expect(page).toHaveURL('/signin');
      expect(await accountExists(email)).toBe(false);
    } finally {
      await cleanupSignup(email);
    }
  });

  test('create account with an existing email shows a friendly error', async ({ page }) => {
    await installSignupClock(page);
    await page.goto('/signin');
    await page.getByTestId('auth-mode-create').click();
    await page.getByTestId('auth-name').fill('Duplicate Probe');
    await page.getByTestId('auth-email').fill(E2E_USERS.user.email);
    await page.getByTestId('auth-password').fill(E2E_USERS.user.password);
    await page.getByTestId('auth-confirm-password').fill(E2E_USERS.user.password);
    await advanceSignupClock(page, MIN_SIGNUP_FILL_MS);
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('auth-error')).toContainText(
      'An account already exists for that email.',
    );
    await expect(page).toHaveURL('/signin');
  });

  test('create account rejects a filled honeypot without creating an account', async ({ page }) => {
    const email = `honeypot-${Date.now()}@e2e.local`;
    try {
      await installSignupClock(page);
      await page.goto('/signin');
      await page.getByTestId('auth-mode-create').click();
      await page.getByTestId('auth-name').fill('Honeypot Probe');
      await page.getByTestId('auth-email').fill(email);
      await page.getByTestId('auth-password').fill('E2e-pass-2026');
      await page.getByTestId('auth-confirm-password').fill('E2e-pass-2026');
      await fillHoneypot(page, 'Acme Corp');
      await advanceSignupClock(page, MIN_SIGNUP_FILL_MS);
      await page.getByTestId('auth-submit').click();

      await expect(page.getByTestId('auth-error')).toContainText(
        "We couldn't create your account. Please try again.",
      );
      await expect(page).toHaveURL('/signin');
      expect(await accountExists(email)).toBe(false);
    } finally {
      await cleanupSignup(email);
    }
  });

  test('create account rejects a too-fast submit, then succeeds at normal pace', async ({ page }) => {
    const email = `too-fast-${Date.now()}@e2e.local`;
    try {
      await installSignupClock(page);
      await page.goto('/signin');
      await page.getByTestId('auth-mode-create').click();
      await page.getByTestId('auth-name').fill('Too Fast Probe');
      await page.getByTestId('auth-email').fill(email);
      await page.getByTestId('auth-password').fill('E2e-pass-2026');
      await page.getByTestId('auth-confirm-password').fill('E2e-pass-2026');
      await page.getByTestId('auth-submit').click();

      await expect(page.getByTestId('auth-error')).toContainText(
        "We couldn't create your account. Please try again.",
      );
      await expect(page).toHaveURL('/signin');
      expect(await accountExists(email)).toBe(false);

      await advanceSignupClock(page, MIN_SIGNUP_FILL_MS);
      await page.getByTestId('auth-submit').click();
      await expect(page).toHaveURL('/photos');
    } finally {
      await cleanupSignup(email);
    }
  });

  test('create account surfaces the server block when the IP is rate-limited', async ({ page }) => {
    const email = `server-block-${Date.now()}@e2e.local`;
    const rateLimitPath = `rateLimits/signupIp/${signupIpHash('127.0.0.1')}`;
    try {
      await writeDb(rateLimitPath, { count: 100, windowStart: Date.now(), previous: 0 });
      await installSignupClock(page);
      await page.goto('/signin');
      await page.getByTestId('auth-mode-create').click();
      await page.getByTestId('auth-name').fill('Blocked Probe');
      await page.getByTestId('auth-email').fill(email);
      await page.getByTestId('auth-password').fill('E2e-pass-2026');
      await page.getByTestId('auth-confirm-password').fill('E2e-pass-2026');
      await advanceSignupClock(page, MIN_SIGNUP_FILL_MS);
      await page.getByTestId('auth-submit').click();

      await expect(page.getByTestId('auth-error')).toContainText(
        "We couldn't create your account. Try again later.",
      );
      expect(await accountExists(email)).toBe(false);
    } finally {
      await deleteDb(rateLimitPath);
      await cleanupSignup(email);
    }
  });

  test('new account: signup stays pending and the client cannot write roles', async () => {
    const email = `signup-${Date.now()}@e2e.local`;
    const { uid, token } = await signUpNewAccount(email);
    const userUrl = `http://localhost:9000/users/${uid}.json?${DB_NS}&auth=${token}`;

    try {
      const withRoles = await fetch(userUrl, {
        method: 'PUT',
        body: JSON.stringify({ id: uid, email, name: 'New Signup', roles: { user: true } }),
      });
      expect(withRoles.status).not.toBe(200);
      expect(await readDb(`users/${uid}`)).toBeNull();

      const directRole = await fetch(
        `http://localhost:9000/users/${uid}/roles/user.json?${DB_NS}&auth=${token}`,
        { method: 'PUT', body: 'true' },
      );
      expect(directRole.status).not.toBe(200);
      expect(await readDb(`users/${uid}/roles/user`)).toBeNull();

      const profile = await fetch(userUrl, {
        method: 'PUT',
        body: JSON.stringify({
          id: uid,
          email,
          name: 'New Signup',
          dateRegistered: Date.now(),
          dateLastActive: Date.now(),
        }),
      });
      expect(profile.ok).toBe(true);

      // Wait for the account-created hook to fully process the record, then
      // run the signup callable: neither may grant membership any more.
      await expect
        .poll(
          async () =>
            (await findOutboundEmails('admin_alert')).some((mail) =>
              (mail.text ?? '').includes(email),
            ),
          { timeout: 20000 },
        )
        .toBe(true);

      const claim = await fetch(
        'http://localhost:5001/lecoursville-dev/us-central1/claimMemberRole',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ data: {} }),
        },
      );
      expect(claim.ok).toBe(true);
      expect([null, false]).toContain(await readDb(`users/${uid}/roles/user`));
    } finally {
      await deleteDb(`users/${uid}`);
      await deleteAuthAccount(token);
    }
  });
});

// The Auth emulator cannot complete a real Google OAuth handshake, but it can
// prove the fallback choice: when the popup cannot open, or the browser is a
// known in-app browser, the SDK must navigate to the redirect handler instead
// of surfacing an error. The handler navigation is stubbed so the redirect
// stays parked and observable.
test.describe('google redirect fallback', () => {
  async function stubHandler(page: import('@playwright/test').Page) {
    await page.route('**/emulator/auth/handler**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html>handler</html>' }),
    );
  }

  test('popup-blocked falls back to signInWithRedirect', async ({ page }) => {
    await stubHandler(page);
    await page.addInitScript(() => {
      window.open = () => null;
    });
    await page.goto('/signin');
    await page.getByTestId('auth-google').click();
    await expect.poll(() => page.url()).toContain('/emulator/auth/handler');
  });

  test.describe('mobile in-app browser', () => {
    test.use({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/400.0.0.0.0]',
    });

    test('skips the popup and uses signInWithRedirect', async ({ page }) => {
      await stubHandler(page);
      await page.goto('/signin');
      await page.getByTestId('auth-google').click();
      await expect.poll(() => page.url()).toContain('/emulator/auth/handler');
    });
  });
});

test.describe('mobile convergence', () => {
  test('auth tabs stay single-line and submit stays above the fold at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/signin');
    const tabs = page.locator('.auth-mode-tab');
    await expect(tabs).toHaveCount(2);
    for (const testId of ['auth-mode-signin', 'auth-mode-create']) {
      const tab = page.getByTestId(testId);
      await expect(tab).toBeVisible();
      const metrics = await tab.evaluate((el) => ({
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      }));
      expect(
        Math.abs(metrics.scrollHeight - metrics.clientHeight),
        `${testId} label wraps`,
      ).toBeLessThanOrEqual(2);
    }
    const submit = page.getByTestId('auth-submit');
    await expect(submit).toBeVisible();
    const box = await submit.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(568);
  });

  test('reset action page exposes a Back to sign in link to /signin at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/auth/action?mode=resetPassword&oobCode=not-a-real-code');
    const back = page.getByRole('link', { name: 'Back to sign in' });
    await expect(back).toBeVisible();
    await expect(back).toHaveAttribute('href', '/signin');
  });
});
