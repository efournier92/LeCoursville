import { test, expect } from '../helpers/fixture';
import { login, E2E_USERS } from '../helpers/auth';
import { setFeatureFlag } from '../helpers/flags';
import { readDb, writeDb, deleteDb } from '../helpers/admin-db';
import { expectNoHorizontalOverflow } from '../helpers/overflow';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE_VERSION = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')).version;

test.afterEach(async ({ collector }) => collector.assertClean());

test.describe('admin', () => {
  test('top bars and filter bar do not overflow at 900px and 768px', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    try {
      for (const width of [900, 768]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/admin/users');
        await expectNoHorizontalOverflow(page.locator('app-page-toolbar .page-toolbar'));
        await expectNoHorizontalOverflow(page.locator('.admin-filter-bar'));
        await expectNoHorizontalOverflow(page.locator('mat-toolbar'));
      }
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('admin shell leaves clearance below the last card on every page', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/features');
    const content = page.locator('#admin-content');
    await expect(content).toHaveCSS('padding-bottom', '24px');

    const gap = await content.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      const lastCard = document.querySelector('.admin-page > mat-card:last-of-type') as HTMLElement;
      const innerBottom = el.getBoundingClientRect().bottom;
      return Math.round(innerBottom - lastCard.getBoundingClientRect().bottom);
    });
    expect(gap).toBeGreaterThanOrEqual(23);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(content).toHaveCSS('padding-bottom', '24px');
  });

  test('super admin sees no Admin link in the toolbar on desktop or mobile', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar');
    const navbar = page.locator('#lecoursville-navbar-links');
    await expect(navbar).toBeVisible();
    await expect(page.getByTestId('nav-admin-link')).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.menu-icon-container').click();
    await expect(page.getByRole('menuitem', { name: 'People' })).toBeVisible();
    await expect(page.getByTestId('nav-admin-link')).toHaveCount(0);
  });

  test('clicking the logo as a super admin lands on /admin/support', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar');
    const logo = page.locator('.toolbar-logo');
    await expect(logo).toHaveAttribute('aria-label', 'Admin');
    await logo.click();
    await expect(page).toHaveURL(/\/admin\/support$/);
  });

  test('clicking the logo from a stale admin URL lands on /admin/support', async ({ page }) => {
    await login(page, 'admin');
    for (const path of ['/administrator', '/admin/unknown']) {
      await page.goto(path);
      const logo = page.locator('.toolbar-logo');
      await expect(logo).toBeVisible();
      await logo.click();
      await expect(page).toHaveURL(/\/admin\/support$/);
      await expect(page).not.toHaveURL(/\/calendar$/);
    }
  });

  test('clicking the logo as a staff admin lands on the promoted route', async ({ page }) => {
    await login(page, 'staff');
    await page.goto('/people');
    const logo = page.locator('.toolbar-logo');
    await expect(logo).toHaveAttribute('aria-label', 'Home');
    await logo.click();
    await expect(page).toHaveURL(/\/calendar$/);
  });

  test('the logo is keyboard focusable and activates with Enter', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar');
    const logo = page.locator('.toolbar-logo');
    await logo.focus();
    await expect(logo).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/admin\/support$/);
  });

  test('staff admin does not see the Admin link in the navbar', async ({ page }) => {
    await login(page, 'staff');
    await page.goto('/calendar');
    const navbar = page.locator('#lecoursville-navbar-links');
    await expect(navbar).toBeVisible();
    await expect(navbar.getByTestId('nav-admin-link')).toHaveCount(0);
  });

  test('user edit: a role change prompts for confirmation, and cancel writes nothing', async ({ page }) => {
    const users = (await readDb<Record<string, any>>('users')) ?? {};
    const entry = Object.entries(users).find(([, user]) => user?.email === 'user@e2e.local');
    expect(entry).toBeTruthy();
    const uid = entry![0];

    await login(page, 'admin');
    await page.goto('/admin/users');
    const table = page.getByTestId('admin-users-table');
    await expect(table.locator('tbody tr')).toHaveCount(5, { timeout: 20000 });
    const row = table.locator('tbody tr').filter({ hasText: 'user@e2e.local' });
    await expect(row).toBeVisible();
    const before = await readDb(`users/${uid}`);

    try {
      await expect(row).toHaveAttribute('role', 'button');
      await expect(row).toHaveAttribute('aria-label', 'Edit Regular User');
      await row.click();
      const editor = page.getByRole('dialog').filter({ hasText: 'Edit User' });
      await expect(editor).toBeVisible();
      await editor.getByRole('switch', { name: 'Content Admin', exact: true }).click();
      await editor.getByRole('button', { name: 'Save' }).click();
      const dialog = page.getByRole('dialog').filter({ hasText: 'Change Access?' });
      await expect(dialog).toContainText('Give Regular User content admin access?');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);

      expect(await readDb(`users/${uid}`)).toEqual(before);
      await editor.getByRole('button', { name: 'Cancel' }).click();
    } finally {
      await writeDb(`users/${uid}`, before);
    }
  });

  test('super admin sees the full grouped admin nav', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin');
    const nav = page.getByTestId('admin-nav');
    await expect(nav).toBeVisible();
    const links = [
      { name: 'Support', path: '/admin/support' },
      { name: 'Users', path: '/admin/users' },
      { name: 'Analytics', path: '/admin/analytics' },
      { name: 'Features', path: '/admin/features' },
      { name: 'People', path: '/admin/people' },
      { name: 'Families', path: '/admin/families' },
      { name: 'Calendars', path: '/admin/calendars' },
      { name: 'Photos', path: '/admin/photos' },
      { name: 'Video', path: '/admin/video' },
      { name: 'Audio', path: '/admin/audio' },
      { name: 'Expressions', path: '/admin/expressions' },
      { name: 'Songs', path: '/admin/songs' },
      { name: 'Family Trees', path: '/admin/family-trees' },
      { name: 'User Uploads', path: '/admin/user-uploads' },
    ];
    const navItems = nav.locator('[data-testid^="admin-nav-link-"]');
    await expect(navItems).toHaveCount(links.length);
    for (const { name, path } of links) {
      const link = nav.getByRole('link', { name, exact: true });
      await expect(link).toBeVisible();
      await link.click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.locator('app-page-toolbar').first()).toBeVisible();
    }
  });

  test('legacy recovery and data-request URLs redirect to Support', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/recovery');
    await expect(page).toHaveURL(/\/admin\/support$/);
    await page.goto('/admin/data-requests');
    await expect(page).toHaveURL(/\/admin\/support$/);
    await expect(page.getByText('Request Queue', { exact: true })).toBeVisible();
  });

  test('the retired admin Contacts route and nav item are gone', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin');
    const nav = page.getByTestId('admin-nav');
    await expect(nav).toHaveAttribute('aria-busy', 'false');
    await expect(nav.getByTestId('admin-nav-link-contacts')).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Contacts', exact: true })).toHaveCount(0);

    await page.goto('/admin/contacts');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await expect(page.getByTestId('admin-nav')).toHaveCount(0);
  });

  test('the sidebar brand is not a page heading; admin pages keep their h1', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/songs');
    await expect(page.getByTestId('admin-songs-table')).toBeVisible();
    // The routed page owns the only h1; the sidebar wordmark is a styled label
    // inside its home link.
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Songs');
    const brand = page.locator('.sidebar-header .sidebar-brand');
    await expect(brand).toHaveText('Admin');
    await expect(brand).toHaveJSProperty('tagName', 'DIV');
    await expect(page.getByRole('heading', { name: 'Admin', exact: true })).toHaveCount(0);
    await expect(page.locator('.sidebar-header .logo-link')).toHaveAttribute('href', '/admin');
  });

  test('admin nav badges count pending uploads and actionable support items', async ({ page }) => {
    const uploadKey = `badge-upload-${Date.now()}`;
    const pendingRecoveryKey = `badge-recovery-pending-${Date.now()}`;
    const isApproved = (user: any) =>
      user?.roles?.user === true || user?.roles?.admin === true || user?.roles?.super === true;
    const actionableSupport = (
      recovery: Record<string, any>,
      data: Record<string, any>,
      users: Record<string, any>,
      uploads: Record<string, any>,
    ) =>
      Object.values(recovery).filter(row =>
        ['open', 'pending'].includes((row?.status ?? '').toLowerCase())).length
      + Object.values(data).filter(row => row?.status === 'open').length
      + Object.values(users).filter(user => !isApproved(user)).length
      + Object.values(uploads).filter(row => row?.status === 'pending').length;

    const recoveryBefore = (await readDb<Record<string, any>>('recoveryRequests')) ?? {};
    const dataBefore = (await readDb<Record<string, any>>('dataRequests')) ?? {};
    const usersBefore = (await readDb<Record<string, any>>('users')) ?? {};
    const uploadsBefore = (await readDb<Record<string, any>>('userUploads')) ?? {};
    const baseline = actionableSupport(recoveryBefore, dataBefore, usersBefore, uploadsBefore);

    await writeDb(`userUploads/${uploadKey}`, {
      id: uploadKey,
      path: `userUploads/e2e/${uploadKey}.png`,
      fileName: `${uploadKey}.png`,
      status: 'pending',
      dateAdded: Date.now(),
      uploader: { name: 'Regular User', email: 'user@e2e.local' },
    });
    // Add one pending recovery request so the badge proves it counts an
    // actionable item beyond the seeded baseline.
    await writeDb(`recoveryRequests/${pendingRecoveryKey}`, {
      id: pendingRecoveryKey,
      email: `${pendingRecoveryKey}@e2e.local`,
      status: 'pending',
      createdAt: Date.now(),
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/users');
      const nav = page.getByTestId('admin-nav');
      const uploadsBadge = nav.getByTestId('admin-nav-badge-uploads');
      const supportBadge = nav.getByTestId('admin-nav-badge-support');
      await expect(uploadsBadge).toBeVisible();
      await expect(uploadsBadge.locator('[aria-hidden="true"]')).toHaveText('2');
      await expect(uploadsBadge).toContainText('2 pending');
      await expect(supportBadge).toBeVisible();
      // The new pending upload and pending recovery both count as actionable.
      await expect(supportBadge).toContainText(`${baseline + 2} outstanding`);

      await page.setViewportSize({ width: 390, height: 844 });
      await expect(nav).not.toBeVisible();
      await page.getByTestId('nav-menu-toggle').click();
      await expect(nav).toBeVisible();
      await expect(uploadsBadge).toBeVisible();
      await expect(supportBadge).toBeVisible();
      await page.keyboard.press('Escape');

      await deleteDb(`userUploads/${uploadKey}`);
      await deleteDb(`recoveryRequests/${pendingRecoveryKey}`);
      // The seeded pending upload remains and the support count returns to baseline.
      await expect(uploadsBadge).toContainText('1 pending');
      await expect(supportBadge).toContainText(`${baseline} outstanding`);
    } finally {
      await deleteDb(`userUploads/${uploadKey}`);
      await deleteDb(`recoveryRequests/${pendingRecoveryKey}`);
    }
  });

  test('recovery list shows the seeded outstanding and closed requests', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/support');
    const list = page.getByTestId('admin-recovery-list');
    // Open is the default status, so reveal the closed row through All.
    await page.getByTestId('admin-requests-status-all').click();
    await expect(list.locator('.recovery-row').filter({ hasText: 'recovery-open@e2e.local' })).toBeVisible();
    const closed = list.locator('.recovery-row').filter({ hasText: 'recovery-closed@e2e.local' });
    await expect(closed).toBeVisible();
    await expect(closed.getByTestId('admin-recovery-status')).toHaveText('closed');
  });

  test('admin nav hides the system badges from a content admin', async ({ page }) => {
    await login(page, 'staff');
    await page.goto('/admin/families');
    await expect(page.getByTestId('admin-nav')).toBeVisible();
    await expect(page.getByTestId('admin-nav-badge-uploads')).toHaveCount(0);
    await expect(page.getByTestId('admin-nav-badge-support')).toHaveCount(0);
  });

  test('admin index lands a super admin on Support, the first System nav item', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin\/support$/);
    const nav = page.getByTestId('admin-nav');
    const systemIds = await nav
      .locator('[data-testid="admin-nav-group-system"] [data-testid^="admin-nav-link-"]')
      .evaluateAll(elements => elements.map(element => element.getAttribute('data-testid')));
    expect(systemIds[0]).toBe('admin-nav-link-support');
  });

  test('desktop shell keeps one scroll container and shows the version', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/users');
    const nav = page.getByTestId('admin-nav');
    await expect(nav).toBeVisible();
    await expect(page.getByTestId('nav-menu-toggle')).toBeHidden();
    const footer = page.locator('.sidebar-footer');
    const version = footer.locator('.version');
    await expect(version).toHaveText(`v${PACKAGE_VERSION}`);
    await expect(footer).toHaveCSS('display', 'flex');
    await expect(footer).toHaveCSS('justify-content', 'flex-end');
    const rightGap = await version.evaluate((el) => {
      const parent = el.parentElement!;
      const styles = getComputedStyle(parent);
      return Math.round(
        parent.getBoundingClientRect().right
        - parseFloat(styles.paddingRight)
        - el.getBoundingClientRect().right,
      );
    });
    expect(Math.abs(rightGap)).toBeLessThanOrEqual(1);
    const overflow = await page.locator('.app-container').evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    expect(overflow.scrollHeight).toBeLessThanOrEqual(overflow.clientHeight + 1);
  });

  test('skip link focuses the admin content', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/users');
    await expect(page.getByTestId('admin-nav')).toBeVisible();
    // Focus it directly: WebKit's default tab order only visits form fields,
    // so a Tab-based assertion would test the browser setting, not the link.
    const skip = page.getByTestId('admin-skip-link');
    await skip.focus();
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#admin-content')).toBeFocused();
  });

  test('mobile drawer opens, traps focus, closes with Escape, and navigates', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'admin');
    await page.goto('/admin/users');
    const nav = page.getByTestId('admin-nav');
    const toggle = page.getByTestId('nav-menu-toggle');
    await expect(nav).not.toBeVisible();
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(nav).toBeVisible();
    await expect(page.getByTestId('admin-nav-link-support')).toBeFocused();
    // The page behind the scrim is inert, not just Tab-trapped: a screen
    // reader's touch exploration must not reach the toolbar or the routed page.
    await expect(page.locator('#admin-content')).toHaveJSProperty('inert', true);
    await expect(page.locator('mat-toolbar').first()).toHaveJSProperty('inert', true);
    await expect(nav).toHaveJSProperty('inert', false);
    // The trap now includes the sidebar logo, so one Shift+Tab lands there and
    // the next wraps to the last item.
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('.sidebar-header .logo-link')).toBeFocused();
    // User Uploads is the last sidebar item, so the second Shift+Tab wraps there.
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByTestId('admin-nav-link-uploads')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(nav).not.toBeVisible();
    await expect(toggle).toBeFocused();
    await expect(page.locator('#admin-content')).toHaveJSProperty('inert', false);
    await expect(page.locator('mat-toolbar').first()).toHaveJSProperty('inert', false);
    await toggle.click();
    await page.getByTestId('admin-nav-link-features').click();
    await expect(page).toHaveURL(/\/admin\/features$/);
    await expect(nav).not.toBeVisible();
    await expect(page.locator('#admin-content')).toHaveJSProperty('inert', false);
    await expect(page.locator('mat-toolbar').first()).toHaveJSProperty('inert', false);
  });

  test('browser Back after opening the mobile drawer leaves the toolbar interactive', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'admin');
    await page.goto('/admin/users');
    const toolbar = page.locator('mat-toolbar').first();

    await page.getByTestId('nav-menu-toggle').click();
    await expect(page.getByTestId('admin-nav')).toBeVisible();
    await expect(toolbar).toHaveJSProperty('inert', true);

    await page.goBack();
    await expect(page).toHaveURL(/\/calendar$/);
    await expect(page.getByTestId('admin-nav')).toHaveCount(0);
    await expect(toolbar).toHaveJSProperty('inert', false);
  });

  test('resizing to desktop while the drawer is open clears inert', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'admin');
    await page.goto('/admin/users');
    const toolbar = page.locator('mat-toolbar').first();

    await page.getByTestId('nav-menu-toggle').click();
    await expect(toolbar).toHaveJSProperty('inert', true);
    await expect(page.locator('#admin-content')).toHaveJSProperty('inert', true);

    await page.setViewportSize({ width: 1200, height: 844 });
    await expect(page.getByTestId('admin-nav')).toBeVisible();
    await expect(toolbar).toHaveJSProperty('inert', false);
    await expect(page.locator('#admin-content')).toHaveJSProperty('inert', false);
  });

  test('photo albums live at /admin/photos regardless of the feature flag', async ({ page }) => {
    await login(page, 'admin');
    await setFeatureFlag(page, 'enablePhotoAlbums', false);
    try {
      await page.goto('/admin');
      const nav = page.getByTestId('admin-nav');
      await expect(nav.getByTestId('admin-nav-link-photos')).toBeVisible();
      await page.goto('/admin/photos');
      await expect(page.locator('app-admin-photo-albums')).toBeVisible();
      await expect(page.getByText('E2E Album One')).toBeVisible();
    } finally {
      await setFeatureFlag(page, 'enablePhotoAlbums', true);
    }
    await page.goto('/admin/photos');
    await expect(page.locator('app-admin-photo-albums')).toBeVisible();
    await expect(page.getByText('E2E Album One')).toBeVisible();
  });

  test('calendars nav item appears in legacy mode when the dynamic printer flag is off and navigates', async ({ page }) => {
    await login(page, 'admin');
    try {
      await setFeatureFlag(page, 'dynamicCalendarPrinter', false);
      await page.goto('/admin');
      const link = page.getByTestId('admin-nav-link-calendars');
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', '/admin/calendars');
      await link.click();
      await expect(page).toHaveURL(/\/admin\/calendars$/);
    } finally {
      await setFeatureFlag(page, 'dynamicCalendarPrinter', false);
    }
  });

  test('families page lists the 2 seeded families', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/families');
    await expect(page.getByText('Alder').first()).toBeVisible();
    await expect(page.getByText('Cedar').first()).toBeVisible();
  });

  test('users loading state renders the skeleton inside the card, then resolves', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/users');
    // First paint must already sit inside the card wrapper: skeleton while
    // loading, table once ready — never a bare skeleton outside a card.
    const inCard = page.locator(
      '.users-table-card [data-testid="admin-users-loading"], .users-table-card [data-testid="admin-users-table"]'
    );
    await expect(inCard.first()).toBeVisible();
    await expect(page.getByTestId('admin-users-loading')).toHaveCount(0);
    await expect(page.getByTestId('admin-users-table')).toBeVisible();
  });

  test('media library header sits with the list and dates render zero-padded ISO', async ({ page }) => {
    const id = `e2e-media-date-${Date.now()}`;
    await writeDb(`media/${id}`, {
      id,
      title: 'E2E Dated Album',
      artist: 'E2E Artist',
      date: '2026-6-30',
      folderName: '',
      fileName: '',
      isSticky: false,
      isHidden: false,
      listing: [],
      urls: { download: 'https://example.test/album', icon: '' },
      type: 'audio-album',
      format: 'collection/audio',
      dateUpdated: Date.now(),
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/audio');

      await expect(page.getByTestId('admin-audio-open-form')).toBeVisible();
      const item = page.locator('.media-list-item').filter({ hasText: 'E2E Dated Album' });
      await expect(item.locator('.media-details-date')).toHaveText('2026-06-30');
    } finally {
      await deleteDb(`media/${id}`);
    }
  });

});
