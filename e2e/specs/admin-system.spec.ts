import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { deleteDb, readDb, writeDb, createAuthUser, deleteAuthUser, getAuthUser, findOutboundEmails } from '../helpers/admin-db';

const STORAGE_ORIGIN = 'http://127.0.0.1:9199';
const STORAGE_BUCKET = 'lecoursville-dev.appspot.com';
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function putStorageObject(path: string): Promise<void> {
  const res = await fetch(
    `${STORAGE_ORIGIN}/v0/b/${STORAGE_BUCKET}/o?uploadType=media&name=${encodeURIComponent(path)}`,
    { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: TINY_PNG },
  );
  if (!res.ok) {
    throw new Error(`storage seed ${path} -> HTTP ${res.status}`);
  }
}

async function deleteStorageObject(path: string): Promise<void> {
  await fetch(
    `${STORAGE_ORIGIN}/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}`,
    { method: 'DELETE' },
  ).catch(() => undefined);
}

test.describe('admin system surfaces', () => {
  test.afterEach(async ({ collector }) => collector.assertClean());

  test('users: the table renders the contract columns and seeded rows', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/users');

    const table = page.getByTestId('admin-users-table');
    await expect(table).toBeVisible({ timeout: 20000 });
    const headers = await table.locator('thead th').allTextContents();
    expect(headers).toEqual(['Name', 'Email', 'Last Active', 'Registered', 'Roles', '']);

    const rows = table.locator('tbody tr');
    await expect(rows).toHaveCount(5);
    const regular = rows.filter({ hasText: 'user@e2e.local' });
    await expect(regular).toContainText('Regular User');
    await expect(regular).toContainText('Member');
    await expect(page.locator('.admin-pagination')).toContainText('Showing 1-5 of 5');

    await expect(regular).toHaveAttribute('role', 'button');
    await expect(regular).toHaveAttribute('aria-label', 'Edit Regular User');
    await expect(regular.locator('.user-open mat-icon')).toBeVisible();
    await expect(regular.locator('.user-open mat-icon')).toHaveText('chevron_right');
    await expect(regular.locator('.user-open')).toHaveCSS('color', 'rgb(91, 100, 112)');
    await expect(regular.locator('td[data-label="Last Active"]')).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
    await expect(regular.locator('td[data-label="Registered"]')).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
  });

  test('users: rows open the editor with Enter and Space and keep the chevron cue', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/users');

    const table = page.getByTestId('admin-users-table');
    await expect(table.locator('tbody tr')).toHaveCount(5, { timeout: 20000 });
    const row = table.locator('tbody tr').filter({ hasText: 'user@e2e.local' });
    await expect(row).toHaveAttribute('role', 'button');
    await expect(row).toHaveAttribute('tabindex', '0');

    await row.focus();
    await expect(row).toBeFocused();
    await page.keyboard.press('Enter');
    const editor = page.getByRole('dialog').filter({ hasText: 'Edit User' });
    await expect(editor).toBeVisible();
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await expect(editor).toHaveCount(0);

    await row.focus();
    await page.keyboard.press('Space');
    await expect(editor).toBeVisible();
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await expect(editor).toHaveCount(0);
  });

  test('users: at laptop width the Registered timestamp and headers are not clipped', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, 'admin');
    await page.goto('/admin/users');

    const table = page.getByTestId('admin-users-table');
    await expect(table.locator('tbody tr')).toHaveCount(5, { timeout: 20000 });

    const truncatedHeaders = await table.locator('thead th').evaluateAll((cells) =>
      cells
        .filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
        .map((cell) => cell.textContent?.trim() ?? ''),
    );
    expect(truncatedHeaders).toEqual([]);

    const clippedDates = await table
      .locator('td[data-label="Last Active"], td[data-label="Registered"]')
      .evaluateAll((cells) =>
        cells
          .filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
          .map((cell) => cell.getAttribute('data-label')),
      );
    expect(clippedDates).toEqual([]);
  });

  test('users: role badges compute their member, admin, and super token pairs', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/users');

    const table = page.getByTestId('admin-users-table');
    await expect(table.locator('tbody tr')).toHaveCount(5, { timeout: 20000 });

    const badge = (email: string, role: string) =>
      table
        .locator('tbody tr')
        .filter({ hasText: email })
        .locator('.role-badge')
        .filter({ hasText: role });

    const member = badge('user@e2e.local', 'Member');
    await expect(member).toHaveCSS('background-color', 'rgb(235, 237, 240)');
    await expect(member).toHaveCSS('color', 'rgb(55, 71, 79)');

    const admin = badge('staff@e2e.local', 'Content Admin');
    await expect(admin).toHaveCSS('background-color', 'rgb(220, 239, 227)');
    await expect(admin).toHaveCSS('color', 'rgb(18, 55, 38)');

    const superBadge = badge('admin@e2e.local', 'Super');
    await expect(superBadge).toHaveCSS('background-color', 'rgb(39, 116, 74)');
    await expect(superBadge).toHaveCSS('color', 'rgb(255, 255, 255)');
  });

  test('users: granting then revoking admin persists the role and writes one audit row per change', async ({ page }) => {
    const startedAt = Date.now();
    const users = (await readDb<Record<string, any>>('users')) ?? {};
    const targetEntry = Object.entries(users).find(([, user]) => user?.email === 'user@e2e.local');
    const adminEntry = Object.entries(users).find(([, user]) => user?.email === 'admin@e2e.local');
    expect(targetEntry).toBeTruthy();
    expect(adminEntry).toBeTruthy();
    const [uid, target] = targetEntry!;
    const [adminUid] = adminEntry!;
    const rolesBefore = target.roles;
    expect(rolesBefore.super).not.toBe(true);
    const auditBefore = (await readDb<Record<string, any>>('roleAudit')) ?? {};

    const newAudits = async () =>
      Object.entries((await readDb<Record<string, any>>('roleAudit')) ?? {}).filter(
        ([key]) => !(key in auditBefore),
      );

    try {
      await login(page, 'admin');
      await page.goto('/admin/users');
      const table = page.getByTestId('admin-users-table');
      await expect(table.locator('tbody tr')).toHaveCount(5, { timeout: 20000 });
      const row = table.locator('tbody tr').filter({ hasText: 'user@e2e.local' });

      await row.click();
      const editor = page.getByRole('dialog').filter({ hasText: 'Edit User' });
      await expect(editor).toBeVisible();
      await expect(editor.getByRole('button', { name: 'Cancel' })).toHaveClass(/mat-mdc-outlined-button/);
      await editor.getByRole('switch', { name: 'Content Admin', exact: true }).click();
      await editor.getByRole('button', { name: 'Save' }).click();
      const grantDialog = page.getByRole('dialog').filter({ hasText: 'Change Access?' });
      await expect(grantDialog).toContainText('Give Regular User content admin access?');
      await grantDialog.getByRole('button', { name: 'Save' }).click();
      await expect(editor).toHaveCount(0);

      await expect
        .poll(async () => (await readDb<Record<string, any>>(`users/${uid}/roles`))?.admin)
        .toBe(true);
      await expect.poll(async () => (await newAudits()).length).toBe(1);
      const grant = (await newAudits())[0][1];
      expect(grant.actorId).toBe(adminUid);
      expect(grant.targetId).toBe(uid);
      expect(grant.targetEmail).toBe('user@e2e.local');
      expect(grant.before).toEqual({ user: true, admin: false, super: false });
      expect(grant.after).toEqual({ user: true, admin: true, super: false });
      expect(grant.at).toBeGreaterThanOrEqual(startedAt);

      await row.click();
      const reopen = page.getByRole('dialog').filter({ hasText: 'Edit User' });
      await expect(reopen).toBeVisible();
      await reopen.getByRole('switch', { name: 'Content Admin', exact: true }).click();
      await reopen.getByRole('button', { name: 'Save' }).click();
      const revokeDialog = page.getByRole('dialog').filter({ hasText: 'Change Access?' });
      await expect(revokeDialog).toContainText('Remove content admin access from Regular User?');
      await revokeDialog.getByRole('button', { name: 'Save' }).click();
      await expect(reopen).toHaveCount(0);

      await expect
        .poll(async () => (await readDb<Record<string, any>>(`users/${uid}/roles`))?.admin)
        .toBe(false);
      await expect.poll(async () => (await newAudits()).length).toBe(2);
      const revoke = (await newAudits()).find(
        ([, entry]) => entry?.before?.admin === true && entry?.after?.admin === false,
      )?.[1];
      expect(revoke).toBeTruthy();
      expect(revoke.actorId).toBe(adminUid);
      expect(revoke.targetId).toBe(uid);
      expect(revoke.targetEmail).toBe('user@e2e.local');
      expect(revoke.before).toEqual({ user: true, admin: true, super: false });
      expect(revoke.after).toEqual({ user: true, admin: false, super: false });
    } finally {
      await writeDb(`users/${uid}/roles`, rolesBefore);
      for (const [key] of await newAudits()) {
        await deleteDb(`roleAudit/${key}`);
      }
    }
  });

  test('users: the Under Review toggle clears membership and admin and persists', async ({ page }) => {
    const users = (await readDb<Record<string, any>>('users')) ?? {};
    const targetEntry = Object.entries(users).find(([, user]) => user?.email === 'user@e2e.local');
    expect(targetEntry).toBeTruthy();
    const [uid, target] = targetEntry!;
    const rolesBefore = target.roles;

    try {
      await login(page, 'admin');
      await page.goto('/admin/users');
      const table = page.getByTestId('admin-users-table');
      await expect(table.locator('tbody tr')).toHaveCount(5, { timeout: 20000 });
      const row = table.locator('tbody tr').filter({ hasText: 'user@e2e.local' });

      await row.click();
      const editor = page.getByRole('dialog').filter({ hasText: 'Edit User' });
      await expect(editor).toBeVisible();
      await editor.getByRole('switch', { name: 'Under Review', exact: true }).click();
      await editor.getByRole('button', { name: 'Save' }).click();
      const confirmDialog = page.getByRole('dialog').filter({ hasText: 'Change Access?' });
      await expect(confirmDialog).toContainText(
        'Send Regular User back to review? They lose member access until re-approved.',
      );
      await confirmDialog.getByRole('button', { name: 'Save' }).click();
      await expect(editor).toHaveCount(0);

      await expect
        .poll(async () => (await readDb<Record<string, any>>(`users/${uid}/roles`))?.user)
        .toBe(false);
      await expect
        .poll(async () => (await readDb<Record<string, any>>(`users/${uid}/roles`))?.admin)
        .toBe(false);
      await expect
        .poll(async () => (await readDb<Record<string, any>>(`users/${uid}/roles`))?.super)
        .toBe(false);
      await expect(row).not.toContainText('Member');
    } finally {
      await writeDb(`users/${uid}/roles`, rolesBefore);
    }
  });

  test('users: pending uploads referencing the member are named in the delete confirmation', async ({ page }) => {
    const uploadKey = `e2e-pending-upload-${Date.now()}`;
    await writeDb(`userUploads/${uploadKey}`, {
      id: uploadKey,
      status: 'pending',
      uploader: { name: 'Regular User', email: 'user@e2e.local' },
      fileName: 'pending.png',
      fileType: 'image/png',
      fileSize: 68,
      dateAdded: Date.now(),
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/users');

      const table = page.getByTestId('admin-users-table');
      await expect(table.locator('tbody tr')).toHaveCount(5, { timeout: 20000 });
      const row = table.locator('tbody tr').filter({ hasText: 'user@e2e.local' });

      await row.click();
      await page.getByRole('dialog').filter({ hasText: 'Edit User' }).getByRole('button', { name: 'Delete' }).click();
      const dialog = page.getByRole('dialog').filter({ hasText: 'Delete User?' });
      await expect(dialog).toContainText('2 pending uploads reference this member');
      await expect(dialog).toContainText('Pending uploads stay in the queue after deletion.');

      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(row).toBeVisible();
    } finally {
      await deleteDb(`userUploads/${uploadKey}`);
    }
  });

  test('users: Edit opens the editor dialog and Cancel closes it unchanged', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/users');

    const table = page.getByTestId('admin-users-table');
    await expect(table.locator('tbody tr')).toHaveCount(5, { timeout: 20000 });
    const row = table.locator('tbody tr').filter({ hasText: 'user@e2e.local' });

    await row.click();
    const editor = page.getByRole('dialog').filter({ hasText: 'Edit User' });
    await expect(editor).toBeVisible();
    await expect(editor.locator('mat-form-field.admin-upload-input')).toBeVisible();
    await expect(editor.locator('input[name="user-name"]')).toHaveValue('Regular User');
    await expect(
      editor.locator('.user-edit-display-field').filter({ hasText: 'Last Active' }).locator('.user-edit-display-value'),
    ).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
    await expect(
      editor.locator('.user-edit-display-field').filter({ hasText: 'Registered' }).locator('.user-edit-display-value'),
    ).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);

    await editor.getByRole('button', { name: 'Cancel' }).click();
    await expect(editor).toHaveCount(0);
    await expect(row).toBeVisible();
  });

  test('users: Delete asks for confirmation and Cancel keeps the row', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/users');

    const table = page.getByTestId('admin-users-table');
    await expect(table.locator('tbody tr')).toHaveCount(5, { timeout: 20000 });
    const row = table.locator('tbody tr').filter({ hasText: 'user@e2e.local' });

    await row.click();
    await page.getByRole('dialog').filter({ hasText: 'Edit User' }).getByRole('button', { name: 'Delete' }).click();
    const dialog = page.getByRole('dialog').filter({ hasText: 'Delete User?' });
    await expect(dialog).toContainText('Delete User?');
    await expect(dialog).toContainText('Delete Regular User? This cannot be undone.');

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row).toBeVisible();
  });

  test('users: confirming delete removes the sign-in account and the profile', async ({ page }) => {
    const email = `delete-${Date.now()}@e2e.local`;
    const created = await createAuthUser({ email, password: 'E2e-pass-2026', displayName: 'Bot Probe' });
    const uid = created.uid;

    try {
      await writeDb(`users/${uid}`, {
        id: uid,
        name: 'Bot Probe',
        email,
        roles: { user: true, admin: false, super: false },
        dateRegistered: Date.now(),
        dateLastActive: Date.now(),
      });
      await login(page, 'admin');
      await page.goto('/admin/users');
      const table = page.getByTestId('admin-users-table');
      const row = table.locator('tbody tr').filter({ hasText: email });
      await expect(row).toBeVisible({ timeout: 20000 });

      await row.click();
      await page.getByRole('dialog').filter({ hasText: 'Edit User' }).getByRole('button', { name: 'Delete' }).click();
      const dialog = page.getByRole('dialog').filter({ hasText: 'Delete User?' });
      await expect(dialog).toContainText('Delete Bot Probe? This cannot be undone.');
      await dialog.getByRole('button', { name: 'Delete', exact: true }).click();

      await expect(row).toHaveCount(0);
      await expect.poll(async () => readDb(`users/${uid}`)).toBeNull();
      await expect
        .poll(async () =>
          getAuthUser(uid).then(
            () => 'present',
            (err: { code?: string }) => {
              if (err?.code === 'auth/user-not-found') return 'missing';
              throw err;
            },
          ),
        )
        .toBe('missing');
    } finally {
      await deleteAuthUser(uid).catch(() => undefined);
      await deleteDb(`users/${uid}`);
      await deleteDb(`accountEvents/${uid}`);
      await deleteDb(`adminAlerts/account_created_${uid}`);
      await deleteDb(`rateLimits/accountCreatedNotify/${uid}`);
      for (const mail of await findOutboundEmails('account_created')) {
        if ((mail.text ?? '').includes(email)) {
          await deleteDb(`outboundEmails/${mail.key}`);
        }
      }
      const audit = (await readDb<Record<string, any>>('recoveryAudit')) ?? {};
      for (const [id, entry] of Object.entries(audit)) {
        if (entry?.action === 'user_deleted' && entry?.targetEmail === email) {
          await deleteDb(`recoveryAudit/${id}`);
        }
      }
    }
  });

  test('users: search and sort survive navigating away and back', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/users');

    const table = page.getByTestId('admin-users-table');
    await expect(table.locator('tbody tr')).toHaveCount(5, { timeout: 20000 });

    await page.getByTestId('admin-users-filter').fill('Sparse');
    await expect(table.locator('tbody tr')).toHaveCount(1);
    await expect(page).toHaveURL(/[?&]q=Sparse/);

    await page.getByTestId('admin-users-sort').click();
    await page.getByRole('menuitem', { name: 'Name' }).click();
    await expect(page).toHaveURL(/[?&]sort=name/);
    await expect(page.getByTestId('admin-users-sort')).toContainText('Sort: Name');

    await page.getByTestId('admin-nav-link-songs').click();
    await expect(page).toHaveURL(/\/admin\/songs$/);
    await page.goBack();

    await expect(page).toHaveURL(/\/admin\/users\?/);
    await expect(page.getByTestId('admin-users-filter')).toHaveValue('Sparse');
    await expect(page.getByTestId('admin-users-sort')).toContainText('Sort: Name');
    await expect(table.locator('tbody tr')).toHaveCount(1);
  });

  test('calendars: delete dialog names the year and cancel keeps the row', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/calendars');
    const year = new Date().getFullYear().toString();
    const row = page.locator('.admin-table tbody tr').filter({ hasText: year });
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: 'Delete' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(year);
    await expect(dialog).toContainText('Delete Calendar?');

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row).toBeVisible();
  });

  test('calendars: a throwaway calendar is deleted after confirming, and the record is cleaned up', async ({ page }) => {
    const id = 'e2e-cal-1999';
    const year = '1999';
    const original = {
      id,
      year,
      url: 'https://example.test/e2e-1999.pdf',
      path: '',
    };
    await writeDb(`calendars/${id}`, original);

    try {
      await login(page, 'admin');
      await page.goto('/admin/calendars');
      const row = page.locator('.admin-table tbody tr').filter({ hasText: year });
      await expect(row).toBeVisible();

      await row.getByRole('button', { name: 'Delete' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('Delete Calendar?');
      await expect(dialog).toContainText(year);
      await dialog.getByRole('button', { name: 'Delete', exact: true }).click();

      await expect(row).toHaveCount(0);
      await expect.poll(async () => readDb(`calendars/${id}`)).toBeNull();
    } finally {
      await deleteDb(`calendars/${id}`);
    }
  });

  test('calendars: editing a year onto an existing year warns before renaming', async ({ page }) => {
    const id = 'e2e-cal-1998';
    const year = '1998';
    const targetYear = new Date().getFullYear().toString();
    await writeDb(`calendars/${id}`, {
      id,
      year,
      url: 'https://example.test/e2e-1998.pdf',
      path: '',
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/calendars');
      const row = page.locator('.admin-table tbody tr').filter({ hasText: year });
      await expect(row).toBeVisible();

      await row.getByRole('button', { name: `Edit ${year}` }).click();
      await page.getByLabel('Year (e.g. 2026)').fill(targetYear);
      await page.getByRole('button', { name: 'Update' }).click();

      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('Replace Calendar?');
      await expect(dialog).toContainText(targetYear);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);

      await expect.poll(async () => (await readDb<{ year?: string }>(`calendars/${id}`))?.year)
        .toBe(year);
    } finally {
      await deleteDb(`calendars/${id}`);
    }
  });

  test('features: nine grouped toggles with the seeded chat OFF and contacts ON', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/features');

    const ids = ['people', 'contacts', 'calendar', 'songs', 'music', 'videos', 'enablePhotoAlbums', 'expressions', 'chat'];
    for (const id of ids) {
      await expect(page.getByTestId(`feature-toggle-${id}`)).toBeVisible();
    }
    const photoAlbumsToggle = page.getByTestId('feature-toggle-enablePhotoAlbums');
    await expect(photoAlbumsToggle).toBeVisible();
    await expect(photoAlbumsToggle).toContainText('Photo Albums');
    for (const label of ['People', 'Content', 'System']) {
      await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible();
    }
    const contentGroup = page.locator('.feature-group', {
      has: page.getByRole('heading', { name: 'Content', exact: true }),
    });
    await expect(contentGroup.getByTestId('feature-toggle-chat')).toBeVisible();

    await expect(page.getByTestId('feature-toggle-chat').locator('button[role="switch"]')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('feature-toggle-contacts').locator('button[role="switch"]')).toHaveAttribute('aria-checked', 'true');
    // Engine-agnostic stamp check: title-case prefix + digits in the suffix.
    await expect(page.getByTestId('feature-changed-chat')).toHaveText(/^\s*Changed \d{4}-\d{2}-\d{2}-\d{4}\s*$/);
  });

  test('features: the card title carries no oversized subtitle', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/features');
    await expect(page.locator('.admin-card-title', { hasText: 'Feature Flags' })).toBeVisible();
    await expect(page.getByText('Toggle visibility of navigation menu items')).toHaveCount(0);
    await expect(page.getByTestId('admin-recipients')).toHaveCount(0);
    await expect(page.getByText('Alert Routing')).toHaveCount(0);
    await expect(page.getByText('Latest 10, newest first')).toHaveCount(0);
  });

  test('features: warns when the stored promoted route belongs to a disabled flag', async ({ page }) => {
    const before = await readDb('promotedRoute');
    await writeDb('promotedRoute', { route: '/chat', updatedAt: Date.now() });
    try {
      await login(page, 'admin');
      await page.goto('/admin/features');
      await expect(page.locator('.admin-card-title', { hasText: 'Feature Flags' })).toBeVisible();

      const warning = page.getByTestId('promoted-route-warning');
      await expect(warning).toBeVisible();
      await expect(warning).toContainText('Chat is currently off');
      await expect(warning).toContainText('feature-disabled page');
    } finally {
      await writeDb('promotedRoute', before);
    }
  });

  test('features: toggles and promoted-route changes write audit rows', async ({ page }) => {
    const startedAt = Date.now();
    const featureBefore = await readDb('features/music');
    const routeBefore = await readDb('promotedRoute');
    const auditBefore = (await readDb<Record<string, any>>('featureFlagAudit')) ?? {};
    try {
      await login(page, 'admin');
      await page.goto('/admin/features');

      const music = page.getByTestId('feature-toggle-music').locator('button[role="switch"]');
      await music.click();
      await expect(music).toHaveAttribute('aria-checked', 'false');

      await page.getByLabel('Approved Users Landing Page').click();
      await page.getByRole('option', { name: /Chat/ }).click();

      await expect
        .poll(async () => {
          const all = (await readDb<Record<string, any>>('featureFlagAudit')) ?? {};
          const rows = Object.values(all).filter(
            (value) => value?.actorEmail === 'admin@e2e.local' && value?.at >= startedAt,
          );
          return rows.some((value) => value?.flagId === 'music' && value?.field === 'enabled' && value?.from === true && value?.to === false)
            && rows.some((value) => value?.flagId === 'promotedRoute' && value?.field === 'promotedRoute' && value?.to === '/chat');
        }, { timeout: 15000 })
        .toBe(true);
      await expect(page.getByTestId('feature-audit-table')).toBeVisible();
      await expect(
        page.getByTestId('feature-audit-table').locator('tbody tr').first().locator('td[data-label="When"]'),
      ).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
    } finally {
      await writeDb('features/music', featureBefore);
      await writeDb('promotedRoute', routeBefore);
      const after = (await readDb<Record<string, any>>('featureFlagAudit')) ?? {};
      for (const key of Object.keys(after)) {
        if (!(key in auditBefore)) {
          await deleteDb(`featureFlagAudit/${key}`);
        }
      }
    }
  });

  test('recovery: requests render a row or empty state, and close asks before mutating', async ({ page }) => {
    const key = `admin-system-${Date.now()}`;
    const email = `${key}@e2e.local`;
    await writeDb(`recoveryRequests/${key}`, {
      id: key,
      email,
      name: 'Admin System E2E',
      status: 'open',
      createdAt: Date.now(),
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/support');

      const list = page.getByTestId('admin-recovery-list');
      await expect(list).toBeVisible();
      await expect(
        list.locator('.recovery-row').first().or(list.getByText('No requests')),
      ).toBeVisible();

      const row = list.locator('.recovery-row').filter({ hasText: email });
      await expect(row).toBeVisible();

      await row.click();
      const modal = page.getByTestId('support-row-modal');
      await expect(modal).toBeVisible();
      await modal.getByTestId('admin-recovery-close').click();
      const dialog = page.getByRole('dialog').filter({ hasText: 'Mark Request Closed?' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);

      await expect
        .poll(async () => (await readDb<{ status?: string }>(`recoveryRequests/${key}`))?.status)
        .toBe('open');
      await expect(row).toBeVisible();
    } finally {
      await deleteDb(`recoveryRequests/${key}`);
    }
  });

  test('recovery: closing an open request through the dialog marks it closed, then restores the DB', async ({ page }) => {
    const key = `e2e-close-${Date.now()}`;
    const email = `${key}@e2e.local`;
    await writeDb(`recoveryRequests/${key}`, {
      id: key,
      email,
      name: 'Recovery Close E2E',
      status: 'open',
      createdAt: Date.now(),
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/support');

      const row = page
        .getByTestId('admin-recovery-list')
        .locator('.recovery-row')
        .filter({ hasText: email });
      await expect(row).toBeVisible();
      await expect(row.getByTestId('admin-recovery-status')).toHaveText('open');

      await row.click();
      const modal = page.getByTestId('support-row-modal');
      await expect(modal).toBeVisible();
      await modal.getByTestId('admin-recovery-close').click();
      const dialog = page.getByRole('dialog').filter({ hasText: 'Mark Request Closed?' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Yes' }).click();

      // Open is the default filter, so the closed row leaves the queue; the
      // open modal keeps showing the row's new status.
      await expect(modal.locator('.request-status')).toHaveText('closed', {
        timeout: 15000,
      });
      await expect
        .poll(async () => (await readDb<{ status?: string }>(`recoveryRequests/${key}`))?.status)
        .toBe('closed');
      await expect
        .poll(async () => {
          const audit = (await readDb<Record<string, any>>('recoveryAudit')) ?? {};
          return Object.values(audit).filter((entry) => entry?.requestId === key).length;
        }, { timeout: 15000 })
        .toBeGreaterThan(0);
    } finally {
      await deleteDb(`recoveryRequests/${key}`);
      const audit = (await readDb<Record<string, any>>('recoveryAudit')) ?? {};
      for (const [id, entry] of Object.entries(audit)) {
        if (entry?.requestId === key) {
          await deleteDb(`recoveryAudit/${id}`);
        }
      }
    }
  });

  test('support: a seeded pending upload renders as an Upload source row', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/support');

    const list = page.getByTestId('admin-recovery-list');
    await expect(list).toBeVisible();
    const row = list.locator('.upload-row').filter({ hasText: 'pending.png' });
    await expect(row).toBeVisible();
    await expect(row.getByTestId('admin-support-source')).toHaveText('Upload');

    await row.click();
    const modal = page.getByTestId('support-row-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByTestId('admin-upload-review')).toHaveAttribute('href', '/admin/user-uploads');
  });

  test('support: alert recipients can be added and removed from the table', async ({ page }) => {
    const original = await readDb('config/adminAlertRecipients');
    try {
      await login(page, 'admin');
      await page.goto('/admin/support');

      const card = page.getByTestId('alert-recipients');
      await expect(card).toBeVisible();

      const table = page.getByTestId('alert-recipients-table');
      await expect(table).toBeVisible();
      await expect(table.locator('tbody tr')).toHaveCount(1);
      const adminRow = table.locator('.recipient-row').filter({ hasText: 'admin@e2e.local' });
      await expect(adminRow).toBeVisible();
      await expect(adminRow).toHaveAttribute('role', 'button');
      await expect(adminRow.getByRole('button')).toHaveCount(0);
      await expect(page.getByTestId('alert-recipients-empty')).toHaveCount(0);
      const add = page.getByTestId('alert-recipient-add');
      await expect(add).toHaveText('Add Recipient');

      await add.click();
      const addDialog = page.getByRole('dialog').filter({ hasText: 'Add Recipient' });
      await expect(addDialog).toBeVisible();
      const addInput = addDialog.getByTestId('recipient-edit-input');
      await addInput.fill('eric@lecoursville');
      await addDialog.getByRole('button', { name: 'Add Recipient' }).click();
      await expect(addDialog.getByRole('alert')).toContainText('Enter a valid email address.');
      await addInput.fill('eric@lecoursville.com');
      await addDialog.getByRole('button', { name: 'Add Recipient' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(card.getByRole('status')).toHaveText('Saved. New alerts will use this list.');
      const ericRow = table.locator('.recipient-row').filter({ hasText: 'eric@lecoursville.com' });
      await expect(ericRow).toBeVisible();
      await expect
        .poll(async () => {
          const current = await readDb<string[]>('config/adminAlertRecipients');
          return Array.isArray(current) && current.includes('eric@lecoursville.com');
        })
        .toBe(true);

      await ericRow.click();
      const editDialog = page.getByRole('dialog').filter({ hasText: 'Edit Recipient' });
      await expect(editDialog).toBeVisible();
      await expect(editDialog.getByTestId('recipient-edit-input')).toHaveValue('eric@lecoursville.com');
      const confirmDialog = page.getByRole('dialog').filter({ hasText: 'Remove Recipient?' });
      await editDialog.getByRole('button', { name: 'Delete' }).click();
      await expect(confirmDialog).toBeVisible();
      await expect(confirmDialog).toContainText(
        'Remove eric@lecoursville.com from alert recipients? They will stop receiving new-account, recovery, and data-request alerts.',
      );
      await confirmDialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(confirmDialog).toHaveCount(0);
      await expect(editDialog).toBeVisible();
      await expect(ericRow).toBeVisible();
      expect(await readDb<string[]>('config/adminAlertRecipients')).toContain('eric@lecoursville.com');

      await editDialog.getByRole('button', { name: 'Delete' }).click();
      await expect(confirmDialog).toBeVisible();
      await confirmDialog.getByRole('button', { name: 'Remove recipient' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(ericRow).toHaveCount(0);
      await expect
        .poll(async () => {
          const current = await readDb<string[]>('config/adminAlertRecipients');
          return Array.isArray(current) && current.includes('eric@lecoursville.com');
        })
        .toBe(false);

      await adminRow.click();
      await expect(editDialog).toBeVisible();
      await editDialog.getByRole('button', { name: 'Delete' }).click();
      await expect(confirmDialog).toBeVisible();
      await confirmDialog.getByRole('button', { name: 'Remove recipient' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const empty = page.getByTestId('alert-recipients-empty');
      await expect(empty).toBeVisible();
      await expect(empty).toContainText('No one will receive alerts until configured.');
      await expect(empty.locator('mat-icon')).toHaveText('error_outline');
      await expect
        .poll(async () => readDb('config/adminAlertRecipients'))
        .toBeNull();
    } finally {
      await writeDb('config/adminAlertRecipients', original);
    }
  });

  test('calendars at 390px: table becomes cards with no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'admin');
    await page.goto('/admin/calendars');

    const row = page.locator('.admin-table tbody tr').first();
    await expect(row).toBeVisible();
    await expect(page.locator('.admin-table thead')).toBeHidden();
    await expect(row.locator('td[data-label="Year"]')).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
  });

  test('uploads: rows have no action buttons and open a modal with spaced 44px action targets', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/user-uploads');
    await page.getByRole('button', { name: /All \(\d+\)/ }).click();

    const rows = page.locator('.uploads-table tbody tr');
    await expect(rows).toHaveCount(3);
    const approved = rows.filter({ hasText: 'fixture.png' });
    const pending = rows.filter({ hasText: 'pending.png' });
    const rejected = rows.filter({ hasText: 'rejected.png' });
    await expect(approved).toBeVisible();
    await expect(pending).toBeVisible();
    await expect(rejected).toBeVisible();

    await expect(page.locator('.uploads-table tbody button')).toHaveCount(0);

    await pending.click();
    const preview = page.locator('.upload-preview-dialog');
    await expect(preview).toBeVisible();
    await expect(preview.locator('.app-dialog-title')).toContainText('Approve Upload');
    await expect(preview.locator('img[alt="Preview"]')).toBeVisible();
    await expect(preview).toContainText('pending.png');
    await expect(preview).toContainText('Type: image/png');
    await expect(preview).toContainText('Status: Pending');
    await expect(page.locator('.mat-mdc-dialog-surface')).toHaveCSS('transform', 'none');

    const boxes = await preview
      .locator('.preview-actions button')
      .evaluateAll((els) =>
        els.map((el) => {
          const rect = el.getBoundingClientRect();
          return { width: rect.width, height: rect.height, left: rect.left, right: rect.right };
        }),
      );
    expect(boxes).toHaveLength(2);
    for (const box of boxes) {
      expect(box.height).toBe(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    const [first, second] = [...boxes].sort((a, b) => a.left - b.left);
    expect(second.left - first.right).toBeGreaterThanOrEqual(12);

    await preview.getByRole('button', { name: 'Close preview' }).click();
    await expect(preview).toBeHidden();

    await approved.click();
    await expect(preview).toBeVisible();
    const approvedApprove = preview.locator('.preview-approve');
    const approvedReject = preview.locator('.preview-reject');
    await expect(approvedApprove).toBeDisabled();
    await expect(approvedReject).toBeDisabled();
    await expect(approvedApprove).toHaveAttribute('aria-busy', 'false');
    await expect(preview.locator('.upload-action-status')).toHaveText('Already approved');
    await preview.getByRole('button', { name: 'Close preview' }).click();
    await expect(preview).toBeHidden();

    await rejected.click();
    await expect(preview).toBeVisible();
    await expect(preview.locator('.preview-approve')).toBeDisabled();
    await expect(preview.locator('.preview-reject')).toBeDisabled();
    await expect(preview.locator('.upload-action-status')).toHaveText('Already rejected');
    await preview.getByRole('button', { name: 'Close preview' }).click();
    await expect(preview).toBeHidden();
  });

  test('uploads: double-clicking approve creates at most one album and photo', async ({ page }) => {
    const stamp = Date.now();
    const uploadId = `double-approve-${stamp}`;
    const albumTitle = `Double Approve ${stamp}`;
    const sourcePath = `userUploads/e2e/${uploadId}.png`;
    const flagBefore = await readDb('features/enablePhotoAlbums');
    const albumsBefore = (await readDb<Record<string, any>>('photoAlbums')) ?? {};
    const photosBefore = (await readDb<Record<string, any>>('photos')) ?? {};
    await putStorageObject(sourcePath);
    await writeDb(`userUploads/${uploadId}`, {
      id: uploadId,
      url: '',
      path: sourcePath,
      dateAdded: Date.now(),
      eventName: 'E2E Double Approve',
      status: 'pending',
      uploader: { name: 'Regular User', email: 'user@e2e.local' },
      fileName: `${uploadId}.png`,
      fileType: 'image/png',
      fileSize: TINY_PNG.length,
    });
    await writeDb('features/enablePhotoAlbums', { enabled: true, updatedAt: Date.now() });
    try {
      await login(page, 'admin');
      await page.goto('/admin/user-uploads');
      const pending = page.locator('.uploads-table tbody tr').filter({ hasText: `${uploadId}.png` });
      await expect(pending).toBeVisible();
      await pending.click();
      const preview = page.locator('.upload-preview-dialog');
      await expect(preview).toBeVisible();
      await expect(preview.locator('.app-dialog-title')).toContainText('Approve Upload');
      await expect(preview.locator('.album-decision')).toBeVisible();
      await expect(preview.getByRole('heading', { name: 'Add Photo to Album' })).toBeVisible();
      await expect(preview.locator('mat-button-toggle', { hasText: 'Use Existing' })).toBeVisible();
      await preview.getByPlaceholder('Album title').fill(albumTitle);
      const approve = preview.locator('.preview-approve');
      await expect(approve).toBeEnabled();

      await approve.evaluate((el: HTMLButtonElement) => {
        el.click();
        el.click();
      });

      await expect(preview).toBeHidden({ timeout: 15000 });
      await expect
        .poll(async () => (await readDb<{ status?: string }>(`userUploads/${uploadId}`))?.status, {
          timeout: 15000,
        })
        .toBe('approved');

      const albumsAfter = (await readDb<Record<string, any>>('photoAlbums')) ?? {};
      const created = Object.values(albumsAfter).filter((album) => album?.title === albumTitle);
      expect(created).toHaveLength(1);
      const albumId = String(created[0].id);
      const photosAfter = (await readDb<Record<string, any>>('photos')) ?? {};
      const added = Object.entries(photosAfter).filter(
        ([id, photo]) => !(id in photosBefore) && photo?.albumId === albumId,
      );
      expect(added).toHaveLength(1);
    } finally {
      await writeDb('features/enablePhotoAlbums', flagBefore);
      const albumsAfter = (await readDb<Record<string, any>>('photoAlbums')) ?? {};
      for (const [id, album] of Object.entries(albumsAfter)) {
        if (!(id in albumsBefore) && album?.title === albumTitle) {
          await deleteDb(`photoAlbums/${id}`);
        }
      }
      const photosAfter = (await readDb<Record<string, any>>('photos')) ?? {};
      for (const [id, photo] of Object.entries(photosAfter)) {
        if (id in photosBefore) {
          continue;
        }
        const path = (photo as { path?: string })?.path;
        if (typeof path === 'string') {
          await deleteStorageObject(path);
        }
        await deleteDb(`photos/${id}`);
      }
      await deleteDb(`userUploads/${uploadId}`);
      await deleteStorageObject(sourcePath);
    }
  });

  test('uploads at 390px: media rows open a modal whose approve flips the pending row status', async ({ page }) => {
    const originalPending = await readDb('userUploads/upload-pending');
    const flagBefore = await readDb('features/enablePhotoAlbums');
    const photosBefore = (await readDb<Record<string, any>>('photos')) ?? {};
    await putStorageObject('userUploads/e2e/pending.png');
    await writeDb('features/enablePhotoAlbums', { enabled: false, updatedAt: Date.now() });

    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await login(page, 'admin');
      await page.goto('/admin/user-uploads');
      await page.getByRole('button', { name: /All \(\d+\)/ }).click();

      const rows = page.locator('.uploads-table tbody tr');
      await expect(rows).toHaveCount(3);
      await expect(page.locator('.uploads-table thead')).toBeHidden();

      for (const name of ['fixture.png', 'pending.png', 'rejected.png']) {
        await expect(rows.filter({ hasText: name })).toBeVisible();
      }

      const thumbnail = rows.filter({ hasText: 'fixture.png' }).locator('.upload-thumbnail');
      const thumb = await thumbnail.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return { width: rect.width, height: rect.height, radius: getComputedStyle(el).borderRadius };
      });
      expect(thumb.width).toBe(72);
      expect(thumb.height).toBe(72);
      expect(thumb.radius).toBe('0px');

      const overflow = await page.locator('.uploads-body').evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);

      await expect(page.locator('.uploads-table tbody button')).toHaveCount(0);

      const pending = rows.filter({ hasText: 'pending.png' });
      await pending.click();
      const preview = page.locator('.upload-preview-dialog');
      await expect(preview).toBeVisible();
      await expect(page.locator('.mat-mdc-dialog-surface')).toHaveCSS('transform', 'none');
      for (const label of ['Approve', 'Reject']) {
        const action = preview.getByRole('button', { name: label, exact: true });
        await expect(action).toBeVisible();
        const box = await action.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }

      await preview.locator('.preview-approve').click();
      await expect(preview).toBeHidden();
      await expect(pending.locator('.upload-status')).toHaveText('Approved', { timeout: 15000 });
      await expect
        .poll(async () => (await readDb<{ status?: string }>('userUploads/upload-pending'))?.status)
        .toBe('approved');
    } finally {
      await writeDb('userUploads/upload-pending', originalPending);
      await writeDb('features/enablePhotoAlbums', flagBefore);
      const photosAfter = (await readDb<Record<string, any>>('photos')) ?? {};
      for (const [id, photo] of Object.entries(photosAfter)) {
        if (id in photosBefore) {
          continue;
        }
        const path = (photo as { path?: string })?.path;
        if (typeof path === 'string') {
          await deleteStorageObject(path);
        }
        await deleteDb(`photos/${id}`);
      }
      await deleteStorageObject('userUploads/e2e/pending.png');
    }
  });
});
