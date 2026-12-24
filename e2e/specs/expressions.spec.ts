import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { readDb, writeDb, deleteDb } from '../helpers/admin-db';

const CREATED_TITLE = 'E2E New Expression';
const EDITED_TITLE = 'Make it so — e2e edit';

async function findExpressionId(title: string): Promise<string | null> {
  const messages = (await readDb<Record<string, any>>('messages')) ?? {};
  const found = Object.entries(messages).find(([, message]) => message?.title === title);
  return found?.[0] ?? null;
}

test.describe('expressions', () => {
  test('list renders the 2 seeded expressions', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/expressions');
    await expect(page.getByText('Live long and prosper')).toBeVisible();
    await expect(page.getByText('Make it so')).toBeVisible();
  });

  test('content column fills the page toolbar width beyond the old 640px cap', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/expressions');
    await expect(page.getByText('Live long and prosper')).toBeVisible();
    const listBox = await page.locator('.expressions-list').boundingBox();
    const toolbarBox = await page.locator('app-page-toolbar').boundingBox();
    expect(listBox).not.toBeNull();
    expect(toolbarBox).not.toBeNull();
    expect(listBox!.width).toBeGreaterThan(640);
    expect(Math.abs(listBox!.width - toolbarBox!.width)).toBeLessThanOrEqual(1);
  });

  test('expression with author matching attribution shows each once', async ({ page }) => {
    const seeded = await readDb<Record<string, any>>('messages/expr-1');
    try {
      await writeDb('messages/expr-1', { ...seeded, authorName: 'E2E Family' });
      await login(page, 'admin');
      await page.goto('/expressions');
      const card = page.locator('.expression-card-wrapper', { hasText: 'Live long and prosper' }).first();
      await expect(card.locator('.expression-attribution')).toHaveText('E2E Family');
      await expect(card.locator('.expression-author')).toContainText('2000');
    } finally {
      if (seeded) {
        await writeDb('messages/expr-1', seeded);
      }
    }
  });

  test('create expression: admin creates one via the edit card', async ({ page }) => {
    try {
      await login(page, 'admin');
      await page.goto('/admin/expressions');
      await page.getByRole('button', { name: 'Create Expression' }).click();
      await expect(page.locator('[data-testid="expression-edit-dialog"]')).toBeVisible();
      // Scope to the dialog: getByLabel('Expression') also matches the dialog's
      // own accessible name ("Create Expression").
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Expression').fill(CREATED_TITLE);
      await dialog.getByLabel('Attribution').fill('E2E Family');
      await dialog.getByLabel('Author').fill('E2E Author');
      await dialog.getByLabel('Year Written').fill('2026');
      await dialog.getByLabel('Description').fill('Created by the e2e gate.');
      await dialog.getByRole('button', { name: 'Save' }).click();
      // Wait for the server write before reloading: the card text can come
      // from local state, so only the stored record proves it.
      await expect.poll(() => findExpressionId(CREATED_TITLE)).not.toBeNull();
      await page.reload();
      await expect(page.getByText(CREATED_TITLE)).toBeVisible();
    } finally {
      const createdId = await findExpressionId(CREATED_TITLE);
      if (createdId) {
        await deleteDb(`messages/${createdId}`);
      }
    }
  });

  test('edit expression: change attribution/title, appears updated', async ({ page }) => {
    const seeded = await readDb<Record<string, any>>('messages/expr-2');
    try {
      await login(page, 'admin');
      await page.goto('/admin/expressions');
      const card = page.locator('.expression-card-wrapper', { hasText: 'Make it so' }).first();
      await card.click();
      await expect(page.locator('[data-testid="expression-edit-dialog"]')).toBeVisible();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Expression').fill(EDITED_TITLE);
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect
        .poll(async () => (await readDb<Record<string, any>>('messages/expr-2'))?.title)
        .toBe(EDITED_TITLE);
      await page.reload();
      await expect(page.getByText(EDITED_TITLE)).toBeVisible();
    } finally {
      // Restore the whole seeded record: the update payload rewrites the
      // content fields and the isSaved/isEditable flags together.
      if (seeded) {
        await writeDb('messages/expr-2', seeded);
      }
    }
  });

  test('toolbar shows an item count and no sort control', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/expressions');
    await expect(page.locator('.page-toolbar .page-toolbar-meta')).toContainText(/\d+ items?/);
    await expect(page.locator('.sort-controls, .sort-button, .sort-menu-trigger')).toHaveCount(0);
    await expect(page.locator('app-page-toolbar')).not.toContainText('Sort:');
    await page.getByLabel('Search').fill('zzznope');
    await expect(page.locator('.no-results-message')).toBeVisible();
    await expect(page.locator('.page-toolbar .page-toolbar-meta')).toHaveText('0 items');
    await page.getByLabel('Search').fill('');
    await expect(page.locator('.expression-card-wrapper').first()).toBeVisible();
  });

  test('empty state: nonsense search renders no-results message', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/expressions');
    await page.getByLabel('Search').fill('zzznope');
    await expect(
      page.getByText('We couldn\'t find any expressions matching "zzznope".'),
    ).toBeVisible();
  });

  test('empty state: cold zero expressions shows the empty message, never the skeleton', async ({ page }) => {
    const messages = await readDb('messages');
    try {
      // Delete before the first visit so the component takes the cold read
      // path: no seeded card is loaded first, so a stale loading flag shows.
      await deleteDb('messages');
      await login(page, 'admin');
      await page.goto('/expressions');
      await expect(page.getByText("We couldn't find any expressions.")).toBeVisible();
      await expect(page.locator('.expressions-skeleton')).toHaveCount(0);
    } finally {
      await writeDb('messages', messages);
    }
  });

  test('member read-only: no Create button, no editable card, no edit action', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/expressions');
    await expect(page.getByRole('button', { name: 'Create Expression' })).toHaveCount(0);
    await expect(page.locator('.expression-card-wrapper[role="button"]')).toHaveCount(0);
    await expect(page.locator('.expression-card-wrapper.is-editable')).toHaveCount(0);
    await expect(page.getByTestId('edit-expression')).toHaveCount(0);
    await expect(page.locator('.expression-admin-actions')).toHaveCount(0);
    await expect(page.locator('app-expression-edit')).toHaveCount(0);

    const card = page.locator('.expression-card-wrapper').first();
    await expect(card).toBeVisible();
    await card.click();
    await card.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toHaveCount(0);
  });

  test('admin on the member route sees no create or editable cards', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/expressions');
    await expect(page.getByRole('button', { name: 'Create Expression' })).toHaveCount(0);
    await expect(page.getByTestId('edit-expression')).toHaveCount(0);
    await expect(page.locator('.expression-admin-actions')).toHaveCount(0);
    await expect(page.locator('.expression-card-wrapper[role="button"]')).toHaveCount(0);
    await expect(page.locator('.expression-card-wrapper.is-editable')).toHaveCount(0);
    const card = page.locator('.expression-card-wrapper').first();
    await card.click();
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toHaveCount(0);
  });

  test('admin route shows the Create control and editable cards', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/expressions');
    await expect(page.getByRole('button', { name: 'Create Expression' })).toBeVisible();
    const editable = page.locator('.expression-card-wrapper[role="button"]');
    await expect(editable).toHaveCount(2);
    await expect(
      editable.filter({ hasText: 'Live long and prosper' }),
    ).toHaveAttribute('aria-label', 'Edit Live long and prosper');
    await expect(page.getByTestId('edit-expression')).toHaveCount(0);
    await expect(page.locator('.expression-card[role="button"]')).toHaveCount(0);
  });

  test('admin expression card opens the edit dialog with the title prefilled', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/expressions');
    const card = page.locator('.expression-card-wrapper', { hasText: 'Make it so' }).first();
    await expect(card).toHaveAttribute('role', 'button');
    await card.click();
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toBeVisible();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Expression')).not.toHaveValue('');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toHaveCount(0);

    await card.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toHaveCount(0);

    await card.focus();
    await page.keyboard.press('Space');
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toHaveCount(0);
  });

  test('cancel edit closes the dialog without changing the stored title', async ({ page }) => {
    const seeded = await readDb<Record<string, any>>('messages/expr-2');
    await login(page, 'admin');
    await page.goto('/admin/expressions');
    const card = page.locator('.expression-card-wrapper', { hasText: 'Make it so' }).first();
    await card.click();
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toBeVisible();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Expression').fill('Discarded title');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toHaveCount(0);
    expect((await readDb<Record<string, any>>('messages/expr-2'))?.title).toBe(seeded?.title);
  });

  test('Escape closes the edit dialog without saving', async ({ page }) => {
    const seeded = await readDb<Record<string, any>>('messages/expr-2');
    await login(page, 'admin');
    await page.goto('/admin/expressions');
    const card = page.locator('.expression-card-wrapper', { hasText: 'Make it so' }).first();
    await card.click();
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toBeVisible();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Expression').fill('Escape discarded title');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-testid="expression-edit-dialog"]')).toHaveCount(0);
    expect((await readDb<Record<string, any>>('messages/expr-2'))?.title).toBe(seeded?.title);
  });

  test('create expression button matches the media create-button height', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/video');
    const media = await page.getByTestId('admin-video-open-form').boundingBox();
    await page.goto('/admin/expressions');
    const create = await page.getByRole('button', { name: 'Create Expression' }).boundingBox();
    expect(Math.round(create!.height)).toBe(36);
    expect(Math.round(create!.height)).toBe(Math.round(media!.height));
  });

  test('create dialog shows the expression icon and edit shows the pencil', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/expressions');
    await page.getByRole('button', { name: 'Create Expression' }).click();
    const createDialog = page.getByRole('dialog');
    await expect(createDialog.locator('[data-testid="expression-edit-dialog"] mat-icon')).toHaveText('format_quote');
    await expect(createDialog.locator('mat-form-field').first()).toHaveClass(/admin-upload-input/);
    await createDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const card = page.locator('.expression-card-wrapper', { hasText: 'Make it so' }).first();
    await card.click();
    const editDialog = page.getByRole('dialog');
    await expect(editDialog.locator('[data-testid="expression-edit-dialog"] mat-icon')).toHaveText('edit');
  });

  test('create expression button uses the theme-invariant brand fill', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/expressions');
    const button = page.getByRole('button', { name: 'Create Expression' });
    await expect(button).toBeVisible();
    await expect(button).toHaveCSS('background-color', 'rgb(39, 116, 74)');
    await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)');
  });
});
