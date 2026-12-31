import { test, expect } from '../helpers/fixture';
import { E2E_USERS, login } from '../helpers/auth';
import { uidForEmail } from '../helpers/rules';

const ADMIN_UID = () => uidForEmail(E2E_USERS.admin.email);
const USER_UID = () => uidForEmail(E2E_USERS.user.email);

test.describe('admin user activity', () => {
  test.use({ timezoneId: 'UTC' });
  test.afterEach(async ({ collector }) => collector.assertClean());

  test('super deep link in UTC shows sign-in details', async ({ page }) => {
    const uid = await ADMIN_UID();
    await login(page, 'admin');
    await page.goto(`/admin/analytics?uid=${uid}&date=2026-12-20`);

    await expect(page.getByTestId('admin-user-activity-day')).toHaveText('2026-12-20');
    const row = page.getByTestId('admin-user-activity-event');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('2026-12-20-1000');
    await expect(row).toContainText('Signed in');
    await expect(row).toContainText('sign_in');
    await expect(row).toContainText('Provider: password');
    await expect(row).toContainText('IP: 203.0.113.10');
    await expect(row).toContainText('User agent: E2E Agent/1.0');
  });

  test('day change updates the URL and Back restores the prior day', async ({ page }) => {
    const uid = await USER_UID();
    await login(page, 'admin');
    await page.goto(`/admin/analytics?uid=${uid}&date=2026-12-20`);

    await expect(page.getByTestId('admin-user-activity-day')).toHaveText('2026-12-20');
    await expect(page.getByTestId('admin-user-activity-events')).toContainText(
      'Approved upload: sunset.jpg',
    );

    await page.getByTestId('admin-user-activity-date').fill('2026-12-21');
    await expect(page).toHaveURL(/date=2026-12-21/);
    const events = page.getByTestId('admin-user-activity-events');
    await expect(events).toContainText('Created a data request');
    await expect(events).toContainText('Uploaded media: clip.mp4');

    await page.goBack();
    await expect(page).toHaveURL(/date=2026-12-20/);
    await expect(page.getByTestId('admin-user-activity-day')).toHaveText('2026-12-20');
    await expect(page.getByTestId('admin-user-activity-events')).toContainText(
      'Approved upload: sunset.jpg',
    );
    await expect(page.getByTestId('admin-user-activity-events')).not.toContainText(
      'Created a data request',
    );
  });

  test('empty day shows the empty state and zero rows', async ({ page }) => {
    const uid = await ADMIN_UID();
    await login(page, 'admin');
    await page.goto(`/admin/analytics?uid=${uid}&date=2026-12-22`);

    const empty = page.getByTestId('admin-user-activity-empty');
    await expect(empty).toBeVisible();
    await expect(empty).toContainText('No activity for this user on this day.');
    await expect(page.getByTestId('admin-user-activity-event')).toHaveCount(0);
  });

  test('loading state is visible until the callable responds', async ({ page }) => {
    const uid = await USER_UID();
    await login(page, 'admin');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    // minimalist: hold the real callable instead of mocking its payload; release to real response.
    await page.route('**/adminUserActivity', async (route) => {
      await gate;
      await route.continue();
    });

    await page.goto(`/admin/analytics?uid=${uid}&date=2026-12-20`);
    await expect(page.getByTestId('admin-user-activity-loading')).toBeVisible();
    await expect(page.getByTestId('admin-user-activity-events')).toHaveCount(0);

    release();
    await expect(page.getByTestId('admin-user-activity-events')).toContainText(
      'Approved upload: sunset.jpg',
    );
    await expect(page.getByTestId('admin-user-activity-loading')).toHaveCount(0);
  });

  for (const who of ['staff', 'user'] as const) {
    test(`${who} cannot reach the activity UI`, async ({ page }) => {
      const uid = await ADMIN_UID();
      await login(page, who);
      await page.goto(`/admin/analytics?uid=${uid}&date=2026-12-20`);
      await expect(page).not.toHaveURL(/\/admin/);
      await expect(page.getByTestId('admin-user-activity')).toHaveCount(0);
    });
  }
});

test.describe('admin user activity timezone edge', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test.afterEach(async ({ collector }) => collector.assertClean());

  test('local day includes the UTC-adjacent upload and excludes it from the next day', async ({ page }) => {
    const uid = await USER_UID();
    await login(page, 'admin');

    await page.goto(`/admin/analytics?uid=${uid}&date=2026-12-20`);
    const dec20 = page.getByTestId('admin-user-activity-events');
    await expect(dec20).toContainText('Approved upload: sunset.jpg');
    await expect(dec20).toContainText('Uploaded media: clip.mp4');

    await page.goto(`/admin/analytics?uid=${uid}&date=2026-12-21`);
    const dec21 = page.getByTestId('admin-user-activity-events');
    await expect(dec21).toContainText('Created a data request');
    await expect(dec21).not.toContainText('Uploaded media: clip.mp4');
  });
});
