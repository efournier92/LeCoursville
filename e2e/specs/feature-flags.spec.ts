import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { logout } from '../helpers/auth';
import { E2E_USERS } from '../helpers/auth';
import { setFeatureFlag } from '../helpers/flags';
import { readDb, writeDb } from '../helpers/admin-db';

/** Finds the seeded user UID by scanning the users tree for its email. */
async function findUserUid(email: string): Promise<string> {
  const users = (await readDb<Record<string, { email?: string }>>('users')) ?? {};
  const found = Object.entries(users).find(([, u]) => u?.email === email);
  if (!found) {
    throw new Error(`seed user ${email} not found`);
  }
  return found[0];
}

test.describe('feature flags', () => {
  // Chat is seeded OFF; the mutation test turns it ON, so restore through the
  // Admin SDK regardless of the page state the test ended in.
  test.afterEach(async () => {
    await writeDb('features/chat/enabled', false);
    await writeDb('features/songs/enabled', true);
    await writeDb('features/googleSignIn/enabled', true);
  });

  test('disabled feature: /chat redirects to the feature-disabled page', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/chat');
    await expect(page).toHaveURL(/\/feature-disabled/);
    // mat-card-title is not a heading role; assert the card title text.
    await expect(page.locator('.disabled-card').getByText('Feature Disabled')).toBeVisible();
    await expect(page.getByText(/feature is currently disabled/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Go Home' })).toBeVisible();

    // The flag page uses the app's surface card, not Material's tinted default.
    const card = page.locator('.disabled-card');
    await expect(card).toHaveClass(/surface-card/);
    const surfaces = await card.evaluate(el => {
      const probe = document.createElement('div');
      probe.style.background = 'var(--color-surface)';
      document.body.appendChild(probe);
      const token = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return { card: getComputedStyle(el).backgroundColor, token };
    });
    expect(surfaces.card).toBe(surfaces.token);
    await expect(card).toHaveCSS('border-radius', '16px');
  });

  test('enabled features render their pages', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/contacts');
    await expect(page.locator('.page-toolbar-title', { hasText: 'Contacts' })).toBeVisible();
    await page.goto('/calendar');
    await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();
    // enablePhotoAlbums is seeded true: /photos renders the album grid.
    await page.goto('/photos');
    await expect(page.getByText('E2E Album One')).toBeVisible();
  });

  test('mutation: admin toggles chat ON and the chat page renders', async ({ page }) => {
    await login(page, 'admin');
    await setFeatureFlag(page, 'chat', true);
    await page.goto('/chat');
    await expect(page.getByRole('button', { name: 'New Message' }).first()).toBeVisible();
  });

  test('googleSignIn flag hides the Google sign-in button on the login page', async ({ page }) => {
    // Seeded ON: the login page shows the Google button.
    await page.goto('/signin');
    await expect(page.getByTestId('auth-google')).toBeVisible();
    await expect(page.locator('.auth-divider')).toBeVisible();

    await login(page, 'admin');
    try {
      await setFeatureFlag(page, 'googleSignIn', false);
      expect(await readDb('features/googleSignIn/enabled')).toBe(false);

      await page.goto('/account');
      await logout(page);
      await expect(page.getByTestId('auth-google')).toHaveCount(0);
      await expect(page.locator('.auth-divider')).toHaveCount(0);
      await expect(page.getByTestId('auth-email')).toBeVisible();
    } finally {
      await writeDb('features/googleSignIn/enabled', true);
    }

    await page.goto('/signin');
    await expect(page.getByTestId('auth-google')).toBeVisible();
    await expect(page.locator('.auth-divider')).toBeVisible();
  });

  test('the Features page shows a Songs row and toggling it persists', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/features');
    await expect(page.getByTestId('features-loading')).toHaveCount(0);

    const toggle = page.getByTestId('feature-toggle-songs');
    await expect(toggle).toBeVisible();
    await expect(toggle).toContainText('Songs');

    await setFeatureFlag(page, 'songs', false);
    expect(await readDb('features/songs/enabled')).toBe(false);

    await setFeatureFlag(page, 'songs', true);
    expect(await readDb('features/songs/enabled')).toBe(true);
  });

  test('Features offers approved and pending landing selects; pending shows only pending-visible routes', async ({ page }) => {
    const before = await readDb('promotedRoutePending');
    try {
      await login(page, 'admin');
      await page.goto('/admin/features');
      await expect(page.getByLabel('Approved Users Landing Page')).toBeVisible();
      const pending = page.getByLabel('Pending Users Landing Page');
      await expect(pending).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Approved Users' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Pending Users' })).toBeVisible();
      await expect(page.getByText('Landing Page', { exact: true })).toHaveCount(2);
      await expect(page.getByText('Pending users are signed in but cannot view PII')).toBeVisible();

      await pending.click();
      await expect
        .poll(async () =>
          (await page.getByRole('option').allTextContents())
            .map(text => text.trim())
            .filter(text => !text.startsWith('--')),
        )
        .toEqual([
          'Photos (/photos)',
          'Videos (/media/video)',
          'Audio (/media/audio)',
          'Account (/account)',
        ]);
      for (const label of ['People', 'Calendar', 'Expressions', 'Upload']) {
        await expect(page.getByRole('option', { name: new RegExp(`^${label} \\(`) })).toHaveCount(0);
      }
      await page.getByRole('option', { name: /Audio \(\/media\/audio\)/ }).click();
      await expect
        .poll(async () => (await readDb<{ route?: string }>('promotedRoutePending'))?.route)
        .toBe('/media/audio');
    } finally {
      await writeDb('promotedRoutePending', before);
    }
  });

  test('a favorite feature overrides the promoted route until cleared or disabled', async ({ page }) => {
    const uid = await findUserUid(E2E_USERS.user.email);
    const routeBefore = await readDb('promotedRoute');
    const favoriteBefore = await readDb(`users/${uid}/prefs/favoriteFeature`);
    try {
      await writeDb('promotedRoute', { route: '/photos', updatedAt: Date.now() });
      await writeDb(`users/${uid}/prefs/favoriteFeature`, '/calendar');

      await login(page, 'user');
      await expect(page).toHaveURL('/calendar');

      // Clear through the Account UI, then the reloaded sign-in route uses the promoted route.
      await page.goto('/account');
      const select = page.getByTestId('account-favorite-feature');
      await select.click();
      await page.getByRole('option', { name: '(Default)', exact: true }).click();
      await expect
        .poll(async () => await readDb(`users/${uid}/prefs/favoriteFeature`))
        .toBeNull();

      await page.goto('/signin');
      await expect(page).toHaveURL('/photos');

      // A stale favorite pointing at a disabled feature is ignored.
      await writeDb(`users/${uid}/prefs/favoriteFeature`, '/chat');
      await page.goto('/signin');
      await expect(page).toHaveURL('/photos');
    } finally {
      await writeDb('promotedRoute', routeBefore);
      await writeDb(`users/${uid}/prefs/favoriteFeature`, favoriteBefore);
    }
  });

  test('an off-allowlist pending route warns on the Features page', async ({ page }) => {
    const before = await readDb('promotedRoutePending');
    await writeDb('promotedRoutePending', { route: '/calendar', updatedAt: Date.now() });
    try {
      await login(page, 'admin');
      await page.goto('/admin/features');
      const warning = page.getByTestId('pending-route-warning');
      await expect(warning).toBeVisible();
      await expect(warning).toContainText('not an allowed pending landing page');
    } finally {
      await writeDb('promotedRoutePending', before);
    }
  });

  test('layout: every toggle right edge aligns to one shared column', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/features');
    await expect(page.getByTestId('features-loading')).toHaveCount(0);
    const toggles = page.locator('[data-testid^="feature-toggle-"]');
    await expect(toggles.first()).toBeVisible();
    const boxes = (await toggles.evaluateAll(els =>
      els.map(el => Math.round((el as HTMLElement).getBoundingClientRect().right)),
    )).filter(right => right > 0);
    expect(boxes.length).toBeGreaterThan(1);
    const maxRight = Math.max(...boxes);
    for (const right of boxes) {
      expect(maxRight - right).toBeLessThanOrEqual(2);
    }
  });

  test('layout: Changed tag is a muted line under the route, Title Case', async ({ page }) => {
    await login(page, 'admin');
    // Toggle through the real UI so updatedAt lands and the tag renders.
    await setFeatureFlag(page, 'chat', true);
    const tag = page.getByTestId('feature-changed-chat');
    await expect(tag).toBeVisible();
    // Full label form: "Changed" + the canonical admin timestamp.
    await expect(tag).toHaveText(/^\s*Changed \d{4}-\d{2}-\d{2}-\d{4}\s*$/);
    const geometry = await page.getByTestId('feature-toggle-chat').evaluate((toggleEl) => {
      const row = toggleEl.closest('.feature-row') as HTMLElement;
      const tagEl = row.querySelector('[data-testid="feature-changed-chat"]') as HTMLElement;
      const copy = row.querySelector('.feature-copy') as HTMLElement;
      const route = row.querySelector('.feature-route') as HTMLElement;
      const rect = (el: Element) => el.getBoundingClientRect();
      return {
        tagLeft: Math.round(rect(tagEl).left),
        copyLeft: Math.round(rect(copy).left),
        tagTop: Math.round(rect(tagEl).top),
        routeBottom: Math.round(rect(route).bottom),
        tagRight: Math.round(rect(tagEl).right),
        toggleLeft: Math.round(rect(toggleEl).left),
      };
    });
    // The tag shares the copy column's left edge and sits below the route,
    // clear of the toggle's right-aligned control column.
    expect(Math.abs(geometry.tagLeft - geometry.copyLeft)).toBeLessThanOrEqual(1);
    expect(geometry.tagTop).toBeGreaterThanOrEqual(geometry.routeBottom - 1);
    expect(geometry.tagRight).toBeLessThan(geometry.toggleLeft);
  });
});

test.describe('photo-albums flag and the photos-legacy fallback', () => {
  test.afterEach(async () => {
    await writeDb('features/enablePhotoAlbums/enabled', true);
  });

  test('flag off keeps the Photos page and its admin album manager available', async ({ page }) => {
    await writeDb('features/enablePhotoAlbums/enabled', false);
    await login(page, 'admin');
    await page.goto('/admin/photos');
    await expect(page.locator('app-admin-photo-albums')).toBeVisible();
    await expect(page.getByText('E2E Album One')).toBeVisible();
    await expect(page.getByTestId('admin-nav-link-photos')).toBeVisible();
    // The retired Contacts entry stays gone.
    await expect(page.getByTestId('admin-nav-link-contacts')).toHaveCount(0);
  });

  test('flag off renders photos-legacy with its admin edit controls; album view is read-only', async ({ page }) => {
    await writeDb('features/enablePhotoAlbums/enabled', false);
    await login(page, 'admin');
    await page.goto('/photos');
    // Decision 3 exception made visible: the legacy fallback still routes and
    // still shows its role-gated Add Photos control for admins.
    await expect(page.locator('app-photos-legacy')).toBeVisible();
    await expect(page.locator('.photo-card').first()).toBeVisible();
    const photoGap = await page.locator('app-photos-legacy').evaluate((el) => {
      const toolbar = el.querySelector('.page-toolbar')!;
      const card = el.querySelector('.photo-card')!;
      return Math.round(card.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom);
    });
    expect(photoGap).toBe(20);
    await expect(page.locator('.photos-upload-button')).toBeVisible();

    // A member sees the legacy view without the admin controls.
    // The legacy view has no navbar chrome; go to the landing page (navbar
    // present) and then the Account page, the only home of Sign out.
    await page.goto('/signin');
    await page.getByRole('link', { name: 'Account' }).click();
    await logout(page);
    await login(page, 'user');
    await page.goto('/photos');
    await expect(page.locator('app-photos-legacy')).toBeVisible();
    await expect(page.locator('.photos-upload-button')).toHaveCount(0);
  });

  test('flag on renders the read-only album grid', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/photos');
    await expect(page.locator('app-photo-albums')).toBeVisible();
    await expect(page.locator('app-photos-legacy')).toHaveCount(0);
  });
});
