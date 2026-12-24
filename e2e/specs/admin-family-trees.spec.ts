import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { readDb, writeDb, deleteDb } from '../helpers/admin-db';
import { uidForEmail } from '../helpers/rules';
import { EXAMPLE_ARCHIVE, WOLF_ARCHIVE, treeIndexEntry } from '../../scripts/e2e/seed-fixtures.mjs';

// Two-person blob satisfying parseFamilyPeople; ids are unique to this spec.
const uploadJson = JSON.stringify([
  { id: 'tx-1', given: 'Tessa', surname: 'Transplant', name: 'Tessa Transplant' },
  { id: 'tx-2', given: 'Theo', surname: 'Transplant', name: 'Theo Transplant' },
]);

test.describe('admin family trees', () => {
  test.afterEach(async () => {
    await deleteDb('familyTrees/test-family');
    await deleteDb('familyTreeIndex/test-family');
    await writeDb('familyTrees/wolf/published', false);
  });

  test('legacy admin link redirects to the Family Trees page', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-explorer?legacy=1');
    await expect(page).toHaveURL('/admin/family-trees?legacy=1');
    await expect(page.locator('.page-toolbar-title')).toHaveText('Family Trees');
    await expect(page.getByTestId('archive-row-archive-1')).toBeVisible();
  });

  test('renders the toolbar and single Archives card with the shared stack and Title Case copy', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-trees');
    await expect(page.getByTestId('archive-row-archive-1')).toBeVisible();

    await expect(page.locator('.admin-surface')).toHaveCount(1);
    await expect(page.locator('.page-toolbar-title')).toHaveText('Family Trees');
    await expect(page.locator('.page-toolbar-meta')).toHaveText(/\d+ archives?/);
    await expect(page.locator('.admin-intro')).toHaveCount(0);
    await expect(page.locator('.admin-card-title')).toHaveText(['Trees']);
    await expect(page.getByRole('button', { name: 'New Tree' })).toBeVisible();
    await expect(page.getByTestId('admin-family-search')).toBeVisible();

    const openLink = page.getByTestId('archive-open-archive-1');
    await expect(openLink).toHaveAttribute('href', '/family-trees/archive-1');
    await expect(openLink).toHaveAttribute('target', '_blank');

    await page.getByRole('button', { name: 'New Tree' }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog.getByLabel('Family Slug')).toBeVisible();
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

  test('published state in the table is a read-only status indicator', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-trees');

    await expect(
      page.getByTestId('archive-row-archive-1').locator('td[data-label="Updated"]'),
    ).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);
    await expect(page.getByTestId('archive-row-wolf')).toContainText('Not yet updated');
    const unpublished = page.getByTestId('archive-published-wolf');
    await expect(unpublished).toHaveText('No');
    await expect(unpublished).not.toHaveClass(/publish-state--published/);
    await unpublished.click();
    const editDialog = page.locator('mat-dialog-container');
    await expect(editDialog.locator('.app-dialog-title')).toContainText('Edit Tree');
    await expect(editDialog.getByLabel('Family Slug')).toHaveValue('wolf');
    expect(await readDb('familyTrees/wolf/published')).toBe(false);
    await editDialog.getByTestId('archive-cancel').click();
    await expect(editDialog).toBeHidden();

    const published = page.getByTestId('archive-published-archive-1');
    await expect(published).toHaveText('Yes');
    await expect(published).toHaveClass(/publish-state--published/);
    await expect(page.getByRole('switch', { name: /Publish/ })).toHaveCount(0);
    await expect(page.locator('td[data-label="Published"] button')).toHaveCount(0);
  });

  test('upload Published switch persists on the new archive', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-trees');
    await page.getByRole('button', { name: 'New Tree' }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('Family Slug').fill('test-family');
    await dialog.getByLabel('Title').fill('Test');
    await dialog.getByTestId('archive-json-input').fill(uploadJson);

    const published = dialog.getByRole('switch', { name: 'Published', exact: true });
    await expect(published).toHaveAttribute('aria-checked', 'false');
    await published.click();
    await expect(published).toHaveAttribute('aria-checked', 'true');

    await dialog.getByTestId('archive-confirm').click();
    await expect(page.getByTestId('archive-success')).toBeVisible();
    expect(await readDb('familyTrees/test-family/published')).toBe(true);
  });

  test('upload shows a live status banner and adds the new row', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-trees');
    await page.getByRole('button', { name: 'New Tree' }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('Family Slug').fill('test-family');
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

  test('a missing slug shows an inline error and blocks the upload', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-trees');

    const before = await readDb('familyTrees');
    await page.getByRole('button', { name: 'New Tree' }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();
    // Wait out the dialog entrance scale before measuring the error banner geometry.
    await expect(page.locator('.mat-mdc-dialog-surface')).toHaveCSS('transform', 'none');
    await dialog.getByLabel('Title').fill('Bad');
    await dialog.getByTestId('archive-json-input').fill(uploadJson);

    const error = dialog.getByTestId('archive-form-error');
    await expect(error).toContainText(
      'Family Slug must be lowercase letters, numbers, and dashes.',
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
    expect(await readDb('familyTrees')).toEqual(before);
  });

  test('normalizes the Family Slug and switches the dialog title between New Tree and Edit Tree', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-trees');

    await page.getByRole('button', { name: 'New Tree' }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.app-dialog-title')).toContainText('New Tree');

    const slug = dialog.getByLabel('Family Slug');
    await slug.fill('  My Tree!! ');
    await expect(slug).toHaveValue('my-tree');

    await slug.fill('Bad Slug!');
    await expect(slug).toHaveValue('bad-slug');

    await slug.fill('archive-1');
    await expect(dialog.locator('.app-dialog-title')).toContainText('Edit Tree');

    await slug.fill('Another_Tree');
    await expect(slug).toHaveValue('another-tree');
    await expect(dialog.locator('.app-dialog-title')).toContainText('New Tree');

    await dialog.getByTestId('archive-cancel').click();
    await expect(dialog).toBeHidden();
  });

  test('clicking an archive row opens Edit Tree prefilled and saves changes', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-trees');
    const row = page.getByTestId('archive-row-archive-1');
    await expect(row).toBeVisible();

    await row.focus();
    await page.keyboard.press('Enter');
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog.locator('.app-dialog-title')).toContainText('Edit Tree');
    await dialog.getByTestId('archive-cancel').click();
    await expect(dialog).toBeHidden();

    await row.locator('td[data-label="Title"]').click();
    await expect(dialog.locator('.app-dialog-title')).toContainText('Edit Tree');
    await expect(dialog.getByLabel('Family Slug')).toHaveValue('archive-1');
    await expect(dialog.getByLabel('Title')).toHaveValue('Example Family');
    await expect(dialog.getByRole('switch', { name: 'Published', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog.getByTestId('archive-json-input')).not.toHaveValue('');
    await expect(dialog.getByTestId('archive-preview-count')).toHaveText('10 people');

    try {
      await dialog.getByLabel('Title').fill('Edited Family');
      await dialog.getByTestId('archive-confirm').click();
      const banner = page.getByTestId('archive-success');
      await expect(banner).toBeVisible();
      await expect(banner).toContainText('Edited Family');
      await expect(row).toContainText('Edited Family');
      expect(await readDb('familyTrees/archive-1/title')).toBe('Edited Family');
      expect(await readDb('familyTreeIndex/archive-1/title')).toBe('Edited Family');
    } finally {
      const restored = EXAMPLE_ARCHIVE(Date.now(), 'seed-fixture');
      await writeDb('familyTrees/archive-1', restored);
      await writeDb('familyTreeIndex/archive-1', treeIndexEntry(restored));
    }
  });

  test('re-uploading a published archive keeps it published', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/family-trees');
    await expect(page.getByTestId('archive-row-archive-1')).toBeVisible();

    const archive1 = EXAMPLE_ARCHIVE(Date.now(), 'seed-fixture');
    await page.getByRole('button', { name: 'New Tree' }).click();
    const dialog = page.locator('mat-dialog-container');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Family Slug').fill('archive-1');
    await dialog.getByLabel('Title').fill('Example Family');
    await expect(dialog.getByRole('switch', { name: 'Published', exact: true })).toHaveAttribute('aria-checked', 'true');
    await dialog
      .getByTestId('archive-json-input')
      .fill(JSON.stringify({ people: Object.values(archive1.people) }));
    await expect(dialog.getByTestId('archive-preview-count')).toHaveText('10 people');

    try {
      await dialog.getByTestId('archive-confirm').click();
      await expect(page.getByTestId('archive-success')).toBeVisible();

      const state = page.getByTestId('archive-published-archive-1');
      await expect(state).toHaveText('Yes');
      await expect(page.getByTestId('archive-row-archive-1')).toContainText('Example Family');
    } finally {
      const restored = EXAMPLE_ARCHIVE(Date.now(), 'seed-fixture');
      await writeDb('familyTrees/archive-1', restored);
      await writeDb('familyTreeIndex/archive-1', treeIndexEntry(restored));
    }
  });

  test('shows the empty state inside the Family Trees card when no archives exist', async ({ page }) => {
    await deleteDb('familyTrees');
    try {
      await login(page, 'admin');
      await page.goto('/admin/family-trees');
      const archivesCard = page.locator('mat-card', { hasText: 'Trees' });
      await expect(archivesCard.getByTestId('archive-empty')).toBeVisible();
    } finally {
      // family-trees.spec.ts runs after this file and needs both archives
      // restored exactly as the seed wrote them (archive-1 full, wolf sans updatedAt).
      const adminUid = await uidForEmail('admin@e2e.local');
      await writeDb('familyTrees', {
        'archive-1': EXAMPLE_ARCHIVE(Date.now(), adminUid),
        wolf: WOLF_ARCHIVE(adminUid),
      });
    }
  });
});
