import { test, expect, Page } from '../helpers/fixture';
import {
  deleteAuthUser,
  deleteDb,
  findOutboundEmails,
  getAuthUser,
  readDb,
  writeDb,
} from '../helpers/admin-db';
import { login } from '../helpers/auth';

const E2E_API_KEY = 'AIzaSyDBhEg8J_knZVdhEWCIbtcKJak3glu_TKA';
const PASSWORD = 'E2e-pass-2026';

let email: string;
let uid: string;
let token: string;

async function signUpNewAccount(address: string): Promise<{ uid: string; token: string }> {
  const res = await fetch(
    `http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${E2E_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: address, password: PASSWORD, returnSecureToken: true }),
    },
  );
  const body = await res.json();
  if (!body.localId || !body.idToken) {
    throw new Error(`signUp failed: ${JSON.stringify(body)}`);
  }
  return { uid: body.localId, token: body.idToken };
}

async function deleteAuthAccount(t: string): Promise<void> {
  await fetch(
    `http://localhost:9099/identitytoolkit.googleapis.com/v1/accounts:delete?key=${E2E_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: t }),
    },
  );
}

/** Signs in through the real form; the pending account lands on the pending route. */
async function signInAsPending(page: Page, expected = '/photos'): Promise<void> {
  await page.goto('/signin');
  await page.getByTestId('auth-email').fill(email);
  await page.getByTestId('auth-password').fill(PASSWORD);
  await page.getByTestId('auth-submit').click();
  await expect(page).toHaveURL(expected);
  await page.locator('#lecoursville-navbar-links').waitFor({ state: 'attached', timeout: 30000 });
}

test.beforeAll(async () => {
  email = `pending-${Date.now()}@e2e.local`;
  const account = await signUpNewAccount(email);
  uid = account.uid;
  token = account.token;
  // Authenticated, but membership has never been granted.
  await writeDb(`users/${uid}`, {
    id: uid,
    name: 'Pending E2E',
    email,
    roles: {},
    dateRegistered: Date.now(),
    dateLastActive: Date.now(),
  });
});

test.afterAll(async () => {
  await deleteDb(`users/${uid}`);
  await deleteDb(`accountEvents/${uid}`);
  await deleteDb(`rateLimits/accountCreatedNotify/${uid}`);
  await deleteAuthAccount(token);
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
});

test.describe('pending membership', () => {
  test('pending user lands on the pending promoted route, not the approved one', async ({ page }) => {
    const before = await readDb('promotedRoutePending');
    await writeDb('promotedRoutePending', { route: '/media/audio', updatedAt: Date.now() });
    try {
      await signInAsPending(page, '/media/audio');
    } finally {
      await writeDb('promotedRoutePending', before);
    }
  });

  test('pending user with a disallowed pending route falls back to /photos', async ({ page }) => {
    const before = await readDb('promotedRoutePending');
    await writeDb('promotedRoutePending', { route: '/expressions', updatedAt: Date.now() });
    try {
      await signInAsPending(page, '/photos');
    } finally {
      await writeDb('promotedRoutePending', before);
    }
  });

  test('pending user at /signin bounces to the pending route and the logo stays there', async ({ page }) => {
    await signInAsPending(page);

    await page.goto('/signin');
    await expect(page).toHaveURL('/photos');

    await page.locator('.toolbar-logo').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL('/photos');
  });

  test('pending user can open /account without a 404', async ({ page }) => {
    await signInAsPending(page);

    await page.goto('/account');
    await expect(page).toHaveURL('/account');
    await expect(page.locator('.auth-card--account')).toBeVisible();
    await expect(page.getByTestId('not-found-card')).toHaveCount(0);
  });

  test('pending account page hides the favorite feature select', async ({ page }) => {
    await signInAsPending(page);

    await page.goto('/account');
    await expect(page.locator('.auth-card--account')).toBeVisible();
    await expect(page.getByTestId('account-favorite-feature')).toHaveCount(0);
  });

  test('pending 404 CTA names and opens the pending route', async ({ page }) => {
    await signInAsPending(page);

    await page.goto('/definitely-not-a-route');
    await expect(page.getByTestId('not-found-card')).toBeVisible();
    const cta = page.getByTestId('not-found-cta');
    await expect(cta).toContainText('Go to Photos');
    await cta.click();
    await expect(page).toHaveURL('/photos');
  });

  test('pending user can browse media and sees the pending banner', async ({ page }) => {
    await signInAsPending(page);
    await expect(page.getByRole('status').filter({ hasText: /we review all accounts/i })).toBeVisible();

    await page.goto('/media/explorer');
    await expect(page).toHaveURL(/\/media\/explorer$/);
    await expect(page.locator('.media-list-item').first()).toBeVisible();
    await expect(page.getByText('E2E Audio').first()).toBeVisible();
    // Pending users read only the public index: non-public and hidden stay out.
    await expect(page.getByText('E2E Not Public Video')).toHaveCount(0);
    await expect(page.getByText('E2E Hidden Video')).toHaveCount(0);
  });

  test('pending user is redirected from People, Contacts, and Family Trees to Media', async ({ page }) => {
    await signInAsPending(page);

    await page.goto('/people');
    await expect(page).toHaveURL('/media');

    await page.goto('/contacts');
    await expect(page).toHaveURL('/media');

    await page.goto('/family-trees/archive-1');
    await expect(page).toHaveURL('/media');
  });

  test('pending user hitting /admin lands on the pending route, not the approved one', async ({ page }) => {
    await signInAsPending(page);

    await page.goto('/admin');
    await expect(page).toHaveURL('/photos');
  });

  test('pending user cannot reach songs or chat by direct URL', async ({ page }) => {
    await signInAsPending(page);

    await page.goto('/songs');
    await expect(page).toHaveURL('/media');

    await page.goto('/chat');
    await expect(page).toHaveURL('/media');
  });

  test('nav hides approved-only links for a pending user', async ({ page }) => {
    await signInAsPending(page);
    const nav = page.locator('#lecoursville-navbar-links');
    await expect(nav).toBeVisible();

    await expect(nav.getByRole('link', { name: 'People' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Contacts' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Calendar' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Expressions' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Upload' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Photos' })).toBeVisible();
  });

  test('pending user sees only public photo albums', async ({ page }) => {
    await signInAsPending(page);

    await expect(page.getByText('E2E Album One')).toBeVisible();
    await expect(page.getByText('E2E Album Two')).toBeVisible();
    await expect(page.getByText('E2E Delete Album')).toBeVisible();
    // Non-public albums resolve through the server and are filtered out.
    await expect(page.getByText('E2E Draft Album')).toHaveCount(0);
    await expect(page.getByText('E2E Empty Album')).toHaveCount(0);
    await expect(page.locator('.album-tile-title')).toHaveCount(3);
  });

  test('live approval upgrades the open session without reload', async ({ page }) => {
    const address = `live-approve-${Date.now()}@e2e.local`;
    const account = await signUpNewAccount(address);
    await writeDb(`users/${account.uid}`, {
      id: account.uid,
      name: 'Live Approve',
      email: address,
      roles: {},
      dateRegistered: Date.now(),
      dateLastActive: Date.now(),
    });

    try {
      await page.goto('/signin');
      await page.getByTestId('auth-email').fill(address);
      await page.getByTestId('auth-password').fill(PASSWORD);
      await page.getByTestId('auth-submit').click();
      await expect(page).toHaveURL('/photos');
      await page.locator('#lecoursville-navbar-links').waitFor({ state: 'attached', timeout: 30000 });

      await expect(page.getByText('E2E Album One')).toBeVisible();
      await expect(page.getByText('E2E Draft Album')).toHaveCount(0);

      await writeDb(`users/${account.uid}/roles/user`, true);

      await expect(page.getByText('E2E Draft Album')).toBeVisible({ timeout: 15000 });
      const draftTile = page.locator('.album-tile', { hasText: 'E2E Draft Album' });
      const cover = draftTile.locator('img');
      await expect(cover).toBeVisible({ timeout: 15000 });
      await expect(cover).toHaveAttribute('src', /photo-5-1/);
      await expect(page.getByText('E2E Album One')).toBeVisible();
    } finally {
      await deleteDb(`users/${account.uid}`);
      await deleteDb(`accountEvents/${account.uid}`);
      await deleteDb(`rateLimits/accountCreatedNotify/${account.uid}`);
      await deleteAuthAccount(account.token);
      await deleteDb(`adminAlerts/account_created_${account.uid}`);
      const audit = (await readDb<Record<string, { email?: string; targetUid?: string }>>('recoveryAudit')) ?? {};
      for (const [key, entry] of Object.entries(audit)) {
        if (entry?.targetUid === account.uid || entry?.email === address) {
          await deleteDb(`recoveryAudit/${key}`);
        }
      }
      for (const mail of await findOutboundEmails()) {
        if (`${mail.text ?? ''}${mail.html ?? ''}`.includes(address)) {
          await deleteDb(`outboundEmails/${mail.key}`);
        }
      }
    }
  });

  test('pending user cannot open a non-public album', async ({ page }) => {
    await signInAsPending(page);

    await page.goto('/photos/album-5');
    await expect(page.getByText('E2E photo 5-1')).toHaveCount(0);
    await expect(page.locator('app-load-error')).toBeVisible();
  });

  test('admin sees a new account in the request queue and approves it', async ({ page }) => {
    const address = `queue-pending-${Date.now()}@e2e.local`;
    const account = await signUpNewAccount(address);
    await writeDb(`users/${account.uid}`, {
      id: account.uid,
      name: 'Queue Pending',
      email: address,
      roles: {},
      dateRegistered: Date.now(),
      dateLastActive: Date.now(),
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/support');
      const row = page.locator('.pending-account-row').filter({ hasText: address });
      await expect(row).toBeVisible();
      await expect(row.getByTestId('admin-account-status')).toHaveText('pending');

      await row.click();
      const modal = page.getByTestId('support-row-modal');
      await expect(modal).toBeVisible();
      await expect(modal.getByTestId('support-row-source')).toHaveText('Account');
      await expect(modal.getByText('Queue Pending', { exact: true })).toBeVisible();

      await modal.getByTestId('admin-account-approve').click();
      const confirm = page.getByRole('dialog').filter({ hasText: 'Approve Account?' });
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: 'Approve', exact: true }).click();

      await expect
        .poll(async () => await readDb<boolean>(`users/${account.uid}/roles/user`), { timeout: 15000 })
        .toBe(true);
      await expect(row).toHaveCount(0);
    } finally {
      await deleteDb(`users/${account.uid}`);
      await deleteDb(`accountEvents/${account.uid}`);
      await deleteDb(`rateLimits/accountCreatedNotify/${account.uid}`);
      await deleteAuthAccount(account.token);
      const audit = (await readDb<Record<string, { targetId?: string }>>('roleAudit')) ?? {};
      for (const [key, entry] of Object.entries(audit)) {
        if (entry?.targetId === account.uid) {
          await deleteDb(`roleAudit/${key}`);
        }
      }
    }
  });

  test('email deep link opens the pending account ready to approve', async ({ page }) => {
    const address = `queue-deeplink-${Date.now()}@e2e.local`;
    const account = await signUpNewAccount(address);
    await writeDb(`users/${account.uid}`, {
      id: account.uid,
      name: 'Deep Link Pending',
      email: address,
      roles: {},
      dateRegistered: Date.now(),
      dateLastActive: Date.now(),
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/support?account=' + account.uid);

      const modal = page.getByTestId('support-row-modal');
      await expect(modal).toBeVisible();
      await expect(modal.getByText(address, { exact: true })).toBeVisible();
      await expect(modal.getByTestId('admin-account-approve')).toBeVisible();

      await modal.getByTestId('admin-account-approve').click();
      const confirm = page.getByRole('dialog').filter({ hasText: 'Approve Account?' });
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: 'Approve', exact: true }).click();

      await expect
        .poll(async () => await readDb<boolean>(`users/${account.uid}/roles/user`), { timeout: 15000 })
        .toBe(true);
      await expect(modal).toHaveCount(0);
    } finally {
      await deleteDb(`users/${account.uid}`);
      await deleteDb(`accountEvents/${account.uid}`);
      await deleteDb(`rateLimits/accountCreatedNotify/${account.uid}`);
      await deleteAuthAccount(account.token);
      const audit = (await readDb<Record<string, { targetId?: string }>>('roleAudit')) ?? {};
      for (const [key, entry] of Object.entries(audit)) {
        if (entry?.targetId === account.uid) {
          await deleteDb(`roleAudit/${key}`);
        }
      }
      for (const mail of await findOutboundEmails('account_created')) {
        if ((mail.text ?? '').includes(address)) {
          await deleteDb(`outboundEmails/${mail.key}`);
        }
      }
    }
  });

  test('email deep link opens the pending account and denies it after confirmation', async ({ page }) => {
    const address = `queue-deny-${Date.now()}@e2e.local`;
    const account = await signUpNewAccount(address);
    await writeDb(`users/${account.uid}`, {
      id: account.uid,
      name: 'Deny Pending',
      email: address,
      roles: {},
      dateRegistered: Date.now(),
      dateLastActive: Date.now(),
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/support?account=' + account.uid);

      const modal = page.getByTestId('support-row-modal');
      await expect(modal).toBeVisible();
      await expect(modal.getByTestId('admin-account-deny')).toBeVisible();

      await modal.getByTestId('admin-account-deny').click();
      const confirm = page.getByRole('dialog').filter({ hasText: 'Deny Account?' });
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(confirm).toHaveCount(0);
      await expect.poll(async () => await readDb(`users/${account.uid}`)).not.toBeNull();
      await expect(modal).toBeVisible();

      await modal.getByTestId('admin-account-deny').click();
      const confirmAgain = page.getByRole('dialog').filter({ hasText: 'Deny Account?' });
      await expect(confirmAgain).toBeVisible();
      await confirmAgain.getByTestId('admin-account-deny-confirm').click();

      await expect(modal).toHaveCount(0);
      await expect
        .poll(async () => await readDb(`users/${account.uid}`), { timeout: 15000 })
        .toBeNull();
      await expect
        .poll(async () => {
          try {
            await getAuthUser(account.uid);
            return true;
          } catch {
            return false;
          }
        }, { timeout: 15000 })
        .toBe(false);

      await page.getByTestId('admin-requests-status-resolved').click();
      const deniedRow = page.locator('.pending-account-row').filter({ hasText: address });
      await expect(deniedRow).toBeVisible();
      await expect(deniedRow).toContainText(address);
      await expect(deniedRow.getByTestId('admin-account-status')).toHaveText('denied');
      await deniedRow.click();
      const deniedModal = page.getByTestId('support-row-modal');
      await expect(deniedModal).toBeVisible();
      await expect(
        deniedModal.locator('.row-detail-field').filter({ has: page.locator('dt', { hasText: /^Denied$/ }) }).locator('dd'),
      ).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
      await expect(deniedModal.getByTestId('admin-account-deleted-note')).toContainText(
        'profile and sign-in account were deleted',
      );
      await expect(deniedModal.getByTestId('admin-account-deny')).toHaveCount(0);
      await expect(deniedModal.getByTestId('admin-account-approve')).toHaveCount(0);
    } finally {
      await deleteDb(`users/${account.uid}`);
      await deleteDb(`accountEvents/${account.uid}`);
      await deleteDb(`rateLimits/accountCreatedNotify/${account.uid}`);
      try {
        await getAuthUser(account.uid);
        await deleteAuthUser(account.uid);
      } catch {
        // Already deleted by the test.
      }
      await deleteDb(`adminAlerts/account_created_${account.uid}`);
      const audit = (await readDb<Record<string, { email?: string; targetUid?: string }>>('recoveryAudit')) ?? {};
      for (const [key, entry] of Object.entries(audit)) {
        if (entry?.targetUid === account.uid || entry?.email === address) {
          await deleteDb(`recoveryAudit/${key}`);
        }
      }
      for (const mail of await findOutboundEmails()) {
        if (`${mail.text ?? ''}${mail.html ?? ''}`.includes(address)) {
          await deleteDb(`outboundEmails/${mail.key}`);
        }
      }
    }
  });

  test('admin approves a pending account, then denies it from Resolved and keeps the denied record', async ({ page }) => {
    const address = `queue-resolved-${Date.now()}@e2e.local`;
    const account = await signUpNewAccount(address);
    await writeDb(`users/${account.uid}`, {
      id: account.uid,
      name: 'Resolved Pending',
      email: address,
      roles: {},
      dateRegistered: Date.now(),
      dateLastActive: Date.now(),
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/support');
      const openRow = page.locator('.pending-account-row').filter({ hasText: address });
      await expect(openRow).toBeVisible();
      await openRow.click();
      const modal = page.getByTestId('support-row-modal');
      await expect(modal).toBeVisible();
      await modal.getByTestId('admin-account-approve').click();
      const confirmApprove = page.getByRole('dialog').filter({ hasText: 'Approve Account?' });
      await expect(confirmApprove).toBeVisible();
      await confirmApprove.getByRole('button', { name: 'Approve', exact: true }).click();
      await expect
        .poll(async () => await readDb<boolean>(`users/${account.uid}/roles/user`), { timeout: 15000 })
        .toBe(true);
      await expect(modal).toHaveCount(0);

      await page.getByTestId('admin-requests-status-resolved').click();
      const approvedRow = page.locator('.pending-account-row').filter({ hasText: address });
      await expect(approvedRow).toBeVisible();
      await expect(approvedRow).toContainText(address);
      await expect(approvedRow.getByTestId('admin-account-status')).toHaveText('approved');
      await approvedRow.click();
      const approvedModal = page.getByTestId('support-row-modal');
      await expect(approvedModal).toBeVisible();
      await expect(
        approvedModal.locator('.row-detail-field').filter({ has: page.locator('dt', { hasText: /^Approved$/ }) }).locator('dd'),
      ).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
      await approvedModal.getByTestId('admin-account-deny').click();
      const confirmDeny = page.getByRole('dialog').filter({ hasText: 'Deny Account?' });
      await expect(confirmDeny).toBeVisible();
      await confirmDeny.getByTestId('admin-account-deny-confirm').click();
      await expect(approvedModal).toHaveCount(0);

      await expect
        .poll(async () => await readDb(`users/${account.uid}`), { timeout: 15000 })
        .toBeNull();
      await expect
        .poll(async () => {
          try {
            await getAuthUser(account.uid);
            return true;
          } catch {
            return false;
          }
        }, { timeout: 15000 })
        .toBe(false);
      const deniedRow = page.locator('.pending-account-row').filter({ hasText: address });
      await expect(deniedRow).toBeVisible();
      await expect(deniedRow).toContainText(address);
      await expect(deniedRow.getByTestId('admin-account-status')).toHaveText('denied');
    } finally {
      await deleteDb(`users/${account.uid}`);
      await deleteDb(`accountEvents/${account.uid}`);
      await deleteDb(`rateLimits/accountCreatedNotify/${account.uid}`);
      try {
        await getAuthUser(account.uid);
        await deleteAuthUser(account.uid);
      } catch {
        // Already deleted by the test.
      }
      await deleteDb(`adminAlerts/account_created_${account.uid}`);
      const audit = (await readDb<Record<string, { email?: string; targetUid?: string }>>('recoveryAudit')) ?? {};
      for (const [key, entry] of Object.entries(audit)) {
        if (entry?.targetUid === account.uid || entry?.email === address) {
          await deleteDb(`recoveryAudit/${key}`);
        }
      }
      for (const mail of await findOutboundEmails()) {
        if (`${mail.text ?? ''}${mail.html ?? ''}`.includes(address)) {
          await deleteDb(`outboundEmails/${mail.key}`);
        }
      }
    }
  });

  test('revoking membership returns the open session to review', async ({ page }) => {
    await login(page, 'user');
    const uid = await page.evaluate(
      () => (JSON.parse(localStorage.getItem('user') || '{}') as { id?: string }).id,
    );
    expect(uid).toBeTruthy();
    const rolesBefore = await readDb(`users/${uid}/roles`);

    try {
      await writeDb(`users/${uid}/roles`, { user: false, admin: false, super: false });

      await expect(page).toHaveURL(/\/photos$/, { timeout: 15000 });
      await expect(page.getByRole('status').filter({ hasText: /we review all accounts/i })).toBeVisible();

      // The session must survive the demotion, not collapse to a signed-out
      // half-state (cached nav, no auth). Account still renders the account card.
      await page.goto('/account');
      await expect(page).toHaveURL('/account');
      await expect(page.locator('.auth-card--account')).toBeVisible();
      await expect(page.getByTestId('auth-email')).toHaveCount(0);
    } finally {
      await writeDb(`users/${uid}/roles`, rolesBefore ?? { user: true });
    }
  });
});
