import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { readDb, deleteDb } from '../helpers/admin-db';
import { expectInputFontSize, expectMinTouchTarget } from '../helpers/touch';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const STORAGE_ORIGIN = 'http://127.0.0.1:9199';
const STORAGE_BUCKET = 'lecoursville-dev.appspot.com';

function storageObjectUrl(path: string): string {
  return `${STORAGE_ORIGIN}/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}`;
}

test.describe('public upload', () => {
  test('unauthenticated access: /upload renders without login', async ({ page }) => {
    await page.goto('/upload');
    await expect(page.getByRole('heading', { name: 'Upload Files' })).toBeVisible();
    await expect(page.getByText('Click To Select Files')).toBeVisible();
    await expect(page.locator('button.btn-folder-link')).toContainText('Upload a Folder');
    await expect(page.locator('button.btn-folder-link')).not.toContainText('Or upload a whole folder');
  });

  test('layout: the whole flow is one white card on the page ground', async ({ page }) => {
    await page.goto('/upload');
    const card = page.locator('.upload-container.surface-card');
    await expect(card).toBeVisible();

    const tokens = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const probe = document.createElement('span');
      document.body.append(probe);
      const color = (token: string): string => {
        probe.style.color = root.getPropertyValue(token).trim();
        return getComputedStyle(probe).color;
      };
      const radius = (token: string): string => {
        probe.style.borderRadius = root.getPropertyValue(token).trim();
        return getComputedStyle(probe).borderRadius;
      };
      const colors = {
        surface: color('--color-surface'),
        muted: color('--color-surface-muted'),
        border: color('--color-border'),
        brandPrimary: color('--color-brand-primary'),
      };
      const radiusCard = radius('--radius-card');
      probe.remove();
      return { ...colors, radiusCard };
    });

    await expect(card).toHaveCSS('background-color', tokens.surface);
    await expect(card).toHaveCSS('border-top-width', '1px');
    await expect(card).toHaveCSS('border-top-style', 'solid');
    await expect(card).toHaveCSS('border-top-color', tokens.border);
    await expect(card).toHaveCSS('border-radius', tokens.radiusCard);
    await expect(card).toHaveCSS('max-width', '680px');
    const box = await card.boundingBox();
    expect(box?.width).toBeLessThanOrEqual(680);

    const dropZone = card.locator('.drop-zone');
    await expect(dropZone).toHaveCSS('background-color', tokens.surface);
    await dropZone.dispatchEvent('dragover');
    await expect(dropZone).toHaveClass(/dragging/);
    await expect(dropZone).toHaveCSS('background-color', tokens.muted);
    await expect(dropZone).toHaveCSS('border-top-color', tokens.brandPrimary);
    await dropZone.dispatchEvent('dragleave');
    await expect(dropZone).not.toHaveClass(/dragging/);
    await expect(dropZone).toHaveCSS('background-color', tokens.surface);
    expect(tokens.muted).not.toBe(tokens.surface);

    // The error state renders inside the same sheet, not beside or above it.
    await page.route('**/createUserUpload', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: { status: 'INTERNAL', message: 'forced failure' } }),
      }),
    );
    await page.getByLabel('Event Name').fill('E2E Forced Failure');
    await page.getByTestId('upload-file-input').setInputFiles({
      name: 'fails.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await page.getByRole('button', { name: 'Upload All' }).click();
    await expect(card.locator('.error-message')).toBeVisible();
    await expect(card.getByRole('heading', { name: 'Upload Failed' })).toBeVisible();
    await expect(card).toHaveCSS('background-color', tokens.surface);
  });

  test('happy path: upload creates a pending record visible to admin', async ({ page }) => {
    await page.goto('/upload');
    const card = page.locator('.upload-container.surface-card');
    await page.getByLabel('Event Name').fill('E2E Reunion Upload');
    await page.getByTestId('upload-file-input').setInputFiles({
      name: 'family-photo.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await expect(page.getByText('1 File Selected')).toBeVisible();
    await page.getByRole('button', { name: 'Upload All' }).click();
    // The complete state renders inside the same card sheet.
    await expect(card.getByText('Thanks For Sharing!')).toBeVisible({ timeout: 30000 });

    // Admin sees the new pending upload in the review queue.
    await login(page, 'admin');
    await page.goto('/admin/user-uploads');
    await expect(page.getByText('family-photo.png').first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('Pending').first()).toBeVisible();
  });

  test('signed-in member can upload', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/upload');
    await page.getByLabel('Event Name').fill('E2E Member Upload');
    await page.getByTestId('upload-file-input').setInputFiles({
      name: 'member-photo.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await expect(page.getByText('1 File Selected')).toBeVisible();
    await page.getByRole('button', { name: 'Upload All' }).click();
    await expect(page.getByText('Thanks For Sharing!')).toBeVisible({ timeout: 30000 });
  });

  test('validation: submit with no file is impossible (no upload button rendered)', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    await page.goto('/upload');
    // Prove the page mounted before asserting absence; otherwise this passes on
    // a blank body.
    await expect(page.getByRole('heading', { name: 'Upload Files' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    // The file list (and its Upload All button) only renders once files are selected.
    await expect(page.getByRole('button', { name: 'Upload All' })).toHaveCount(0);
    const uploadRequests = requests.filter((u) => u.includes(':9199'));
    expect(uploadRequests).toHaveLength(0);
  });

  test('characterization: a text file is accepted today (accepted risk)', async ({ page }) => {
    // Ledger C-20261023-13: the public upload has no content-type gate, and the
    // deployed Storage rules check size but not type, so text is stored as-is.
    // Pinned deliberately; changing the posture is its own decision.
    const before = (await readDb<Record<string, any>>('userUploads')) ?? {};
    let created: { id: string; path: string } | null = null;
    try {
      await page.goto('/upload');
      await page.getByLabel('Event Name').fill('E2E Text Upload');
      await page.getByTestId('upload-file-input').setInputFiles({
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('plain text'),
      });
      await expect(page.getByText('1 File Selected')).toBeVisible();
      await page.getByRole('button', { name: 'Upload All' }).click();
      await expect(page.getByText('Thanks For Sharing!')).toBeVisible({ timeout: 30000 });

      const after = (await readDb<Record<string, any>>('userUploads')) ?? {};
      const entry = Object.entries(after)
        .filter(([id, record]) => !(id in before) && record?.fileName === 'notes.txt')
        .sort((a, b) => (b[1].dateAdded ?? 0) - (a[1].dateAdded ?? 0))[0];
      expect(entry).toBeTruthy();
      created = { id: entry[0], path: entry[1].path };

      expect(entry[1].status).toBe('pending');
      expect(entry[1].fileName).toBe('notes.txt');
      // The callable owns the path: userUploads/<id>/<batch>/notes.txt.
      expect(created.path.startsWith(`userUploads/${created.id}/`)).toBe(true);
      expect(created.path.endsWith('/notes.txt')).toBe(true);

      await expect.poll(async () => (await fetch(storageObjectUrl(created!.path))).status).toBe(200);
      const metadata = await (await fetch(storageObjectUrl(created.path))).json();
      expect(metadata.contentType).toBe('text/plain');
      expect(Number(metadata.size)).toBe(Buffer.byteLength('plain text'));
      // The bytes the browser PUT to the server-minted URL land at the same path.
      const stored = await (await fetch(`${storageObjectUrl(created.path)}?alt=media`)).text();
      expect(stored).toBe('plain text');
    } finally {
      if (created) {
        await deleteDb(`userUploads/${created.id}`);
        await fetch(storageObjectUrl(created.path), { method: 'DELETE' }).catch(() => undefined);
      }
    }
  });
});

test.describe('mobile touch targets', () => {
  test('folder button and upload fields clear their mobile minimums at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'user');
    await page.goto('/upload');
    await expect(page.locator('.upload-container.surface-card')).toBeVisible();
    await expectMinTouchTarget(page, 'button.btn-folder-link');
    await expectInputFontSize(page, 'input#uploaderName', 16);
    await expectInputFontSize(page, 'input#eventName', 16);
  });
});
