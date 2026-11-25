import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';

const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
];

test.describe('mobile page toolbar polish', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');
    await expect(page.locator('.people-container')).toBeVisible();
  });

  for (const viewport of VIEWPORTS) {
    test(`title spacing and full-width filter field at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);

      const title = page.locator('app-page-toolbar .page-toolbar-title');
      await expect(title).toHaveText('People');
      const titlePaddingBottom = await title.evaluate(
        (el) => Number.parseFloat(getComputedStyle(el).paddingBottom),
      );
      expect(titlePaddingBottom).toBeGreaterThanOrEqual(8);

      const field = page.locator('app-page-toolbar .filter-people-form-field');
      const content = page.locator('app-page-toolbar .page-toolbar-content');
      await expect(field).toBeVisible();
      const fieldBox = await field.boundingBox();
      const contentBox = await content.boundingBox();
      expect(fieldBox).not.toBeNull();
      expect(contentBox).not.toBeNull();
      // Full-width: the field spans the toolbar content column within a 2px
      // sub-pixel tolerance.
      expect(contentBox!.width - fieldBox!.width).toBeLessThanOrEqual(2);
    });
  }
});

test.describe('mobile admin people toolbar polish', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, 'admin');
  });

  for (const viewport of VIEWPORTS) {
    test(`sort control spans the filter row at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/admin/people');

      const sort = page.locator('.admin-sort-control');
      await expect(sort).toBeVisible();

      const content = page.locator('app-page-toolbar .page-toolbar-content');
      const sortBox = await sort.boundingBox();
      const contentBox = await content.boundingBox();
      expect(sortBox).not.toBeNull();
      expect(contentBox).not.toBeNull();
      // The sort pill group spans the row instead of hugging its content at ~55%.
      expect(Math.abs(sortBox!.width - contentBox!.width)).toBeLessThanOrEqual(2);

      const direction = page.locator('[data-testid="admin-people-sort-direction"]');
      const directionBox = await direction.boundingBox();
      expect(directionBox).not.toBeNull();
      // Touch target floor for the direction toggle.
      expect(directionBox!.height).toBeGreaterThanOrEqual(44);
    });
  }

  test('no horizontal overflow at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });

    await page.goto('/people');
    await expect(page.locator('.people-container')).toBeVisible();
    const memberFits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(memberFits).toBe(true);

    await page.goto('/admin/people');
    await expect(page.locator('[data-testid="admin-people-filter"]')).toBeVisible();
    const adminFits = await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
    expect(adminFits).toBe(true);
  });
});
