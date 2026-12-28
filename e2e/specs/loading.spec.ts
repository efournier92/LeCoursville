import { test, expect, Page } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { readDb, writeDb, deleteDb } from '../helpers/admin-db';
import { failNextRtdbQuery } from '../helpers/rtdb-errors';
import type { Locator } from '@playwright/test';

// Per-route content selectors come straight from each component template.
// Chat is seeded OFF: /chat redirects to /feature-disabled (flag untouched).
const ROUTES: { route: string; url?: RegExp; content: (page: Page) => Locator }[] = [
  { route: '/contacts', content: (p) => p.locator('.contacts-grid') },
  { route: '/calendar', content: (p) => p.locator('app-calendar-view.calendar-view-component') },
  { route: '/expressions', content: (p) => p.locator('.expression-card-wrapper').first() },
  { route: '/photos', content: (p) => p.locator('.album-tile-title', { hasText: 'E2E Album One' }) },
  { route: '/people', content: (p) => p.locator('.family-group').first() },
  { route: '/media/explorer', content: (p) => p.locator('.media-list-item', { hasText: 'E2E Doc' }) },
  { route: '/media/audio', content: (p) => p.locator('.media-list-item', { hasText: 'E2E Audio' }) },
  { route: '/media/video', content: (p) => p.locator('.media-list-item', { hasText: 'E2E Video' }) },
  { route: '/upload', content: (p) => p.getByRole('heading', { name: 'Upload Files' }) },
  {
    route: '/chat',
    url: /\/feature-disabled/,
    content: (p) => p.locator('.disabled-card').getByText('Feature Disabled'),
  },
];

// Admin routes use the same ready-state rule under the admin shell. Each
// locator exists only after that page's data state resolves.
const ADMIN_ROUTES: { route: string; content: (page: Page) => Locator }[] = [
  { route: '/admin/users', content: (p) => p.locator('[data-testid="admin-users-table"]') },
  { route: '/admin/families', content: (p) => p.locator('.admin-table').first() },
  { route: '/admin/people', content: (p) => p.getByTestId('admin-people-table') },
  { route: '/admin/calendars', content: (p) => p.locator('.admin-table').first() },
  { route: '/admin/video', content: (p) => p.getByTestId('admin-video-open-form') },
  { route: '/admin/photos', content: (p) => p.locator('.admin-album-card').first() },
  { route: '/admin/user-uploads', content: (p) => p.getByText('pending.png').first() },
  { route: '/admin/support', content: (p) => p.getByTestId('admin-data-requests-list') },
  { route: '/admin/features', content: (p) => p.locator('mat-slide-toggle').first() },
  { route: '/admin/analytics', content: (p) => p.getByTestId('admin-analytics-totals') },
  { route: '/admin/family-trees', content: (p) => p.getByTestId('archive-row-archive-1') },
];

test.describe('loading contract', () => {
  test.afterEach(async ({ collector }) => {
    collector.assertClean();
  });

  test('every non-admin route renders content, never a blank body', async ({ page }) => {
    await login(page, 'admin');
    for (const { route, url, content } of ROUTES) {
      await page.goto(route);
      // Toolbar is app chrome: it must paint within 1s of the load event.
      await expect(page.locator('mat-toolbar')).toBeVisible({ timeout: 1000 });
      if (url) {
        await expect(page).toHaveURL(url);
      }
      await expect(content(page)).toBeVisible();
    }
  });

  test('skeleton resolves under reload stress', async ({ page }) => {
    test.setTimeout(600_000);
    await login(page, 'admin');
    for (const { route, url, content } of ROUTES) {
      await page.goto(route);
      await page.reload();
      if (url) {
        // 120s stress-wait matching the content wait: the guard valve is 180s, so a stalled stream still redirects.
        await expect(page).toHaveURL(url, { timeout: 120_000 });
      }
      // 120s stress-wait, not a retry: a saturated full-suite browser can stall a route well past 30s.
      await expect(content(page)).toBeVisible({ timeout: 120_000 });
    }
  });

  test('empty dataset shows empty-state, not skeleton', async ({ page }) => {
    // Contacts (people-derived) and albums are global RTDB nodes, not per-user,
    // so a sparse login alone cannot see an empty page: the empty dataset is
    // induced by nulling the global nodes and restored in finally (workers=1,
    // so no concurrent spec can observe the gap).
    const people = await readDb('people');
    const albums = await readDb('photoAlbums');
    try {
      await login(page, 'sparse');
      // Warm both routes with data first: contacts skips the service's empty
      // seed replay, so a cold route into an empty dataset stays on skeleton
      // by design. A warm stream re-emits [] and flips to the empty-state.
      await page.goto('/contacts');
      await expect(page.locator('.contacts-grid')).toBeVisible();
      await deleteDb('people');
      await expect(page.getByText("We couldn't find any contacts.")).toBeVisible();
      await expect(page.locator('.contacts-skeleton-grid')).toHaveCount(0);

      await page.goto('/photos');
      await expect(page.locator('.album-tile-title', { hasText: 'E2E Album One' })).toBeVisible();
      await deleteDb('photoAlbums');
      await expect(page.getByText('No Albums Yet.')).toBeVisible();
      await expect(page.getByTestId('albums-skeleton')).toHaveCount(0);
    } finally {
      await writeDb('people', people);
      await writeDb('photoAlbums', albums);
    }
  });

  test('empty admin collections show an empty state, never a skeleton', async ({ page }) => {
    // Admin-media and admin-analytics have no collection to empty; every other
    // audited admin surface is exercised here. Each global node is restored.
    const cases = [
      { path: 'calendars', route: '/admin/calendars', empty: 'app-no-results-message' },
      { path: 'songs', route: '/admin/songs', empty: '[data-testid="admin-songs-empty"]' },
      { path: 'photoAlbums', route: '/admin/photos', empty: 'app-no-results-message' },
      { path: 'families', route: '/admin/families', empty: 'app-no-results-message' },
      { path: 'userUploads', route: '/admin/user-uploads', empty: 'app-no-results-message' },
      { path: 'familyTrees', route: '/admin/family-trees', empty: '[data-testid="archive-empty"]' },
      { path: 'people', route: '/admin/people', empty: 'app-no-results-message' },
    ];
    const saved: Record<string, unknown> = {};
    for (const item of cases) {
      saved[item.path] = await readDb(item.path);
    }
    try {
      await login(page, 'admin');
      for (const item of cases) {
        await deleteDb(item.path);
        await page.goto(item.route);
        await expect(page.locator(item.empty).first()).toBeVisible({ timeout: 45_000 });
        await expect(page.locator('.admin-skeleton-rows:visible')).toHaveCount(0);
      }
    } finally {
      for (const item of cases) {
        await writeDb(item.path, saved[item.path]);
      }
    }
  });

  test('admin people import renders the upload area', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/people');
    await page.getByTestId('people-view-import').click();
    await expect(page.locator('.import-card .upload-area')).toBeVisible();
    await expect(page.locator('.admin-skeleton-rows:visible')).toHaveCount(0);
  });

  test('retry after a load error recovers the collection', async ({ page }) => {
    await login(page, 'admin');
    await failNextRtdbQuery(page, '/songs');
    await page.goto('/admin/songs');
    const error = page.locator('app-load-error');
    await expect(error).toBeVisible();
    await expect(page.locator('.admin-skeleton-rows:visible')).toHaveCount(0);

    await error.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('[data-testid="admin-songs-table"]')).toBeVisible();
    await expect(error).toHaveCount(0);
  });

  test('top-nav never blank', async ({ page }) => {
    await page.goto('/signin');
    await expect(page.locator('mat-toolbar')).toBeVisible({ timeout: 1000 });
    await expect(page.locator('mat-toolbar').getByTestId('theme-toggle')).toBeVisible();
    await login(page, 'admin');
    await expect(page.locator('#lecoursville-navbar-links')).toBeVisible();
  });

  test('every admin route renders content, never a blank body', async ({ page }) => {
    await login(page, 'admin');
    for (const { route, content } of ADMIN_ROUTES) {
      await page.goto(route);
      // The admin shell must paint within 1s of the load event: no unbounded spinner.
      await expect(page.locator('.admin-content')).toBeVisible({ timeout: 1000 });
      await expect(page.locator('app-page-toolbar').first()).toBeVisible();
      await expect(content(page)).toBeVisible();
      await expect(page.locator('app-load-error:visible')).toHaveCount(0);
    }
  });

  test('admin skeleton resolves under reload stress', async ({ page }) => {
    test.setTimeout(600_000);
    await login(page, 'admin');
    for (const { route, content } of ADMIN_ROUTES) {
      await page.goto(route);
      await page.reload();
      // 120s stress-wait, not a retry: a saturated full-suite browser can stall a route well past 30s.
      await expect(content(page)).toBeVisible({ timeout: 120_000 });
      await expect(page.locator('.admin-skeleton-rows:visible')).toHaveCount(0);
    }
  });
});
