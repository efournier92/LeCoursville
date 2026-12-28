import { test, expect, Page } from '../helpers/fixture';
import { login, gotoWithRetry, E2E_USERS } from '../helpers/auth';
import {
  readDb,
  writeDb,
  deleteDb,
  setUserPassword,
  findOutboundEmails,
  latestOutboundEmail,
} from '../helpers/admin-db';

const SEEDED_PASSWORD = E2E_USERS.user.password;

// Server-only rows created by these tests. afterEach deletes them so reruns in
// the same browser matrix stay deterministic (the gate re-seeds between
// projects, but not between specs).
let cleanup: string[] = [];

test.beforeEach(() => {
  cleanup = [];
});

test.afterEach(async ({ collector }) => {
  collector.assertClean();
});

test.afterEach(async () => {
  for (const path of cleanup.reverse()) {
    await deleteDb(path);
  }
  cleanup = [];
});

async function openHelp(page: Page): Promise<void> {
  const toggle = page.getByTestId('auth-help-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
}

async function requestReset(page: Page, email: string): Promise<void> {
  await gotoWithRetry(page, '/signin');
  // Wait for auth to resolve before driving the form, so the handler is bound
  // under full-suite load (WebKit raced the first paint otherwise).
  await expect(page.getByTestId('nav-links-skeleton')).toHaveCount(0);
  await page.getByTestId('auth-email').fill(email);
  await openHelp(page);
  await page.getByTestId('auth-forgot').click();
  await expect(page.getByTestId('auth-reset-info')).toBeVisible();
}

async function waitForResetLink(email: string): Promise<string> {
  await expect
    .poll(async () => (await latestOutboundEmail('password_reset', { to: email }))?.link ?? null, {
      timeout: 15000,
    })
    .not.toBeNull();
  const mail = await latestOutboundEmail('password_reset', { to: email });
  return mail!.link as string;
}

/**
 * The Auth emulator does not support handleCodeInApp: its reset link points at
 * the emulator's own action page, so the app would never run its handler.
 * Rebuild the app's /auth/action URL from the link's oobCode and mode.
 */
function appActionUrlFromResetLink(link: string): string {
  const params = new URL(link).searchParams;
  const mode = params.get('mode') ?? 'resetPassword';
  const code = params.get('oobCode') ?? '';
  return `http://localhost:5000/auth/action?mode=${mode}&oobCode=${code}`;
}

async function completeReset(page: Page, link: string, newPassword: string): Promise<void> {
  await page.goto(appActionUrlFromResetLink(link));
  await expect(page.getByTestId('auth-action-form')).toBeVisible();
  await page.getByTestId('auth-action-password').fill(newPassword);
  const confirm = page.getByTestId('auth-action-password-confirm');
  if (await confirm.count()) {
    await confirm.fill(newPassword);
  }
  await page.getByTestId('auth-action-submit').click();
  await expect(page.getByTestId('auth-action-success')).toBeVisible();
}

/** Deletes every password_reset email the test is about to create for `email`. */
async function trackResets(email: string): Promise<void> {
  for (const mail of await findOutboundEmails('password_reset', { to: email })) {
    cleanup.push(`outboundEmails/${mail.key}`);
  }
}

async function requestsFor(email: string) {
  const all = (await readDb<Record<string, any>>('recoveryRequests')) ?? {};
  return Object.entries(all)
    .filter(([, value]) => value?.email === email)
    .map(([key, value]) => ({ key, ...value }));
}

async function alertsFor(email: string) {
  const all = (await readDb<Record<string, any>>('adminAlerts')) ?? {};
  return Object.entries(all)
    .filter(([, value]) => value?.data?.email === email)
    .map(([key, value]) => ({ key, ...value }));
}

async function trackAlertRows(email: string): Promise<void> {
  for (const alert of await alertsFor(email)) {
    cleanup.push(`adminAlerts/${alert.key}`);
  }
  for (const mail of await findOutboundEmails('admin_alert')) {
    if ((mail.text ?? '').includes(email)) {
      cleanup.push(`outboundEmails/${mail.key}`);
    }
  }
}

async function addRecoveryRequest(page: Page, email: string, name: string, alternateContact?: string) {
  await gotoWithRetry(page, '/signin');
  // Settle on a quiescent signed-out app before clicking: right after a
  // sign-out, Firefox can still be flipping auth state and re-rendering the
  // form region, and a click dispatched mid-flip lands on a detached node.
  // Wait for auth to resolve (skeleton gone) before driving the form, so the
  // help toggle's handler is bound under full-suite load. Matches requestReset;
  // WebKit raced the first paint here and the recovery button never appeared.
  await expect(page.getByTestId('nav-links-skeleton')).toHaveCount(0);
  await expect(page.getByTestId('theme-toggle')).toBeVisible();
  await expect(page.getByTestId('auth-email')).toBeVisible();
  await openHelp(page);
  await page.getByTestId('auth-recovery-open').click();
  await expect(page.getByTestId('recovery-email')).toBeVisible();
  await page.getByTestId('recovery-email').fill(email);
  await page.getByTestId('recovery-name').fill(name);
  if (alternateContact) {
    await page.getByTestId('recovery-alt-contact').fill(alternateContact);
  }
  await page.getByTestId('recovery-submit').click();
  await expect(page.getByTestId('recovery-confirmation')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
}

test.describe('account recovery', () => {
  test('login page shows Google and hides help behind a toggle', async ({ page }) => {
    await page.goto('/signin');
    await expect(page.getByTestId('auth-google')).toBeVisible();
    await expect(page.getByTestId('auth-google')).toContainText('Sign in with Google');
    const toggle = page.getByTestId('auth-help-toggle');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('auth-forgot')).toHaveCount(0);
    await expect(page.getByTestId('auth-recovery-open')).toHaveCount(0);

    await toggle.click();
    // The toggle retires after its first use; the panel stays up.
    await expect(toggle).toHaveCount(0);
    await expect(page.getByTestId('auth-forgot')).toBeVisible();
    await expect(page.getByTestId('auth-forgot')).toContainText('Forgot Password?');
    await expect(page.getByTestId('auth-recovery-open')).toBeVisible();
    await expect(page.getByTestId('auth-recovery-open')).toContainText('Contact Us');
  });

  test('recovery dialog prefills the email typed on the sign-in form', async ({ page }) => {
    await page.goto('/signin');
    await page.getByTestId('auth-email').fill('prefill-e2e@e2e.local');
    await openHelp(page);
    await page.getByTestId('auth-recovery-open').click();
    await expect(page.getByTestId('recovery-email')).toHaveValue('prefill-e2e@e2e.local');
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('recovery dialog shows the optional alternate contact and confirms with a single Done action', async ({ page }) => {
    const email = `recovery-grouped-${Date.now()}@e2e.local`;
    const alternate = `recovery-grouped-alt-${Date.now()}@e2e.local`;

    await page.goto('/signin');
    await openHelp(page);
    await page.getByTestId('auth-recovery-open').click();
    await expect(page.getByTestId('recovery-email')).toBeVisible();

    const dialog = page.locator('mat-dialog-container');
    await expect(dialog.getByRole('heading', { name: 'Request Account Recovery' })).toBeVisible();
    await expect(dialog.locator('mat-form-field.admin-upload-input')).toHaveCount(4);
    await expect(dialog.getByText('Your Account', { exact: true })).toHaveCount(0);
    await expect(dialog.getByText('Backup Contact (Optional)', { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('recovery-alt-contact')).toBeVisible();
    await expect(dialog.getByText('Another email or phone (optional)', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Message (optional)', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Send Request' })).toBeVisible();

    await page.getByTestId('recovery-email').fill(email);
    await page.getByTestId('recovery-name').fill('Recovery Grouped');
    await page.getByTestId('recovery-alt-contact').fill(alternate);
    await page.getByTestId('recovery-submit').click();
    await expect(page.getByTestId('recovery-confirmation')).toBeVisible();

    await expect.poll(async () => (await requestsFor(email)).length).toBe(1);
    const [request] = await requestsFor(email);
    expect(request.alternateContact).toBe(alternate);
    cleanup.push(`recoveryRequests/${request.key}`);

    await expect(dialog.locator('mat-dialog-actions button')).toHaveCount(1);
    await expect(dialog.getByRole('button', { name: 'Done' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();
  });

  test('forgot password writes a reset email and shows the generic banner', async ({ page }) => {
    const email = E2E_USERS.user.email;
    await requestReset(page, email);
    await expect(page.getByTestId('auth-reset-info')).toContainText('We just sent a reset link');
    await expect(page.getByTestId('auth-reset-info')).toContainText('spam');

    await expect
      .poll(async () => (await latestOutboundEmail('password_reset', { to: email }))?.link ?? null, {
        timeout: 15000,
      })
      .toContain('oobCode');
    await trackResets(email);
  });

  test('forgot password for an unknown email shows the same banner, writes no email', async ({ page }) => {
    const unknown = 'nobody-recovery-e2e@e2e.local';
    const before = (await findOutboundEmails()).length;
    await requestReset(page, unknown);
    await expect(page.getByTestId('auth-reset-info')).toContainText('We just sent a reset link');
    expect((await findOutboundEmails()).length).toBe(before);
  });

  test('reset happy path: complete, sign in, then restore the password', async ({ page }) => {
    const email = E2E_USERS.user.email;
    const newPassword = 'E2e-new-2026';
    try {
      await requestReset(page, email);
      const link = await waitForResetLink(email);
      expect(link).toContain('oobCode');
      await completeReset(page, link, newPassword);

      await page.goto('/signin');
      await page.getByTestId('auth-email').fill(email);
      await page.getByTestId('auth-password').fill(newPassword);
      await page.getByTestId('auth-submit').click();
      await expect(page).toHaveURL(/\/calendar/);
    } finally {
      await trackResets(email);
      await setUserPassword(email, SEEDED_PASSWORD);
    }
  });

  test('completing a reset signs out the existing session', async ({ page }) => {
    const email = E2E_USERS.user.email;
    const newPassword = 'E2e-session-2026';
    try {
      await requestReset(page, email);
      const link = await waitForResetLink(email);
      await login(page, 'user');
      await completeReset(page, link, newPassword);

      await page.goto('/signin');
      await expect(page.getByTestId('auth-email')).toBeVisible();
    } finally {
      await trackResets(email);
      await setUserPassword(email, SEEDED_PASSWORD);
    }
  });

  test('invalid reset code shows the error and resend, with a clean console', async ({ page }) => {
    await page.goto('/auth/action?mode=resetPassword&oobCode=not-a-real-code');
    await expect(page.getByTestId('auth-action-error')).toBeVisible();
    await expect(page.getByTestId('auth-action-resend')).toBeVisible();
  });

  test('a used reset code cannot be replayed', async ({ page }) => {
    const email = E2E_USERS.other.email;
    const newPassword = 'E2e-reuse-2026';
    try {
      await requestReset(page, email);
      const link = await waitForResetLink(email);
      await completeReset(page, link, newPassword);

      await page.goto(appActionUrlFromResetLink(link));
      await expect(page.getByTestId('auth-action-error')).toBeVisible();
    } finally {
      await trackResets(email);
      await setUserPassword(email, SEEDED_PASSWORD);
    }
  });

  test('expired state can request a fresh link that completes a reset', async ({ page }) => {
    const email = E2E_USERS.sparse.email;
    const newPassword = 'E2e-resend-2026';
    try {
      await page.goto('/auth/action?mode=resetPassword&oobCode=not-a-real-code');
      await page.getByTestId('auth-action-resend').click();
      await expect(page.getByTestId('auth-email')).toBeVisible();

      const before = await latestOutboundEmail('password_reset', { to: email });
      await page.getByTestId('auth-email').fill(email);
      await openHelp(page);
      await page.getByTestId('auth-forgot').click();
      await expect(page.getByTestId('auth-reset-info')).toBeVisible();

      const freshLink = await waitForResetLink(email);
      expect(freshLink).not.toBe(before?.link ?? null);
      await completeReset(page, freshLink, newPassword);
    } finally {
      await trackResets(email);
      await setUserPassword(email, SEEDED_PASSWORD);
    }
  });

  test('recovery validation: required fields, then success without an alternate contact', async ({ page }) => {
    const email = 'recovery-nine@e2e.local';
    const before = (await requestsFor(email)).length;

    await page.goto('/signin');
    await openHelp(page);
    await page.getByTestId('auth-recovery-open').click();
    await page.getByTestId('recovery-submit').click();
    await expect(page.getByTestId('recovery-error')).toBeVisible();
    expect((await requestsFor(email)).length).toBe(before);

    await page.getByTestId('recovery-email').fill(email);
    await page.getByTestId('recovery-name').fill('Recovery Nine');
    await page.getByTestId('recovery-submit').click();
    await expect(page.getByTestId('recovery-confirmation')).toBeVisible();

    await expect.poll(async () => (await requestsFor(email)).length).toBe(1);
    const [request] = await requestsFor(email);
    expect(request.alternateContact ?? null).toBeNull();
    cleanup.push(`recoveryRequests/${request.key}`);
    await page.getByRole('button', { name: 'Done' }).click();
  });

  test('admin generates a reset link, emails the alternate, resolves, and audits', async ({ page }) => {
    const accountEmail = E2E_USERS.user.email;
    const alternate = 'recovery-ten-alt@e2e.local';
    const marker = 'Recovery Ten';
    await addRecoveryRequest(page, accountEmail, marker, alternate);

    await expect
      .poll(async () => (await requestsFor(accountEmail)).filter((r) => r.name === marker).length)
      .toBe(1);
    const request = (await requestsFor(accountEmail)).find((r) => r.name === marker)!;
    cleanup.push(`recoveryRequests/${request.key}`);

    await login(page, 'admin');
    await page.goto('/admin/support');
    const row = page.locator('.recovery-row').filter({ hasText: accountEmail });
    await expect(row).toBeVisible();
    await row.click();
    const modal = page.getByTestId('support-row-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByText(marker, { exact: true })).toBeVisible();
    await expect(modal.locator('mat-form-field.admin-upload-input')).toBeVisible();
    await expect(modal.getByRole('textbox', { name: `Reason for ${accountEmail}` })).toBeVisible();
    await expect(modal.getByRole('button', { name: `Generate reset link for ${accountEmail}` })).toBeVisible();
    await expect(modal.getByRole('button', { name: `Mark closed for ${accountEmail}` })).toBeVisible();
    await modal.getByTestId('admin-recovery-reason').fill('Verified by phone');
    await expect(
      modal.getByRole('switch', { name: `Email reset link to ${alternate} for ${accountEmail}` }),
    ).toBeVisible();
    await modal.getByTestId('admin-recovery-email-alternate').getByRole('switch').click();
    await expect(modal.getByTestId('admin-recovery-generate')).toBeEnabled();
    await modal.getByTestId('admin-recovery-generate').click();
    const generateButton = page
      .getByRole('dialog')
      .filter({ hasText: 'Generate Reset Link?' })
      .getByRole('button', { name: 'Generate', exact: true });
    await expect(generateButton).toBeVisible();
    // Non-destructive confirms must not pick up the destructive red.
    await expect(generateButton).not.toHaveCSS('background-color', 'rgb(179, 38, 30)');
    await generateButton.click();

    const linkEl = modal.getByTestId('admin-recovery-link');
    await expect(linkEl).toBeVisible();
    // The mint audit entry lands live; until then the label states the lifetime.
    await expect(modal.getByTestId('admin-recovery-expiry'))
      .toHaveText(/Expires (\d{4}-\d{2}-\d{2}-\d{4}|about an hour after generation)/);
    await expect(modal.getByTestId('admin-recovery-copy'))
      .toHaveAttribute('aria-label', `Copy reset link for ${accountEmail}`);
    const link = ((await linkEl.textContent()) ?? '').trim();
    expect(link).toContain('oobCode');
    await expect(modal.locator('.generated-emailed')).toContainText('Emailed to the alternate contact');

    await expect
      .poll(async () => (await findOutboundEmails('recovery_link', { to: alternate })).length, {
        timeout: 15000,
      })
      .toBeGreaterThan(0);
    const mails = await findOutboundEmails('recovery_link', { to: alternate });
    expect(mails[0].link).toBe(link);
    for (const mail of mails) {
      cleanup.push(`outboundEmails/${mail.key}`);
    }

    await expect.poll(async () => (await readDb<any>(`recoveryRequests/${request.key}`))?.status).toBe('resolved');

    const audit = (await readDb<Record<string, any>>('recoveryAudit')) ?? {};
    const entries = Object.entries(audit)
      .filter(([, value]) => value?.requestId === request.key && value?.action === 'generate_reset_link')
      .map(([key]) => key);
    expect(entries.length).toBeGreaterThan(0);
    for (const key of entries) {
      cleanup.push(`recoveryAudit/${key}`);
    }

    await trackAlertRows(accountEmail);

    if (test.info().project.name === 'chromium') {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await modal.getByTestId('admin-recovery-copy').click();
      await expect.poll(async () => page.evaluate(() => navigator.clipboard.readText())).toBe(link);
    } else {
      await expect(linkEl).toBeVisible();
    }
  });

  test('audit trail card renders only when privileged entries exist', async ({ page }) => {
    const visible = new Set([
      'generate_reset_link',
      'generate_reset_link_failed',
      'generate_reset_link_resolve_raced',
      'close_request',
      'update_recipients',
      'recovery_attempt_denied',
    ]);
    const audit = (await readDb<Record<string, any>>('recoveryAudit')) ?? {};
    const backedUp = Object.entries(audit)
      .filter(([, value]) => visible.has(value?.action))
      .map(([key, value]) => ({ key, value }));
    for (const entry of backedUp) {
      await deleteDb(`recoveryAudit/${entry.key}`);
    }
    const key = 'e2e-audit-' + Date.now();
    try {
      await login(page, 'admin');
      await page.goto('/admin/support');
      await expect(page.getByText('Audit Trail')).toHaveCount(0);

      await writeDb('recoveryAudit/' + key, {
        action: 'close_request',
        actorEmail: 'admin@e2e.local',
        requestId: 'e2e-request',
        reason: 'e2e',
        createdAt: Date.now(),
      });
      await page.goto('/admin/support');
      await expect(page.getByText('Audit Trail')).toBeVisible();
      const auditCard = page.locator('.region-card');
      await expect(auditCard).toContainText('All privileged actions.');
      await expect(auditCard.locator('thead th')).toHaveText(['Actor', 'Action', 'Time']);
      const alertBox = await page.getByTestId('alert-recipients').boundingBox();
      const auditBox = await auditCard.boundingBox();
      expect(alertBox).not.toBeNull();
      expect(auditBox).not.toBeNull();
      expect(alertBox!.y < auditBox!.y).toBe(true);
      const auditRow = page.locator('.audit-row').filter({ hasText: 'admin@e2e.local' });
      await expect(auditRow).toBeVisible();
      await expect(auditRow.locator('td[data-label="Time"]')).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
    } finally {
      await deleteDb(`recoveryAudit/${key}`);
      for (const entry of backedUp) {
        await writeDb(`recoveryAudit/${entry.key}`, entry.value);
      }
    }
  });

  test('admin sees an expired reset link after the mint audit is an hour old', async ({ page }) => {
    const accountEmail = E2E_USERS.other.email;
    const alternate = `recovery-expired-alt-${Date.now()}@e2e.local`;
    const marker = 'Recovery Expired';
    await addRecoveryRequest(page, accountEmail, marker, alternate);

    await expect
      .poll(async () => (await requestsFor(accountEmail)).filter((r) => r.name === marker).length)
      .toBe(1);
    const request = (await requestsFor(accountEmail)).find((r) => r.name === marker)!;
    cleanup.push(`recoveryRequests/${request.key}`);

    await login(page, 'admin');
    await page.goto('/admin/support');
    const row = page.locator('.recovery-row').filter({ hasText: accountEmail });
    await expect(row).toBeVisible();
    await row.click();
    const modal = page.getByTestId('support-row-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByText(marker, { exact: true })).toBeVisible();
    await modal.getByTestId('admin-recovery-reason').fill('Verified by phone');
    await modal.getByTestId('admin-recovery-generate').click();
    await page
      .getByRole('dialog')
      .filter({ hasText: 'Generate Reset Link?' })
      .getByRole('button', { name: 'Generate', exact: true })
      .click();
    await expect(modal.getByTestId('admin-recovery-link')).toBeVisible();

    const audit = (await readDb<Record<string, any>>('recoveryAudit')) ?? {};
    const mintKeys = Object.entries(audit)
      .filter(([, value]) => value?.requestId === request.key && value?.action === 'generate_reset_link')
      .map(([key]) => key);
    expect(mintKeys.length).toBeGreaterThan(0);
    for (const key of mintKeys) {
      cleanup.push(`recoveryAudit/${key}`);
      await writeDb(`recoveryAudit/${key}/createdAt`, Date.now() - 2 * 60 * 60 * 1000);
    }

    await expect(modal.getByTestId('admin-recovery-expiry')).toHaveText('Expired - generate a new link');
    await expect(modal.getByTestId('admin-recovery-copy')).toBeDisabled();

    for (const mail of await findOutboundEmails('recovery_link', { to: alternate })) {
      cleanup.push(`outboundEmails/${mail.key}`);
    }
    await trackAlertRows(accountEmail);
  });

  test('admin generates a reset link without emailing the alternate when unchecked', async ({ page }) => {
    const accountEmail = E2E_USERS.other.email;
    const alternate = `recovery-unchecked-alt-${Date.now()}@e2e.local`;
    const marker = 'Recovery Unchecked';
    await addRecoveryRequest(page, accountEmail, marker, alternate);

    await expect
      .poll(async () => (await requestsFor(accountEmail)).filter((r) => r.name === marker).length, {
        timeout: 15000,
      })
      .toBe(1);
    const [request] = (await requestsFor(accountEmail)).filter((r) => r.name === marker);
    cleanup.push(`recoveryRequests/${request.key}`);

    await login(page, 'admin');
    await page.goto('/admin/support');
    const row = page.locator('.recovery-row').filter({ hasText: accountEmail });
    await expect(row).toBeVisible();
    await row.click();
    const modal = page.getByTestId('support-row-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByText(marker, { exact: true })).toBeVisible();
    await modal.getByTestId('admin-recovery-reason').fill('Verified by phone');
    await expect(modal.getByTestId('admin-recovery-email-alternate').getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    await modal.getByTestId('admin-recovery-generate').click();
    await page
      .getByRole('dialog')
      .filter({ hasText: 'Generate Reset Link?' })
      .getByRole('button', { name: 'Generate', exact: true })
      .click();

    const linkEl = modal.getByTestId('admin-recovery-link');
    await expect(linkEl).toBeVisible();
    expect(((await linkEl.textContent()) ?? '').trim()).toContain('oobCode');
    await expect(modal.locator('.generated-emailed')).toContainText('Not emailed; copy the link yourself');
    expect(await findOutboundEmails('recovery_link', { to: alternate })).toHaveLength(0);

    const audit = (await readDb<Record<string, any>>('recoveryAudit')) ?? {};
    for (const [key, value] of Object.entries(audit)) {
      if (value?.requestId === request.key) {
        cleanup.push(`recoveryAudit/${key}`);
      }
    }
    await trackAlertRows(accountEmail);
  });

  test('admin hides the email-alternate toggle when the alternate contact is not an email', async ({ page }) => {
    const email = `recovery-phone-${Date.now()}@e2e.local`;
    const phone = '+1 555 0100';
    const marker = 'Recovery Phone';
    await addRecoveryRequest(page, email, marker, phone);

    await expect.poll(async () => (await requestsFor(email)).length, { timeout: 15000 }).toBe(1);
    const request = (await requestsFor(email))[0];
    cleanup.push(`recoveryRequests/${request.key}`);
    expect(request.alternateContact).toBe(phone);

    await login(page, 'admin');
    await page.goto('/admin/support');
    const row = page.locator('.recovery-row').filter({ hasText: email });
    await expect(row).toBeVisible();
    await row.click();
    const modal = page.getByTestId('support-row-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByText(phone, { exact: true })).toBeVisible();
    await expect(modal.getByTestId('admin-recovery-email-alternate')).toHaveCount(0);

    await trackAlertRows(email);
  });

  test('admin marks a recovery request closed after confirming', async ({ page }) => {
    const email = 'recovery-close@e2e.local';
    const marker = 'Recovery Close';
    await addRecoveryRequest(page, email, marker);

    await expect.poll(async () => (await requestsFor(email)).length, { timeout: 15000 }).toBe(1);
    const request = (await requestsFor(email))[0];
    cleanup.push(`recoveryRequests/${request.key}`);

    await login(page, 'admin');
    await page.goto('/admin/support');
    const row = page.locator('.recovery-row').filter({ hasText: email });
    await expect(row).toBeVisible();
    await row.click();
    const modal = page.getByTestId('support-row-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByText(marker, { exact: true })).toBeVisible();

    await modal.getByTestId('admin-recovery-close').click();
    const closeDialog = page.getByRole('dialog').filter({ hasText: 'Mark Request Closed?' });
    await expect(closeDialog).toBeVisible();
    const callable = page.waitForRequest(
      (req) => req.url().includes('/closeRecoveryRequest') && req.method() === 'POST',
    );
    await closeDialog.getByRole('button', { name: 'Yes' }).click();
    const sent = await callable;
    expect(sent.postData() ?? '').toContain(request.key);

    // A successful close flips the record to closed, so it leaves the open list.
    await expect
      .poll(async () => (await readDb<any>(`recoveryRequests/${request.key}`))?.status, {
        timeout: 15000,
      })
      .toBe('closed');
    await expect(modal.locator('.row-error')).toHaveCount(0);

    await expect.poll(async () => (await alertsFor(email)).length, { timeout: 15000 }).toBeGreaterThan(0);
    await trackAlertRows(email);
  });

  test('admin surfacing shows a newly created account and its alert email', async ({ page }) => {
    const stamp = Date.now();
    const uid = `created-e2e-${stamp}`;
    const email = `created-e2e-${stamp}@e2e.local`;
    await writeDb(`users/${uid}`, {
      id: uid,
      name: 'Created E2E',
      email,
      roles: { user: true },
      dateRegistered: Date.now(),
    });
    cleanup.push(`users/${uid}`);

    await expect
      .poll(
        async () =>
          (await findOutboundEmails('admin_alert')).some((mail) =>
            (mail.text ?? '').includes(email),
          ),
        { timeout: 15000 },
      )
      .toBe(true);
    for (const mail of await findOutboundEmails('admin_alert')) {
      if ((mail.text ?? '').includes(email)) {
        cleanup.push(`outboundEmails/${mail.key}`);
      }
    }
  });

  test('unified Request Queue shows both a Data row and a Recovery row with a Source column', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/support');

    const queue = page.getByTestId('admin-data-requests-list');
    await expect(queue.getByRole('columnheader', { name: 'Source' })).toBeVisible();
    await expect(queue.getByRole('columnheader', { name: 'Message' })).toBeVisible();

    const dataRow = queue.locator('.data-request-row').filter({ hasText: 'data-open@e2e.local' });
    const recoveryRow = queue.locator('.recovery-row').filter({ hasText: 'recovery-open@e2e.local' });
    await expect(dataRow.getByTestId('admin-support-source')).toHaveText('Data');
    await expect(recoveryRow.getByTestId('admin-support-source')).toHaveText('Recovery');
    await expect(queue.locator('table.admin-table')).toHaveCount(1);
  });

  test('Open is the default status and Source and Status filters narrow the queue', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/support');

    const queue = page.getByTestId('admin-data-requests-list');
    const dataRows = queue.locator('.data-request-row');
    const recoveryRows = queue.locator('.recovery-row');

    // Open is the default status: pending folds into it, and the closed rows stay hidden.
    await expect(queue.getByTestId('admin-requests-status-open')).toHaveClass(/active/);
    await expect(queue.getByTestId('admin-requests-status-pending')).toHaveCount(0);
    await expect(dataRows).toHaveCount(1);
    await expect(recoveryRows).toHaveCount(1);

    await expect(queue.getByTestId('admin-requests-status-open')).toContainText(/Open \(\d+\)/);
    await expect(queue.getByTestId('admin-requests-status-resolved')).toContainText(/Resolved \(\d+\)/);
    await expect(queue.getByTestId('admin-requests-status-all')).toContainText(/All \(\d+\)/);

    await queue.getByTestId('admin-requests-status-all').click();
    await expect(dataRows).toHaveCount(2);
    await expect(recoveryRows).toHaveCount(2);

    const sourceDataOption = page.getByTestId('admin-requests-source-data');
    await queue.getByTestId('admin-requests-source-select').click();
    await expect(sourceDataOption).toBeVisible();
    await sourceDataOption.click();
    await expect(sourceDataOption).toBeHidden();
    await expect(dataRows).toHaveCount(2);
    await expect(recoveryRows).toHaveCount(0);

    const sourceAllOption = page.getByTestId('admin-requests-source-all');
    await queue.getByTestId('admin-requests-source-select').click();
    await expect(sourceAllOption).toBeVisible();
    await sourceAllOption.click();
    await expect(dataRows).toHaveCount(2);
    await expect(recoveryRows).toHaveCount(2);

    await queue.getByTestId('admin-requests-status-resolved').click();
    await expect(dataRows.filter({ hasText: 'data-closed@e2e.local' })).toBeVisible();
    await expect(dataRows.filter({ hasText: 'data-open@e2e.local' })).toHaveCount(0);
    await expect(recoveryRows.filter({ hasText: 'recovery-closed@e2e.local' })).toBeVisible();
    await expect(recoveryRows.filter({ hasText: 'recovery-open@e2e.local' })).toHaveCount(0);

    await queue.getByTestId('admin-requests-status-all').click();
    await expect(dataRows).toHaveCount(2);
    await expect(recoveryRows).toHaveCount(2);
  });

  test('Resolved status tab includes a resolved and a closed recovery request', async ({ page }) => {
    const stamp = Date.now();
    const key = `recovery-resolved-tab-${stamp}`;
    const email = `recovery-resolved-tab-${stamp}@e2e.local`;
    await writeDb(`recoveryRequests/${key}`, {
      id: key,
      email,
      name: 'Resolved Tab E2E',
      status: 'resolved',
      createdAt: stamp,
    });
    cleanup.push(`recoveryRequests/${key}`);

    await login(page, 'admin');
    await page.goto('/admin/support');
    await page.getByTestId('admin-requests-status-resolved').click();
    await expect(page.locator('.recovery-row').filter({ hasText: email })).toBeVisible();
  });

  test('capped queue scrolls instead of growing the page', async ({ page }) => {
    const stamp = Date.now();
    for (let index = 0; index < 25; index += 1) {
      const key = `queue-scroll-${stamp}-${index}`;
      const email = `queue-scroll-${stamp}-${index}@e2e.local`;
      await writeDb(`recoveryRequests/${key}`, {
        id: key,
        email,
        name: `Queue Scroll ${index}`,
        status: 'open',
        createdAt: stamp + index,
      });
      cleanup.push(`recoveryRequests/${key}`);
    }

    await login(page, 'admin');
    await page.goto('/admin/support');
    const queue = page.locator('.queue-scroll');
    await expect(queue).toBeVisible();

    const { scrollHeight, clientHeight } = await queue.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    expect(scrollHeight).toBeGreaterThan(clientHeight);
    await expect(queue).toHaveCSS('overflow-y', 'auto');
  });

  test('a long Message truncates in the row but reads in full inside the detail modal', async ({ page }) => {
    const stamp = Date.now();
    const key = `queue-message-${stamp}`;
    const email = `queue-message-${stamp}@e2e.local`;
    const longText = `Please help me recover my account. ${'Here is detailed context from the requester. '.repeat(20)}`;
    await writeDb(`recoveryRequests/${key}`, {
      id: key,
      email,
      name: 'Queue Message E2E',
      message: longText,
      status: 'open',
      createdAt: stamp,
    });
    cleanup.push(`recoveryRequests/${key}`);

    await login(page, 'admin');
    await page.goto('/admin/support');
    const row = page.locator('.recovery-row').filter({ hasText: email });
    await expect(row).toBeVisible();

    const cell = row.locator('.queue-message');
    await expect(cell).toHaveCSS('white-space', 'nowrap');
    await expect(cell).toHaveCSS('text-overflow', 'ellipsis');

    await row.click();
    const modal = page.getByTestId('support-row-modal');
    await expect(modal.getByTestId('support-row-message')).toHaveText(longText);
    await expect(modal.getByTestId('support-row-message')).toHaveCSS('white-space', 'pre-wrap');
  });

  test('request details stack each green field label above its value', async ({ page }) => {
    const email = `recovery-detail-layout-${Date.now()}@e2e.local`;
    await addRecoveryRequest(page, email, 'Detail Layout');

    await expect.poll(async () => (await requestsFor(email)).length, { timeout: 15000 }).toBe(1);
    const request = (await requestsFor(email))[0];
    cleanup.push(`recoveryRequests/${request.key}`);

    await login(page, 'admin');
    await page.goto('/admin/support');
    const row = page.locator('.recovery-row').filter({ hasText: email });
    await expect(row).toBeVisible();
    await expect(row.locator('td[data-label="Received"]')).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
    await row.click();
    const modal = page.getByTestId('support-row-modal');
    await expect(modal).toBeVisible();
    await expect(
      modal.locator('.row-detail-field').filter({ hasText: 'Received' }).locator('dd'),
    ).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);

    for (const label of ['Source', 'Email', 'Received', 'Status', 'Message']) {
      await expect(modal.locator('.row-detail-field dt').filter({ hasText: label })).toBeVisible();
    }

    const messageField = modal.locator('.row-detail-field').filter({ hasText: 'Message' });
    const [labelBox, valueBox] = await Promise.all([
      messageField.locator('dt').boundingBox(),
      messageField.getByTestId('support-row-message').boundingBox(),
    ]);
    expect(labelBox!.y).toBeLessThan(valueBox!.y);

    await trackAlertRows(email);
  });

  test('a stale pending request stays visible and closable', async ({ page }) => {
    const key = `stale-pending-${Date.now()}`;
    const email = `recovery-stale-${Date.now()}@e2e.local`;
    const marker = 'Stale Pending E2E';
    await writeDb(`recoveryRequests/${key}`, {
      id: key,
      email,
      name: marker,
      status: 'pending',
      resolvedBy: 'admin-1',
      createdAt: 1,
      updatedAt: Date.now() - 11 * 60 * 1000,
    });
    cleanup.push(`recoveryRequests/${key}`);

    await login(page, 'admin');
    await page.goto('/admin/support');
    const row = page.locator('.recovery-row').filter({ hasText: email });
    await expect(row).toBeVisible();
    await expect(row.getByTestId('admin-recovery-status')).toHaveText('pending');
    await row.click();
    const modal = page.getByTestId('support-row-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByText(marker, { exact: true })).toBeVisible();
    await expect(modal.getByTestId('admin-recovery-close')).toBeEnabled();

    await modal.getByTestId('admin-recovery-close').click();
    const closeDialog = page.getByRole('dialog').filter({ hasText: 'Mark Request Closed?' });
    await expect(closeDialog).toBeVisible();
    await closeDialog.getByRole('button', { name: 'Yes' }).click();

    await expect
      .poll(async () => (await readDb<any>(`recoveryRequests/${key}`))?.status, { timeout: 15000 })
      .toBe('closed');

    const audit = (await readDb<Record<string, any>>('recoveryAudit')) ?? {};
    for (const [auditKey, value] of Object.entries(audit)) {
      if (value?.action === 'close_request' && value?.requestId === key) {
        cleanup.push(`recoveryAudit/${auditKey}`);
      }
    }
  });
});
