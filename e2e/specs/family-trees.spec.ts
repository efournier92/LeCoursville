import { test, expect, type Page } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { readDb, writeDb } from '../helpers/admin-db';
import { expectMinTouchTarget } from '../helpers/touch';
import { expectNoHorizontalOverflow } from '../helpers/overflow';

async function expectDrawerFits(page: Page): Promise<void> {
  const inner = page.locator('[data-testid="family-drawer"] .mat-drawer-inner-container');
  await expectNoHorizontalOverflow(inner);
  await expectNoHorizontalOverflow(page.getByTestId('family-panel'));
  const bounds = await page.evaluate(() => {
    const container = document.querySelector('[data-testid="family-drawer"] .mat-drawer-inner-container') as HTMLElement;
    const left = container.getBoundingClientRect().left;
    const right = left + container.clientWidth;
    const offenders: string[] = [];
    for (const el of Array.from(container.querySelectorAll<HTMLElement>('*'))) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.right > right + 1 || rect.left < left - 1) {
        offenders.push(`${el.tagName}.${String(el.className).slice(0, 60)} right=${rect.right} left=${rect.left}`);
      }
    }
    return { left, right, offenders };
  });
  expect(bounds.offenders, `Descendants exceed drawer bounds ${JSON.stringify(bounds)}`).toEqual([]);
}

test.describe('family trees signed out', () => {
  test('signed-out visitor is redirected to sign-in', async ({ page }) => {
    await page.goto('/family-trees/archive-1');
    await expect(page).toHaveURL(/returnUrl=%2Ffamily-trees%2Farchive-1/);
    await expect(page.getByTestId('auth-email')).toBeVisible();
    await expect(page.getByTestId('family-chart')).toHaveCount(0);
  });

  test('signed-out visitor on the index is redirected to sign-in', async ({ page }) => {
    await page.goto('/family-trees');
    await expect(page).toHaveURL(/returnUrl=%2Ffamily-trees(?:&|$)/);
    await expect(page.getByTestId('auth-email')).toBeVisible();
    await expect(page.getByTestId('family-trees-index')).toHaveCount(0);
  });
});

test.describe('legacy family explorer links', () => {
  test('approved member old link redirects to the family trees page with its query', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/family-explorer/archive-1?legacy=1');
    await expect(page).toHaveURL('/family-trees/archive-1?legacy=1');
    await expect(page.getByTestId('family-trees-page')).toBeVisible();
    await expect(page.getByTestId('family-chart')).toBeVisible();
  });

  test('approved member old bare link lands on the family trees index', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/family-explorer');
    await expect(page).toHaveURL('/family-trees');
    await expect(page.getByTestId('family-trees-index')).toBeVisible();
  });
});

test.describe('family trees index', () => {
  test('approved member sees only published trees and can open one', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/family-trees');
    await expect(page.getByTestId('family-trees-index')).toBeVisible();
    await expect(page.locator('.page-toolbar-title')).toHaveText('Family Trees');
    await expect(page.locator('.page-toolbar-meta')).toHaveText('1 tree');
    const card = page.getByTestId('family-tree-card-archive-1');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Example Family');
    await expect(card).toContainText('10 people');
    await expect(page.getByTestId('family-tree-card-wolf')).toHaveCount(0);
    await card.click();
    await expect(page).toHaveURL(/\/family-trees\/archive-1$/);
    await expect(page.getByTestId('family-trees-page')).toBeVisible();
    await expect(page.getByTestId('family-chart')).toBeVisible();
  });

  test('shows the friendly empty state when the index has no trees', async ({ page }) => {
    const saved = await readDb('familyTreeIndex');
    try {
      await writeDb('familyTreeIndex', {});
      await login(page, 'user');
      await page.goto('/family-trees');
      const empty = page.getByTestId('family-trees-index-empty');
      await expect(empty).toBeVisible();
      await expect(empty).toContainText('No family trees yet');
      await expect(empty).toContainText("Check back soon. Family trees will appear here once they're shared.");
      await expect(page.locator('[data-testid^="family-tree-card-"]')).toHaveCount(0);
      await expect(page.locator('.page-toolbar-meta')).toHaveText('0 trees');
    } finally {
      await writeDb('familyTreeIndex', saved);
    }
  });
});

/**
 * Family Trees is an approved-member feature. Tests sign in as an approved user
 * before loading a tree.
 */
test.describe('family trees', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, 'user');
    await page.goto('/family-trees/archive-1');
    await expect(page.getByTestId('family-chart')).toBeVisible();
  });

  test('renders the page toolbar, roots row, branch order, and head markers', async ({ page }) => {
    await expect(page.locator('.page-toolbar-title')).toContainText('Example Family');
    await expect(page.locator('.page-toolbar-meta')).toContainText('10 People');
    await expect(page.locator('.page-toolbar-meta')).toContainText('4 Generations');

    const toolbar = page.locator('app-page-toolbar');
    await expect(page.locator('.page-toolbar-title')).toBeVisible();
    await expect(page.locator('.page-toolbar-meta')).toBeVisible();
    await expect(toolbar.getByTestId('family-search')).toBeVisible();
    const context = page.getByTestId('family-context');
    await expect(context).toBeVisible();
    await expect(context.getByTestId('family-roots')).toBeVisible();
    await expect(context.getByTestId('family-roots')).toContainText('Descendants of');
    await expect(context.getByTestId('family-hint')).toHaveText('Select a name for details.');
    await expect(context.locator('.root-item')).toHaveCount(2);
    await expect(toolbar.getByTestId('family-roots')).toHaveCount(0);
    await expect(page.locator('[data-testid^="family-root-"]')).toHaveCount(2);
    await expect(page.getByTestId('family-root-fa-1')).toContainText('Ferdinand Fern');
    await expect(page.getByTestId('family-root-fa-1').locator('.root-years')).toHaveText('1901\u20131980');
    await expect(page.locator('.root-years')).toHaveCount(2);
    await expect(page.getByTestId('family-root-fa-2')).toContainText('Fabienne Fern');
    await expect(page.getByTestId('family-root-fa-2').locator('.root-years')).toHaveText('1904');
    const rootItems = page.locator('.root-item');
    await expect(rootItems.nth(0).locator('.root-join')).toHaveCount(0);
    await expect(rootItems.nth(1).locator('.root-join + .root-btn')).toHaveCount(1);
    await expect(page.getByTestId('family-root-fb-1')).toHaveCount(0);

    // Cards run oldest branch member first: Barnaby (b. 1910), Felix (b. 1926), Fiona (b. 1929).
    await expect(page.locator('.family-head-name')).toHaveText([
      "Barnaby's Family",
      "Felix's Family",
      "Fiona's Family",
    ]);

    await expect(page.getByTestId('family-numeral')).toHaveCount(0);
    await expect(page.locator('.branch-numeral-row')).toHaveCount(0);
    await expect(page.locator('.branch-family')).toHaveCount(0);
    await expect(page.locator('.family-header [data-testid="family-tint-dot"]')).toHaveCount(3);
    await expect(page.locator('.branch-title > .tint-dot + .family-head-name')).toHaveCount(3);

    const countMeta = await page.locator('.member-count').first().evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, border: s.borderTopWidth, padding: s.padding, fontSize: s.fontSize };
    });
    expect(countMeta).toEqual({ bg: 'rgba(0, 0, 0, 0)', border: '0px', padding: '0px', fontSize: '13px' });
  });

  test('keeps Descendants of in a context band below the page toolbar while Search stays in it', async ({ page }) => {
    const toolbar = page.locator('app-page-toolbar');
    const context = page.getByTestId('family-context');
    await expect(toolbar.getByLabel('Search')).toBeVisible();
    await expect(toolbar.getByTestId('family-roots')).toHaveCount(0);
    await expect(context.getByTestId('family-roots')).toBeVisible();
    await expect(page.getByLabel('Search by name')).toHaveCount(0);
    const toolbarBox = await toolbar.boundingBox();
    const contextBox = await context.boundingBox();
    expect(toolbarBox).not.toBeNull();
    expect(contextBox).not.toBeNull();
    expect(contextBox!.y).toBeGreaterThanOrEqual(toolbarBox!.y + toolbarBox!.height);
  });

  test('renders nested tree guides, one top-node dot, no generation labels, and no marriage years', async ({ page }) => {
    // Two nested guide levels prove child > grandchild nesting.
    await expect(page.locator('[data-testid="family-guide"] [data-testid="family-guide"]')).not.toHaveCount(0);

    // Only the branch top node (header) carries the color dot; tree rows carry none.
    await expect(page.locator('.family-header [data-testid="family-tint-dot"]')).toHaveCount(3);
    await expect(page.getByTestId('family-tick')).toHaveCount(0);
    await expect(page.locator('[data-testid="gen-divider"]')).toHaveCount(0);
    await expect(page.getByText(/^(Children|Grandchildren|Great-Grandchildren|Descendants)$/)).toHaveCount(0);

    // Marriage years stay out of the tree; the detail panel owns them.
    const node = page.getByTestId('family-node-fa-3');
    await expect(node.locator('.mchip')).toHaveCount(0);
    await expect(page.getByTestId('family-marriage-fa-3-fa-5')).toHaveCount(0);
    await expect(node).not.toContainText('m. 1948');

    const guideColor = await page.locator('.kids').first().evaluate(
      (el) => getComputedStyle(el).borderLeftColor,
    );
    expect(guideColor).toMatch(/(\/ 0\.58\)|,\s*0\.58\))$/);
  });

  test('orders siblings oldest to youngest in the tree', async ({ page }) => {
    const order = await page
      .locator('[data-testid="family-branch-fa-3"] [data-testid^="family-node-fa-"]')
      .evaluateAll(els => els.map(el => el.getAttribute('data-testid')));
    // Zara (b. 1972) precedes Freya (b. 1975) even though Freya sorts first by name.
    expect(order).toEqual([
      'family-node-fa-3',
      'family-node-fa-6',
      'family-node-fa-8',
      'family-node-fa-7',
    ]);
  });

  test('renders inside the regular app shell with the shared page toolbar', async ({ page }) => {
    await expect(page.locator('mat-toolbar')).toBeVisible();
    await expect(page.getByText('Sign In')).toHaveCount(0);
    const nav = page.locator('#lecoursville-navbar-links');
    await expect(nav).toBeVisible();
    await expect(nav.getByRole('link').first()).toBeVisible();

    const toolbar = page.locator('app-page-toolbar');
    await expect(toolbar).toBeVisible();
    await expect(toolbar.locator('.page-toolbar-title')).toContainText('Example Family');
    await expect(toolbar.locator('img')).toHaveCount(0);
  });

  test('lays out as a row-major grid', async ({ page }) => {
    const chart = page.locator('.family-chart');
    const styles = await chart.evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        display: s.display,
        columnGap: s.columnGap,
        gridTemplateColumns: s.gridTemplateColumns,
        gridAutoFlow: s.gridAutoFlow,
      };
    });
    expect(styles.display).toBe('grid');
    expect(styles.columnGap).toBe('20px');
    const tracks = styles.gridTemplateColumns.trim().split(/\s+/);
    expect(tracks.length).toBeGreaterThanOrEqual(2);
    expect(styles.gridAutoFlow).toMatch(/^row(?!.*column)/);

    // First three cards share the first row, left to right.
    const boxes = await chart.evaluate((el) =>
      Array.from(el.children).slice(0, 3).map((child) => {
        const r = child.getBoundingClientRect();
        return { top: Math.round(r.top), left: Math.round(r.left) };
      }),
    );
    expect(boxes).toHaveLength(3);
    expect(boxes[0].top).toBe(boxes[1].top);
    expect(boxes[1].top).toBe(boxes[2].top);
    expect(boxes[0].left).toBeLessThan(boxes[1].left);
    expect(boxes[1].left).toBeLessThan(boxes[2].left);
  });

  for (const height of [1000, 700]) {
    test(`fills the viewport ground and keeps the drawer unclipped at 1440x${height} in both themes`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height });
      await page.goto('/family-trees/archive-1');
      await expect(page.getByTestId('family-chart')).toBeVisible();

      const light = await page.evaluate(() => {
        const pageEl = document.querySelector('[data-testid="family-trees-page"]') as HTMLElement;
        const content = document.querySelector('.family-trees-content') as HTMLElement;
        const rect = pageEl.getBoundingClientRect();
        return {
          pageHeight: rect.height,
          pageBottom: rect.bottom,
          pageBg: getComputedStyle(pageEl).backgroundColor,
          contentBg: getComputedStyle(content).backgroundColor,
        };
      });
      expect(light.pageHeight).toBeGreaterThanOrEqual(height - 64);
      expect(light.pageBottom).toBeGreaterThanOrEqual(height - 1);
      expect(light.pageBg).toBe('rgb(243, 244, 246)');
      expect(light.contentBg).toBe('rgba(0, 0, 0, 0)');

      // fa-3 has the deepest lineage, so its panel overflows the 700px viewport.
      await page.getByTestId('family-unit-fa-3').click();
      await expect(page.getByTestId('family-panel')).toBeVisible();
      const drawer = await page.evaluate(() => {
        const drawerEl = document.querySelector('[data-testid="family-drawer"]') as HTMLElement;
        const inner = document.querySelector('[data-testid="family-drawer"] .mat-drawer-inner-container') as HTMLElement;
        const pageEl = document.querySelector('[data-testid="family-trees-page"]') as HTMLElement;
        const rect = drawerEl.getBoundingClientRect();
        inner.scrollTop = 40;
        return {
          height: rect.height,
          bottom: rect.bottom,
          bg: getComputedStyle(drawerEl).backgroundColor,
          pageBg: getComputedStyle(pageEl).backgroundColor,
          overflowY: getComputedStyle(inner).overflowY,
          scrolled: inner.scrollTop,
          clientHeight: inner.clientHeight,
          scrollHeight: inner.scrollHeight,
        };
      });
      expect(drawer.height).toBeGreaterThanOrEqual(height - 64);
      expect(drawer.bottom).toBeGreaterThanOrEqual(height - 1);
      expect(drawer.bg).toBe('rgb(255, 255, 255)');
      expect(drawer.overflowY).toBe('auto');
      if (drawer.scrollHeight > drawer.clientHeight) {
        expect(drawer.scrolled).toBeGreaterThan(0);
      }

      await page.getByTestId('family-panel-close').click();
      await expect(page.getByTestId('family-panel')).toHaveCount(0);
      await page.getByTestId('theme-toggle').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

      const dark = await page.evaluate(() => {
        const pageEl = document.querySelector('[data-testid="family-trees-page"]') as HTMLElement;
        const content = document.querySelector('.family-trees-content') as HTMLElement;
        const toolbar = document.querySelector('.page-toolbar') as HTMLElement;
        const branch = document.querySelector('.family-branch') as HTMLElement;
        const rect = pageEl.getBoundingClientRect();
        return {
          pageHeight: rect.height,
          pageBg: getComputedStyle(pageEl).backgroundColor,
          contentBg: getComputedStyle(content).backgroundColor,
          toolbarBg: getComputedStyle(toolbar).backgroundColor,
          branchBg: getComputedStyle(branch).backgroundColor,
        };
      });
      expect(dark.pageHeight).toBeGreaterThanOrEqual(height - 64);
      expect(dark.pageBg).toBe('rgb(17, 20, 24)');
      expect(dark.contentBg).toBe('rgba(0, 0, 0, 0)');
      expect(dark.toolbarBg).not.toBe(dark.pageBg);
      expect(dark.toolbarBg).toBe(dark.branchBg);

      await page.getByTestId('family-unit-fa-3').click();
      await expect(page.getByTestId('family-panel')).toBeVisible();
      const darkDrawer = await page.evaluate(() => {
        const drawerEl = document.querySelector('[data-testid="family-drawer"]') as HTMLElement;
        const pageEl = document.querySelector('[data-testid="family-trees-page"]') as HTMLElement;
        const rect = drawerEl.getBoundingClientRect();
        return {
          height: rect.height,
          bg: getComputedStyle(drawerEl).backgroundColor,
          pageBg: getComputedStyle(pageEl).backgroundColor,
        };
      });
      expect(darkDrawer.height).toBeGreaterThanOrEqual(height - 64);
      expect(darkDrawer.bg).not.toBe(darkDrawer.pageBg);
    });
  }

  test('side drawer stays pinned via the app shell single page scroll without a second scrollbar', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 240 });
    await page.goto('/family-trees/archive-1');
    await expect(page.getByTestId('family-chart')).toBeVisible();
    await page.getByTestId('family-root-fa-1').click();
    await expect(page.getByTestId('family-panel')).toBeVisible();

    const initial = await page.evaluate(() => {
      const app = document.querySelector('.app-container') as HTMLElement;
      const content = document.querySelector('.family-trees-content') as HTMLElement;
      const inner = document.querySelector('[data-testid="family-drawer"] .mat-drawer-inner-container') as HTMLElement;
      const panelEl = document.querySelector('[data-testid="family-panel"]') as HTMLElement;
      const toolbarEl = document.querySelector('mat-toolbar') as HTMLElement;
      const innerRect = inner.getBoundingClientRect();
      const panelRect = panelEl.getBoundingClientRect();
      const toolbarRect = toolbarEl.getBoundingClientRect();
      return {
        viewportHeight: window.innerHeight,
        appScrollHeight: app.scrollHeight,
        appClientHeight: app.clientHeight,
        contentClientHeight: content.clientHeight,
        contentScrollHeight: content.scrollHeight,
        toolbarBottom: toolbarRect.bottom,
        innerTop: innerRect.top,
        innerHeight: innerRect.height,
        panelTop: panelRect.top,
      };
    });

    expect(initial.appScrollHeight).toBeGreaterThan(initial.appClientHeight);
    expect(initial.contentScrollHeight).toBeLessThanOrEqual(initial.contentClientHeight + 1);
    expect(Math.abs(initial.innerTop - initial.toolbarBottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(initial.innerHeight - (initial.viewportHeight - initial.toolbarBottom))).toBeLessThanOrEqual(1);
    expect(initial.panelTop).toBeGreaterThanOrEqual(initial.toolbarBottom - 1);
    expect(initial.panelTop).toBeLessThan(initial.viewportHeight);

    const after = await page.evaluate(() => {
      const app = document.querySelector('.app-container') as HTMLElement;
      app.scrollTop = 180;
      const content = document.querySelector('.family-trees-content') as HTMLElement;
      const inner = document.querySelector('[data-testid="family-drawer"] .mat-drawer-inner-container') as HTMLElement;
      const nameEl = document.querySelector('[data-testid="family-panel"] .family-panel-name') as HTMLElement;
      const innerRect = inner.getBoundingClientRect();
      const nameRect = nameEl.getBoundingClientRect();
      return {
        appScrollTop: app.scrollTop,
        contentClientHeight: content.clientHeight,
        contentScrollHeight: content.scrollHeight,
        innerTop: innerRect.top,
        innerHeight: innerRect.height,
        panelNameTop: nameRect.top,
        panelNameBottom: nameRect.bottom,
        viewportHeight: window.innerHeight,
      };
    });

    expect(after.appScrollTop).toBeGreaterThan(0);
    expect(Math.abs(after.innerTop)).toBeLessThanOrEqual(1);
    expect(after.innerHeight).toBe(initial.innerHeight);
    expect(after.panelNameTop).toBeGreaterThanOrEqual(0);
    expect(after.panelNameBottom).toBeLessThan(after.viewportHeight);
    expect(after.contentScrollHeight).toBeLessThanOrEqual(after.contentClientHeight + 1);
  });

  test('drawer scrolls internally when the panel is taller than the viewport', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 480 });
    await page.goto('/family-trees/archive-1');
    await expect(page.getByTestId('family-chart')).toBeVisible();
    await page.getByTestId('family-root-fa-1').click();
    await expect(page.getByTestId('family-panel')).toBeVisible();

    const drawer = await page.evaluate(() => {
      const inner = document.querySelector('[data-testid="family-drawer"] .mat-drawer-inner-container') as HTMLElement;
      inner.scrollTop = 40;
      return {
        overflowY: getComputedStyle(inner).overflowY,
        clientHeight: inner.clientHeight,
        scrollHeight: inner.scrollHeight,
        scrolled: inner.scrollTop,
      };
    });
    expect(drawer.overflowY).toBe('auto');
    expect(drawer.scrollHeight).toBeGreaterThan(drawer.clientHeight);
    expect(drawer.scrolled).toBeGreaterThan(0);
  });

  test('search field has a leading icon and quiet muted resting state while keeping focus outline', async ({ page }) => {
    const icon = page.locator('.family-trees-search mat-icon');
    await expect(icon).toBeVisible();
    await expect(icon).toHaveText('search');

    const rest = await page.evaluate(() => {
      const wrapper = document.querySelector('.family-trees-search .mat-mdc-text-field-wrapper') as HTMLElement;
      const leading = document.querySelector('.family-trees-search .mdc-notched-outline__leading') as HTMLElement;
      const trailing = document.querySelector('.family-trees-search .mdc-notched-outline__trailing') as HTMLElement;
      return {
        bg: getComputedStyle(wrapper).backgroundColor,
        leading: getComputedStyle(leading).borderTopColor,
        trailing: getComputedStyle(trailing).borderTopColor,
      };
    });
    expect(rest.bg).toBe('rgb(235, 237, 240)');
    expect(rest.leading).toBe('rgba(0, 0, 0, 0)');
    expect(rest.trailing).toBe('rgba(0, 0, 0, 0)');

    await page.getByTestId('family-search').focus();
    const focus = await page.evaluate(() => {
      const leading = document.querySelector('.family-trees-search .mdc-notched-outline__leading') as HTMLElement;
      return getComputedStyle(leading).borderTopColor;
    });
    expect(focus).toBe('rgb(39, 116, 74)');
  });

  test('keeps type hierarchy and floors micro-type at 12px with ink-2 labels', async ({ page }) => {
    const hierarchy = await page.evaluate(() => {
      const size = (sel: string) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        return el ? Number.parseFloat(getComputedStyle(el).fontSize) : null;
      };
      return {
        pageTitle: size('.page-toolbar-title'),
        branchTitle: size('.family-head-name'),
      };
    });
    expect(hierarchy.pageTitle).toBe(20);
    expect(hierarchy.branchTitle).toBe(18);

    await page.getByTestId('family-root-fa-1').click();
    await expect(page.getByTestId('family-panel')).toBeVisible();
    const micro = await page.evaluate(() => {
      const size = (sel: string) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        return el ? Number.parseFloat(getComputedStyle(el).fontSize) : null;
      };
      const color = (sel: string) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        return el ? getComputedStyle(el).color : null;
      };
      return {
        panelTitle: size('.family-panel-name .person-detail-name'),
        lifeLabel: size('.life-row .label'),
        sectionTitle: size('.detail-section h3'),
        marry: size('.spouse-row .marry'),
        years: size('.p-years'),
        lifeLabelColor: color('.life-row .label'),
        marryColor: color('.spouse-row .marry'),
      };
    });
    expect(micro.panelTitle).toBe(24);
    expect(micro.panelTitle!).toBeGreaterThan(hierarchy.pageTitle!);
    for (const value of [micro.lifeLabel, micro.sectionTitle, micro.marry, micro.years]) {
      expect(value).not.toBeNull();
      expect(value!).toBeGreaterThanOrEqual(12);
    }
    expect(micro.lifeLabelColor).toBe('rgb(91, 100, 112)');
    expect(micro.marryColor).toBe('rgb(91, 100, 112)');
  });

  test('shows brand ink, weight, underline and a neutral pinned highlight on the selected tree person', async ({ page }) => {
    const button = page.getByTestId('family-unit-fa-3');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');

    const selected = await button.locator('.nm').evaluate((el) => {
      const s = getComputedStyle(el);
      return { color: s.color, weight: s.fontWeight, decoration: s.textDecorationLine };
    });
    expect(selected).toEqual({ color: 'rgb(39, 116, 74)', weight: '700', decoration: 'underline' });

    const background = (testId: string) =>
      page.getByTestId(testId).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await background('family-node-fa-3')).toBe('rgb(235, 237, 240)');

    await page.getByTestId('family-unit-fb-1').click();
    await expect(page.getByTestId('family-unit-fb-1')).toHaveAttribute('aria-pressed', 'true');
    expect(await background('family-node-fb-1')).toBe('rgb(235, 237, 240)');
    expect(await background('family-node-fa-3')).toBe('rgba(0, 0, 0, 0)');
  });

  test('at 390px the context band stays compact and groups each root with its ampersand', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/family-trees/archive-1');
    await expect(page.getByTestId('family-chart')).toBeVisible();
    await expect(page.getByTestId('family-hint')).toHaveText('Select a name for details.');

    const layout = await page.evaluate(() => {
      const rect = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height };
      };
      const items = Array.from(document.querySelectorAll('.root-item')).map((item) => {
        const itemBox = item.getBoundingClientRect();
        const button = item.querySelector('.root-btn');
        const join = item.querySelector('.root-join');
        return {
          whiteSpace: getComputedStyle(item).whiteSpace,
          hasButton: !!button,
          hasJoin: !!join,
          joinFirst: !join || item.firstElementChild === join,
          joinBeforeButton: !join || !button || join.getBoundingClientRect().right <= button.getBoundingClientRect().left + 1,
          buttonLast: !!button && item.lastElementChild === button,
          joinsInside: Array.from(item.querySelectorAll('.root-join')).every((joinEl) => {
            const joinBox = joinEl.getBoundingClientRect();
            return joinBox.top >= itemBox.top - 1 && joinBox.bottom <= itemBox.bottom + 1;
          }),
        };
      });
      return {
        items,
        roots: rect(document.querySelector('.roots')),
        label: rect(document.querySelector('.roots-label')),
        firstItem: rect(document.querySelector('.root-item')),
        firstBranch: rect(document.querySelector('.family-branch')),
        branchTitle: Number.parseFloat(getComputedStyle(document.querySelector('.family-head-name') as HTMLElement).fontSize),
        pageTitle: Number.parseFloat(getComputedStyle(document.querySelector('.page-toolbar-title') as HTMLElement).fontSize),
        inputFont: getComputedStyle(document.querySelector('[data-testid="family-search"]') as HTMLElement).fontSize,
        memberCountFont: Number.parseFloat(getComputedStyle(document.querySelector('.member-count') as HTMLElement).fontSize),
        overflow: {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        },
      };
    });

    expect(layout.items).toEqual([
      { whiteSpace: 'nowrap', hasButton: true, hasJoin: false, joinFirst: true, joinBeforeButton: true, buttonLast: true, joinsInside: true },
      { whiteSpace: 'nowrap', hasButton: true, hasJoin: true, joinFirst: true, joinBeforeButton: true, buttonLast: true, joinsInside: true },
    ]);
    expect(layout.roots!.height).toBeLessThanOrEqual(48);
    expect(layout.label!.top).toBeLessThan(layout.firstItem!.bottom);
    expect(layout.label!.bottom).toBeGreaterThan(layout.firstItem!.top);
    expect(layout.firstBranch!.top).toBeLessThanOrEqual(305);
    expect(layout.branchTitle).toBe(17);
    expect(layout.pageTitle).toBe(20);
    expect(layout.inputFont).toBe('16px');
    expect(layout.memberCountFont).toBe(13);
    expect(layout.overflow.scrollWidth).toBeLessThanOrEqual(layout.overflow.clientWidth);
  });

  test('selecting a person fills the panel with their name and labelled fields', async ({ page }) => {
    const chartTracks = () => page.locator('.family-chart').evaluate(
      el => getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length,
    );
    expect(await chartTracks()).toBe(3);
    // fa-1 heads the founding couple in the roots row.
    await page.getByTestId('family-root-fa-1').click();
    await expect(page.getByTestId('family-root-fa-1')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('family-root-fa-2')).toHaveAttribute('aria-pressed', 'false');
    const panel = page.getByTestId('family-panel');
    await expect(panel).toContainText('Ferdinand Fern');
    await expect(panel).toBeFocused();
    // The side drawer pushes content, but the chart keeps its three fixed
    // columns so cards resize smoothly instead of snapping to two tracks.
    expect(await chartTracks()).toBe(3);
    await expect(panel).toHaveAttribute('role', 'dialog');
    await expect(panel).not.toHaveAttribute('aria-modal');
    await expect(page.getByTestId('family-panel-birth')).toContainText('January 5, 1901');
    await expect(page.getByTestId('family-panel-occupation')).toContainText('Farrier');
    await expect(page.getByTestId('family-panel-note')).toContainText('notebook');
    await expect(page.getByTestId('family-hint')).toHaveCount(0);

    // The X in the top-right closes the panel and hides it again.
    await expect(page.getByTestId('family-panel-close')).toBeVisible();
    await page.getByTestId('family-panel-close').click();
    await expect(page.getByTestId('family-panel')).toHaveCount(0);
    await expect(page.getByTestId('family-hint')).toBeVisible();
    await expect(page.getByTestId('family-root-fa-1')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('family-root-fa-1')).toBeFocused();
  });

  test('shows exact dates and places for every person', async ({ page }) => {
    const treeNode = page.getByTestId('family-node-fa-7');
    await expect(treeNode).toContainText('Freya Fern');
    await expect(treeNode).not.toContainText('Lovisa');
    await page.getByTestId('family-unit-fa-7').click();
    const panel = page.getByTestId('family-panel');
    await expect(panel.locator('.family-panel-name')).toContainText('Freya Lovisa Fern');
    await expect(panel.locator('.p-years')).toContainText('1975');
    const birth = page.getByTestId('family-panel-birth');
    await expect(birth).toBeVisible();
    await expect(birth).toContainText('May 5, 1975');
    await expect(birth).toContainText('Foxglove');

    await page.getByTestId('family-root-fa-1').click();
    await expect(page.getByTestId('family-panel-birth')).toContainText('January 5, 1901');
  });

  test('re-selects a relative from the panel and closes on Escape', async ({ page }) => {
    await page.getByTestId('family-root-fa-1').click();
    const panel = page.getByTestId('family-panel');
    await expect(panel).toContainText('Ferdinand Fern');
    await expect(panel).toHaveAttribute('role', 'dialog');

    const lineageNames = panel.getByTestId('family-panel-lineage').locator('.person-name');
    // Spouse-surname dedupe renders the root's span as just "Ferdinand".
    await expect(lineageNames.filter({ hasText: 'Ferdinand' })).toHaveAttribute('aria-pressed', 'true');

    const felix = panel.getByTestId('family-panel-lineage').getByRole('button', { name: 'Felix Fern' });
    await felix.focus();
    await felix.click();
    await expect(panel.locator('.family-panel-name')).toContainText('Felix Fern');
    await expect(lineageNames.filter({ hasText: 'Felix Fern' })).toHaveAttribute('aria-pressed', 'true');
    await expect(lineageNames.filter({ hasText: 'Ferdinand' })).toHaveAttribute('aria-pressed', 'false');

    // Focus stays inside the panel, so Escape reaches the panel's keydown handler.
    await page.getByTestId('family-panel-close').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('family-panel')).toHaveCount(0);
    await expect(page.getByTestId('family-root-fa-1')).toBeFocused();
  });

  test('closes on Escape while focus is outside the panel and returns focus to the trigger', async ({ page }) => {
    const trigger = page.getByTestId('family-root-fa-1');
    await trigger.click();
    await expect(page.getByTestId('family-panel')).toContainText('Ferdinand Fern');

    const search = page.getByLabel('Search');
    await search.focus();
    await expect(search).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('family-panel')).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('search filters branches live and clearing restores them', async ({ page }) => {
    const search = page.getByLabel('Search');
    await expect(search).toBeVisible();
    await search.fill('Faron');
    await expect(page.getByTestId('family-unit-fa-6')).toBeVisible();
    await expect(page.getByTestId('family-branch-fb-1')).toHaveCount(0);
    await expect(page.getByTestId('family-search-status')).toBeVisible();
    await expect(page.getByTestId('family-search-status')).toContainText('1 matching branch');

    await search.fill('');
    await expect(page.getByTestId('family-branch-fb-1')).toBeVisible();
    await expect(page.getByTestId('family-search-status')).toHaveCount(0);

    await search.fill('zzznope');
    await expect(page.locator('.no-results-message')).toBeVisible();
    await expect(page.getByTestId('family-search-status')).toContainText('0 matching branches');
  });

  test('ArrowRight and ArrowLeft move the selection and focus', async ({ page }) => {
    await page.getByTestId('family-unit-fa-3').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(':focus')).toHaveAttribute('data-person', 'fa-5');
    await expect(page.getByTestId('family-panel')).toHaveCount(0);

    await page.keyboard.press('ArrowUp');
    await expect(page.locator(':focus')).toHaveAttribute('data-person', 'fa-3');

    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('family-spouse-fa-5')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('family-spouse-fa-5')).toBeFocused();
    await expect(page.getByTestId('family-panel')).toContainText('Florence Firth');

    await page.getByTestId('family-spouse-fa-5').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('family-unit-fa-3')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('family-panel')).toContainText('Felix Fern');
  });

  test('at 390x844 the panel opens as an overlay drawer with a backdrop and no overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/family-trees/archive-1');
    await expect(page.getByTestId('family-chart')).toBeVisible();
    await page.getByTestId('family-root-fa-1').click();

    await expect(page.getByTestId('family-drawer')).toBeVisible();
    const panel = page.getByTestId('family-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute('role', 'dialog');
    await expect(panel).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('.mat-drawer-backdrop.mat-drawer-shown')).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

    // Click the visible backdrop strip left of the drawer: its center point sits
    // under the drawer panel, so a default center click never hits the backdrop.
    await page.locator('.mat-drawer-backdrop.mat-drawer-shown').click({ position: { x: 12, y: 320 } });
    await expect(page.getByTestId('family-chart')).toBeVisible();
    await expect(page.getByTestId('family-panel')).toHaveCount(0);
  });

  test('side drawer fits every seeded person at desktop and 390px without horizontal overflow', async ({ page }) => {
    const archive = await readDb<{ people: Record<string, unknown> }>('familyTrees/archive-1');
    const ids = Object.keys(archive?.people ?? {});
    expect(ids.length).toBeGreaterThan(0);

    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await page.goto('/family-trees/archive-1');
      await expect(page.getByTestId('family-chart')).toBeVisible();

      for (const id of ids) {
        const chartControl = page.locator(`[data-person="${id}"]`).first();
        const trigger = (await chartControl.count()) > 0
          ? chartControl
          : page.getByTestId(`family-root-${id}`);
        await trigger.click();
        await expect(page.getByTestId('family-panel')).toBeVisible();
        await expectDrawerFits(page);
        await page.getByTestId('family-panel-close').click();
        await expect(page.getByTestId('family-panel')).toHaveCount(0);
      }
    }
  });

  test('side drawer wraps long names, places, notes and deep lineage without clipping', async ({ page }) => {
    const saved = await readDb<Record<string, any>>('familyTrees');
    const longToken = 'Llanfairpwllgwyngyll'.repeat(6);
    try {
      const mutated = JSON.parse(JSON.stringify(saved));
      const people = mutated['archive-1'].people;
      people['fa-1'].given = `${people['fa-1'].given}${longToken}`;
      people['fa-1'].name = `${people['fa-1'].given} ${people['fa-1'].surname}`;
      people['fa-7'].given = `${people['fa-7'].given}${longToken}`;
      people['fa-7'].name = `${people['fa-7'].given} ${people['fa-7'].surname}`;
      people['fa-3'].birthPlace = longToken;
      people['fa-3'].occupation = longToken;
      people['fa-3'].note = `A${longToken}`;
      await writeDb('familyTrees', mutated);

      for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(viewport);
        await page.goto('/family-trees/archive-1');
        await expect(page.getByTestId('family-chart')).toBeVisible();

        await page.getByTestId('family-root-fa-1').click();
        await expect(page.getByTestId('family-panel')).toContainText('Ferdinand');
        await expectDrawerFits(page);
        await page.getByTestId('family-panel-close').click();
        await expect(page.getByTestId('family-panel')).toHaveCount(0);

        await page.getByTestId('family-unit-fa-3').click();
        await expect(page.getByTestId('family-panel-note')).toBeVisible();
        await expectDrawerFits(page);
        await page.getByTestId('family-panel-close').click();
        await expect(page.getByTestId('family-panel')).toHaveCount(0);
      }
    } finally {
      await writeDb('familyTrees', saved);
    }
  });

  test('shows the standard Data & Privacy link instead of a custom removal footer', async ({ page }) => {
    await expect(page.locator('.family-trees-footer')).toHaveCount(0);
    const link = page.getByTestId('data-privacy-link');
    await expect(link).toBeVisible();
    await expect(link).toHaveText('Data & Privacy');
    await link.click();
    const dialog = page.getByTestId('data-privacy-dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
  });

  test('shows the unavailable state for an unpublished family', async ({ page }) => {
    await page.goto('/family-trees/wolf');
    const empty = page.getByTestId('family-trees-empty');
    await expect(empty).toBeVisible();
    await expect(page.locator('[role="status"]').filter({ hasText: 'This family archive is not available' })).toBeVisible();
    await expect(page.getByTestId('family-chart')).toHaveCount(0);
    await expect(page.getByTestId('family-skeleton')).toHaveCount(0);
    await expect(page.locator('app-page-toolbar')).toHaveCount(0);
  });

  test('shows the unavailable state for a missing family', async ({ page }) => {
    await page.goto('/family-trees/nosuch');
    const empty = page.getByTestId('family-trees-empty');
    await expect(empty).toBeVisible();
    await expect(page.locator('[role="status"]').filter({ hasText: 'This family archive is not available' })).toBeVisible();
    await expect(page.getByTestId('family-chart')).toHaveCount(0);
    await expect(page.getByTestId('family-skeleton')).toHaveCount(0);
    await expect(page.locator('app-page-toolbar')).toHaveCount(0);
  });
});

test.describe('mobile touch targets', () => {
  test('standard privacy link and tree controls clear their touch targets at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'user');
    await page.goto('/family-trees/archive-1');
    await expect(page.getByTestId('family-chart')).toBeVisible();
    await expectMinTouchTarget(page, '[data-testid="data-privacy-link"]');
    await expectMinTouchTarget(page, '.root-btn', 44);
    await expectMinTouchTarget(page, '.blood', 44);
    await expectMinTouchTarget(page, '.namebtn', 44);

    await page.goto('/family-trees');
    await expect(page.getByTestId('family-tree-card-archive-1')).toBeVisible();
    await expectMinTouchTarget(page, '.family-tree-card', 44);
  });

  test('person buttons keep 44px touch targets at tablet width', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await login(page, 'user');
    await page.goto('/family-trees/archive-1');
    await expect(page.getByTestId('family-chart')).toBeVisible();
    await expectMinTouchTarget(page, '.blood', 44);
    await expectMinTouchTarget(page, '.namebtn', 44);
  });
});
