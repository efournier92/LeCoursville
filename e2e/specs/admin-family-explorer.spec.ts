import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { readDb, writeDb, deleteDb } from '../helpers/admin-db';
import { uidForEmail } from '../helpers/rules';
import { EXAMPLE_ARCHIVE, WOLF_ARCHIVE } from '../../scripts/e2e/seed-fixtures.mjs';

// Two-person blob satisfying parseFamilyPeople; ids are unique to this spec.
const uploadJson = JSON.stringify([
  { id: 'tx-1', given: 'Tessa', surname: 'Transplant', name: 'Tessa Transplant' },
  { id: 'tx-2', given: 'Theo', surname: 'Transplant', name: 'Theo Transplant' },
]);

test.describe('admin family explorer', () => {
  test.afterEach(async () => {
    await deleteDb('familyExplorer/test-family');
    await writeDb('familyExplorer/wolf/published', false);
  });

  test('renders the toolbar and single Archives card with the shared stack and Title Case copy', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-explorer');
    await expect(page.getByTestId('archive-row-archive-1')).toBeVisible();

    await expect(page.locator('.admin-surface')).toHaveCount(1);
    await expect(page.locator('.page-toolbar-title')).toHaveText('Family Explorer');
    await expect(page.locator('.page-toolbar-meta')).toHaveText(/\d+ archives?/);
    await expect(page.locator('.admin-intro')).toHaveCount(0);
    await expect(page.locator('.admin-card-title')).toHaveText(['Archives']);
    await expect(page.getByRole('button', { name: 'New Archive' })).toBeVisible();
    await expect(page.getByTestId('admin-family-search')).toBeVisible();

    await page.getByRole('button', { name: 'New Archive' }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog.getByLabel('Family ID')).toBeVisible();
    await expect(dialog.getByLabel('Title')).toBeVisible();
    await expect(dialog.getByTestId('archive-json-input')).toBeVisible();
    await expect(dialog.getByRole('switch', { name: 'Published', exact: true })).toBeVisible();
    await expect(dialog.getByTestId('archive-confirm')).toHaveText('Confirm Upload');
    await dialog.getByTestId('archive-cancel').click();
    await expect(dialog).toBeHidden();

    const filter = page.getByTestId('admin-family-search');
    await filter.fill('zzz-nonsense');
    await expect(page.getByTestId('archive-empty')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filter' }).click();
    await expect(page.getByTestId('archive-row-archive-1')).toBeVisible();
  });

  test('publish toggle flips the switch and the stored flag', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-explorer');

    const toggle = page.getByRole('switch', { name: 'Publish Wolf Family' });
    await expect(page.getByTestId('archive-row-wolf')).toContainText('Not yet updated');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(await readDb('familyExplorer/wolf/published')).toBe(true);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(await readDb('familyExplorer/wolf/published')).toBe(false);
  });

  test('upload Published switch persists on the new archive', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-explorer');
    await page.getByRole('button', { name: 'New Archive' }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('Family ID').fill('test-family');
    await dialog.getByLabel('Title').fill('Test');
    await dialog.getByTestId('archive-json-input').fill(uploadJson);

    const published = dialog.getByRole('switch', { name: 'Published', exact: true });
    await expect(published).toHaveAttribute('aria-checked', 'false');
    await published.click();
    await expect(published).toHaveAttribute('aria-checked', 'true');

    await dialog.getByTestId('archive-confirm').click();
    await expect(page.getByTestId('archive-success')).toBeVisible();
    expect(await readDb('familyExplorer/test-family/published')).toBe(true);
  });

  test('upload shows a live status banner and adds the new row', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-explorer');
    await page.getByRole('button', { name: 'New Archive' }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('Family ID').fill('test-family');
    await dialog.getByLabel('Title').fill('Test');
    await dialog.getByTestId('archive-json-input').fill(uploadJson);
    await expect(dialog.getByTestId('archive-preview-count')).toHaveText('2 people');

    await dialog.getByTestId('archive-confirm').click();

    const banner = page.getByTestId('archive-success');
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute('role', 'status');
    await expect(banner).toBeFocused();
    await expect(banner).toContainText('Uploaded the Test archive with 2 people.');

    const row = page.getByTestId('archive-row-test-family');
    await expect(row).toBeVisible();
    await expect(row).toContainText('Test');
  });

  test('an invalid slug shows an inline error and blocks the upload', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-explorer');

    const before = await readDb('familyExplorer');
    await page.getByRole('button', { name: 'New Archive' }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();
    // Wait out the dialog entrance scale before measuring the error banner geometry.
    await expect(page.locator('.mat-mdc-dialog-surface')).toHaveCSS('transform', 'none');
    await dialog.getByLabel('Family ID').fill('Bad Slug!');
    await dialog.getByLabel('Title').fill('Bad');
    await dialog.getByTestId('archive-json-input').fill(uploadJson);

    const error = dialog.getByTestId('archive-form-error');
    await expect(error).toContainText(
      'Family ID must be lowercase letters, numbers, and dashes.',
    );
    await expect(error).toHaveAttribute('role', 'alert');
    await expect(error).toHaveCSS('display', 'flex');
    await expect(error).toHaveCSS('align-items', 'flex-start');
    await expect(error).toHaveCSS('gap', '8px');
    const icon = error.locator('mat-icon');
    await expect(icon).toHaveCSS('font-size', '20px');
    await expect(icon).toHaveCSS('height', '20px');
    await expect(icon).toHaveCSS('margin-top', '1px');
    const offset = await error.evaluate((banner) => {
      const glyph = banner.querySelector('mat-icon')!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(banner.lastChild as Node);
      const text = range.getBoundingClientRect();
      return Math.abs((glyph.top + glyph.height / 2) - (text.top + text.height / 2));
    });
    expect(offset, 'icon and message vertical centers').toBeLessThanOrEqual(2);
    await expect(dialog.getByTestId('archive-confirm')).toBeDisabled();
    expect(await readDb('familyExplorer')).toEqual(before);
  });

  test('re-uploading a published archive keeps it published', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-explorer');
    await expect(page.getByTestId('archive-row-archive-1')).toBeVisible();

    const archive1 = EXAMPLE_ARCHIVE(Date.now(), 'seed-fixture');
    await page.getByRole('button', { name: 'New Archive' }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Family ID').fill('archive-1');
    await dialog.getByLabel('Title').fill('Example Family');
    await expect(dialog.getByRole('switch', { name: 'Published', exact: true })).toHaveAttribute('aria-checked', 'true');
    await dialog
      .getByTestId('archive-json-input')
      .fill(JSON.stringify({ people: Object.values(archive1.people) }));
    await expect(dialog.getByTestId('archive-preview-count')).toHaveText('9 people');

    try {
      await dialog.getByTestId('archive-confirm').click();
      await expect(page.getByTestId('archive-success')).toBeVisible();

      const toggle = page.getByRole('switch', { name: 'Publish Example Family' });
      await expect(toggle).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('archive-row-archive-1')).toContainText('Example Family');
    } finally {
      await writeDb('familyExplorer/archive-1', EXAMPLE_ARCHIVE(Date.now(), 'seed-fixture'));
    }
  });

  test('shows the empty state inside the Archives card when no archives exist', async ({ page }) => {
    await deleteDb('familyExplorer');
    try {
      await login(page, 'admin');
      await page.goto('/admin/family-explorer');
      const archivesCard = page.locator('mat-card', { hasText: 'Archives' });
      await expect(archivesCard.getByTestId('archive-empty')).toBeVisible();
    } finally {
      // family-explorer.spec.ts runs after this file and needs both archives
      // restored exactly as the seed wrote them (archive-1 full, wolf sans updatedAt).
      const adminUid = await uidForEmail('admin@e2e.local');
      await writeDb('familyExplorer', {
        'archive-1': EXAMPLE_ARCHIVE(Date.now(), adminUid),
        wolf: WOLF_ARCHIVE(adminUid),
      });
    }
  });
});
