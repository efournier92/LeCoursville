import { test, expect, Page } from '../helpers/fixture';
import { login } from '../helpers/auth';

interface AdminRoute {
  path: string;
  title: string;
  /** Content that proves the route rendered its own surface, not an empty shell. */
  ready: (page: Page) => Promise<unknown>;
  /** Row-action buttons that must meet the mobile tap-target floor. */
  rowActions?: string;
}

const ADMIN_ROUTES: AdminRoute[] = [
  {
    path: '/admin/users',
    title: 'Users',
    ready: (page) => expect(page.getByTestId('admin-users-table')).toBeVisible(),
    rowActions: '.user-row',
  },
  {
    path: '/admin/families',
    title: 'Families',
    ready: (page) => expect(page.locator('.families-card .upload-area')).toBeVisible(),
    rowActions: '.family-row',
  },
  {
    path: '/admin/people',
    title: 'People',
    ready: (page) => expect(page.getByTestId('admin-people-table')).toBeVisible(),
  },
  {
    path: '/admin/calendars',
    title: 'Calendars',
    ready: (page) => expect(page.locator('.calendars-card .admin-table tbody tr').first()).toBeVisible(),
    rowActions: '.calendar-actions button',
  },
  {
    path: '/admin/songs',
    title: 'Songs',
    ready: (page) => expect(page.getByTestId('admin-songs-table')).toBeVisible(),
    rowActions: '.song-actions button',
  },
  {
    path: '/admin/photos',
    title: 'Photos',
    ready: (page) => expect(page.getByText('E2E Album One')).toBeVisible(),
  },
  {
    path: '/admin/video',
    title: 'Video',
    ready: (page) => expect(page.getByTestId('admin-video-open-form')).toBeVisible(),
  },
  {
    path: '/admin/audio',
    title: 'Audio',
    ready: (page) => expect(page.getByTestId('admin-audio-open-form')).toBeVisible(),
  },
  {
    path: '/admin/user-uploads',
    title: 'Uploads',
    ready: async (page) => {
      await expect(page.getByText('pending.png').first()).toBeVisible();
      await page.getByRole('button', { name: /All \(\d+\)/ }).click();
      await expect(page.locator('.admin-table tbody tr').first()).toBeVisible();
    },
  },
  {
    path: '/admin/support',
    title: 'Support',
    ready: (page) => expect(page.getByTestId('admin-data-requests-list')).toBeVisible(),
    rowActions: '.recipient-row',
  },
  {
    path: '/admin/features',
    title: 'Features',
    ready: (page) => expect(page.getByTestId('feature-toggle-calendar')).toBeVisible(),
  },
  {
    path: '/admin/family-trees',
    title: 'Family Trees',
    ready: (page) => expect(page.getByTestId('archive-row-archive-1')).toBeVisible(),
  },
];

const MOBILE_TAP_TARGET = 44;

test.afterEach(async ({ collector }) => collector.assertClean());

async function expectTitleBar(page: Page, title: string, expectedHeight: number) {
  const toolbar = page.locator('.page-toolbar');
  await expect(toolbar).toBeVisible();
  await expect(toolbar.locator('.page-toolbar-title')).toHaveText(title);

  const box = await toolbar.boundingBox();
  expect(box).not.toBeNull();
  // Below 600px the bar stacks its title above one action row (UI-019), so it
  // grows instead of clipping; desktop and the phone stack are asserted apart.
  const stacked = expectedHeight < 64;
  await expect(toolbar).toHaveCSS('flex-direction', stacked ? 'column' : 'row');
  expect(box!.height).toBeGreaterThanOrEqual(expectedHeight - 1);
  // A media toolbar filter stacks as an extra row on narrow screens, plus the
  // item-count meta line under the title. The photos bar stacks a full-width
  // filter plus up to three action buttons below the title.
  const hasMediaSearch = (await toolbar.getByTestId('admin-media-search').count()) > 0;
  const hasPhotosSearch = (await toolbar.getByTestId('admin-photos-search').count()) > 0;
  const hasFamilySearch = (await toolbar.getByTestId('admin-family-search').count()) > 0;
  const stackedSlack = hasPhotosSearch ? 228 : hasMediaSearch || hasFamilySearch ? 128 : 64;
  expect(box!.height).toBeLessThanOrEqual(stacked ? expectedHeight + stackedSlack : expectedHeight + 8);

  const surface = await toolbar.evaluate((el) => {
    const styles = getComputedStyle(el);
    return {
      radius: parseFloat(styles.borderTopLeftRadius),
      borderTop: styles.borderTopWidth,
      borderLeft: styles.borderLeftWidth,
    };
  });
  expect(surface.radius).toBeGreaterThan(0);
  expect(surface.borderTop).toBe('1px');
  expect(surface.borderLeft).toBe('1px');

  // The title bar is chrome only: filters live in the bar below it, except a
  // media toolbar filter that mirrors the Expressions page.
  await expect(
    toolbar.locator(
      'mat-form-field:not(:has([data-testid="admin-media-search"], [data-testid="admin-photos-search"], [data-testid="admin-family-search"])), ' +
      '.mat-mdc-form-field:not(:has([data-testid="admin-media-search"], [data-testid="admin-photos-search"], [data-testid="admin-family-search"])), ' +
      '.gallery-segmented, app-admin-filter-bar',
    ),
  ).toHaveCount(0);
}

/**
 * Gap between the title bar and the next rendered content. A filter bar that
 * joins the title bar counts as part of the bar, so the gap is measured below
 * the joined unit.
 */
/** A filter row directly after the toolbar joins it into one card. */
async function expectJoinedFilterBar(page: Page) {
  const radii = await page.evaluate(() => {
    const toolbar = document.querySelector('.page-toolbar');
    const filter = document.querySelector('.admin-filter-bar');
    if (!toolbar || !filter) return null;
    return {
      toolbarBottom: getComputedStyle(toolbar).borderBottomLeftRadius,
      filterTop: getComputedStyle(filter).borderTopLeftRadius,
    };
  });
  expect(radii).not.toBeNull();
  expect(parseFloat(radii!.toolbarBottom)).toBe(0);
  expect(parseFloat(radii!.filterTop)).toBe(0);
}

async function expectSharedPageGap(page: Page) {
  const gap = await page.evaluate(() => {
    const bar = document.querySelector('app-page-toolbar');
    if (!bar) return null;
    const following = bar.nextElementSibling;
    const unit = following?.tagName === 'APP-ADMIN-FILTER-BAR' ? following : bar;
    let next = unit.nextElementSibling;
    while (next) {
      const rect = next.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) break;
      next = next.nextElementSibling;
    }
    if (!next) return null;
    return Math.round(next.getBoundingClientRect().top - unit.getBoundingClientRect().bottom);
  });
  expect(gap).not.toBeNull();
  expect(gap).toBe(20);
}

async function expectNoHorizontalScroll(page: Page) {
  const metrics = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    documentScrollWidth: document.documentElement.scrollWidth,
    documentClientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
    bodyClientWidth: document.body.clientWidth,
  }));
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.documentClientWidth + 1);
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.bodyClientWidth + 1);
}

async function expectTapTargets(page: Page, selector: string) {
  const buttons = page.locator(selector);
  const count = await buttons.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const box = await buttons.nth(i).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(MOBILE_TAP_TARGET);
    expect(box!.height).toBeGreaterThanOrEqual(MOBILE_TAP_TARGET);
  }
}

async function expectRowActionSpacing(page: Page, selector: string) {
  const boxes = await page.locator(selector).evaluateAll((els) =>
    els.map((el) => {
      const rect = el.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }),
  );
  expect(boxes.length).toBeGreaterThan(0);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      expect(overlapX > 0 && overlapY > 0, `row actions ${i} and ${j} overlap`).toBe(false);
      if (overlapY > 0) {
        const gap = Math.max(b.left - a.right, a.left - b.right);
        expect(gap, `row actions ${i} and ${j} gap`).toBeGreaterThanOrEqual(12);
      }
    }
  }
}

test.describe('admin visual contract', () => {
  for (const route of ADMIN_ROUTES) {
    test(`${route.path} keeps the title bar, page content, and mobile viewport contract`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await login(page, 'admin');
      await page.goto(route.path);

      await route.ready(page);
      await expectTitleBar(page, route.title, 64);
      await expectSharedPageGap(page);
      // A filter bar directly under the toolbar joins it into one card.
      const filterJoinsToolbar = await page.evaluate(() => {
        const toolbar = document.querySelector('app-page-toolbar');
        return toolbar?.nextElementSibling?.tagName === 'APP-ADMIN-FILTER-BAR';
      });
      if (filterJoinsToolbar) {
        await expectJoinedFilterBar(page);
      }

      await page.setViewportSize({ width: 390, height: 844 });
      await expectTitleBar(page, route.title, 56);
      await expectNoHorizontalScroll(page);

      if (route.rowActions) {
        await expectTapTargets(page, route.rowActions);
        await expectRowActionSpacing(page, route.rowActions);
      }

      await page.setViewportSize({ width: 360, height: 844 });
      await expectTitleBar(page, route.title, 56);
      await expectNoHorizontalScroll(page);
    });
  }
});

test.describe('admin consistency fixes', () => {
  test('stacked admin cards keep the shared page gap', async ({ page }) => {
    await login(page, 'admin');

    const routes = [
      {
        path: '/admin/features',
        ready: () => expect(page.getByTestId('feature-toggle-calendar')).toBeVisible(),
      },
    ];

    for (const route of routes) {
      await page.goto(route.path);
      await route.ready();

      const gaps = await page.locator('.admin-surface').evaluateAll((cards) => {
        const values: number[] = [];
        for (let i = 0; i < cards.length - 1; i += 1) {
          if (cards[i].nextElementSibling !== cards[i + 1]) continue;
          const above = cards[i].getBoundingClientRect();
          const below = cards[i + 1].getBoundingClientRect();
          values.push(Math.round(below.top - above.bottom));
        }
        return values;
      });

      expect(gaps.length).toBeGreaterThan(0);
      for (const gap of gaps) {
        expect(gap).toBe(20);
      }
    }
  });

  test('feature page title bar keeps the shared page gap', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, 'admin');
    await page.goto('/people');
    await expect(page.locator('.family-group').first()).toBeVisible();
    await expectSharedPageGap(page);
  });

  async function handleMetrics(page: Page, id: string) {
    return page.getByTestId(`feature-toggle-${id}`).locator('.mdc-switch__handle-track').evaluate((el) => {
      const transform = getComputedStyle(el).transform;
      const matrix = transform === 'none' ? null : new DOMMatrixReadOnly(transform);
      const knob = el.querySelector('.mdc-switch__handle')!.getBoundingClientRect();
      const track = el.closest('.mdc-switch')!.querySelector('.mdc-switch__track')!.getBoundingClientRect();
      return {
        x: Math.round(matrix?.m41 ?? 0),
        knobLeft: Math.round(knob.left),
        knobRight: Math.round(knob.right),
        trackLeft: Math.round(track.left),
        trackRight: Math.round(track.right),
      };
    });
  }

  test('feature switches travel right when on and keep the thumb inside the track', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/features');
    await expect(page.getByTestId('feature-toggle-contacts')).toBeVisible();

    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      const on = await handleMetrics(page, 'contacts');
      const off = await handleMetrics(page, 'chat');
      expect(on.x).toBeGreaterThan(off.x);
      expect(on.knobRight).toBeLessThanOrEqual(on.trackRight);
      expect(on.knobLeft).toBeGreaterThanOrEqual(on.trackLeft);
      expect(off.knobLeft).toBeGreaterThanOrEqual(off.trackLeft);
      await expect(page.locator('.mdc-switch__icons')).toHaveCount(0);
    }

    // Layout moved the Changed tag left of its toggle; the toggle is now the
    // rightmost control. The host carries a -4px right margin because MDC's
    // track ends 4px inside the host, so the visible track owns the
    // flush-to-content-edge invariant.
    const rightmost = await page.getByTestId('feature-toggle-contacts').evaluate((el) => {
      const row = el.closest('.feature-row') as HTMLElement;
      const track = el.querySelector('.mdc-switch__track')!;
      return {
        right: Math.round(track.getBoundingClientRect().right),
        rowContentRight: Math.round(row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight)),
      };
    });
    expect(Math.abs(rightmost.right - rightmost.rowContentRight)).toBeLessThanOrEqual(1);
  });

  test('users use a bordered 36px sort pill and albums reorder by drag', async ({ page }) => {
    await login(page, 'admin');

    await page.goto('/admin/users');
    await expect(page.getByTestId('admin-users-table')).toBeVisible();
    const usersPill = page.locator('.admin-sort-control');
    await expect(usersPill).toHaveCount(1);
    await expect(usersPill).toHaveCSS('height', '36px');
    await expect(usersPill).toHaveCSS('border-top-width', '1px');
    await expect(usersPill).toHaveCSS('border-radius', '999px');
    await expect(usersPill.locator('.admin-sort-direction')).toHaveCount(1);

    await page.goto('/admin/photos');
    await expect(page.getByText('E2E Album One')).toBeVisible();
    await expect(page.locator('.admin-sort-control')).toHaveCount(0);
    await expect(page.getByTestId('arrange-albums')).toBeVisible();
    await expect(page.locator('.album-drag-handle')).toHaveCount(0);
  });

  test('calendar and family primary actions live in the title bar', async ({ page }) => {
    await login(page, 'admin');

    await page.goto('/admin/calendars');
    const calendarsBar = page.locator('.page-toolbar');
    await expect(calendarsBar.getByRole('button', { name: 'Add Calendar' })).toBeVisible();
    await calendarsBar.getByRole('button', { name: 'Add Calendar' }).click();
    await expect(calendarsBar.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
    await expect(calendarsBar.getByRole('button', { name: 'Cancel' })).toBeVisible();

    await page.goto('/admin/families');
    const familiesBar = page.locator('.page-toolbar');
    const addFamily = familiesBar.getByRole('button', { name: 'Add Family' });
    await expect(addFamily).toBeVisible();
    await addFamily.click();
    const familyDialog = page.getByRole('dialog').filter({ hasText: 'Add New Family' });
    await expect(familyDialog).toBeVisible();
    await expect(page.getByLabel('Sort Order')).toBeFocused();
    await expect(addFamily).toBeVisible();
    await familyDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(familyDialog).toHaveCount(0);
    await expect(addFamily).toBeVisible();
  });

  test('media rows have no accent strip and album cards are click-through only', async ({ page }) => {
    await login(page, 'admin');

    await page.goto('/admin/video');
    const row = page.locator('.media-list-item').first();
    await expect(row).toBeVisible();
    await expect(row).toHaveCSS('border-left-width', '1px');

    await page.goto('/admin/photos');
    const firstAlbum = page.locator('.admin-album-card').first();
    await expect(firstAlbum).toBeVisible();
    // Index cards are click-through only: album editing lives in the drill-in header.
    await expect(firstAlbum.locator('mat-card-actions')).toHaveCount(0);
  });

  test('admin table row actions carry Edit/Delete tooltips and danger-at-rest delete color', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, 'admin');

    const routes = [
      { path: '/admin/calendars', actions: '.calendar-actions', remove: '.calendar-delete' },
      { path: '/admin/songs', actions: '.song-actions', remove: '.song-delete' },
    ];

    for (const route of routes) {
      await page.goto(route.path);
      const actions = page.locator(route.actions).first();
      await expect(actions).toBeVisible();
      await expect(actions.locator('button[matTooltip="Edit"]')).toHaveCount(1);
      const deleteButton = actions.locator('button[matTooltip="Delete"]');
      await expect(deleteButton).toHaveCount(1);
      await expect(deleteButton).toHaveClass(new RegExp(route.remove.slice(1)));
      await expect(deleteButton).toHaveCSS('color', 'rgb(179, 38, 30)');
    }

    await page.goto('/admin/families');
    await expect(page.locator('.families-table tbody tr').first()).toBeVisible();
    await expect(page.locator('.families-table tbody button')).toHaveCount(0);
    await page.goto('/admin/support');
    await expect(page.locator('.recipient-table tbody tr').first()).toBeVisible();
    await expect(page.locator('.recipient-table tbody button')).toHaveCount(0);
  });

  test('clickable admin rows do not underline text on hover', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, 'admin');

    const cases = [
      { path: '/admin/users', row: '.user-row', cell: 'td:not(.user-open)' },
      { path: '/admin/families', row: '.family-row', cell: 'td:not(.family-open)' },
      { path: '/admin/support', row: '.recipient-row', cell: 'td:not(.recipient-open)' },
      { path: '/admin/family-trees', row: '.archive-row', cell: 'td:not(.family-tree-open-cell)' },
      { path: '/admin/people', row: 'tbody tr', cell: 'td[data-label="Name"]' },
    ];

    for (const c of cases) {
      await page.goto(c.path);
      const row = page.locator(c.row).first();
      await expect(row).toBeVisible();
      const cell = row.locator(c.cell).first();
      await row.hover();
      await expect(cell).toHaveCSS('text-decoration-line', 'none');
    }
  });

  test('the mobile calendar aligns its value column', async ({ page }) => {
    await login(page, 'admin');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin/calendars');
    const mobileRow = page.locator('.admin-table tbody tr').first();
    await expect(mobileRow).toBeVisible();
    const alignment = await mobileRow.evaluate((tr) => {
      const yearCell = tr.querySelector('.calendar-year')!;
      const range = document.createRange();
      range.selectNodeContents(yearCell);
      return {
        year: Math.round(range.getBoundingClientRect().left),
        url: Math.round(tr.querySelector('.calendar-url-link')!.getBoundingClientRect().left),
      };
    });
    expect(Math.abs(alignment.year - alignment.url)).toBeLessThanOrEqual(1);
  });
});
