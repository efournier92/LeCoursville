import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, Locator } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { openMediaForm } from '../helpers/media-admin';
import { deleteDb, readDb, writeDb } from '../helpers/admin-db';
import { sinkGet, sinkHead, sinkUrl } from '../helpers/sink';

const STORAGE_ORIGIN = 'http://127.0.0.1:9199';
const STORAGE_BUCKET = 'lecoursville-dev.appspot.com';
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function putStorageObject(path: string): Promise<void> {
  const res = await fetch(
    `${STORAGE_ORIGIN}/v0/b/${STORAGE_BUCKET}/o?uploadType=media&name=${encodeURIComponent(path)}`,
    { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: TINY_PNG },
  );
  if (!res.ok) {
    throw new Error(`storage seed ${path} -> HTTP ${res.status}`);
  }
}

async function deleteStorageObject(path: string): Promise<void> {
  await fetch(
    `${STORAGE_ORIGIN}/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}`,
    { method: 'DELETE' },
  ).catch(() => undefined);
}

async function getStorageObject(path: string): Promise<Response> {
  return fetch(
    `${STORAGE_ORIGIN}/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}?alt=media`,
  );
}

/**
 * Admin Media Upload against the emulator, driven by the pinned fixture that
 * scripts/e2e/seed.mjs writes. The gate stays offline and deterministic, and
 * nothing here downloads from a live archive.
 */

const FIXTURE = join(
  process.cwd(),
  'dist/lecoursville/browser/assets/e2e-fixtures/fixture.mp4',
);

interface MediaRecord {
  id: string;
  title: string;
  fileName?: string;
  type?: string;
  format?: string;
  urls?: { download: string; icon: string };
  storage?: {
    managed?: boolean;
    key?: string;
    iconKey?: string;
    batchId?: string;
    bytes?: number;
    contentType?: string;
  };
  [field: string]: unknown;
}

async function findMediaByKey(key: string): Promise<MediaRecord | null> {
  const media = (await readDb<Record<string, MediaRecord>>('media')) ?? {};
  return Object.values(media).find((record) => record?.storage?.key === key) ?? null;
}

async function cleanupRecord(id: string | null | undefined, batchId?: string | null): Promise<void> {
  if (!id) {
    return;
  }
  const record = await readDb<MediaRecord>(`media/${id}`);
  const batch = batchId ?? record?.storage?.batchId;
  await deleteDb(`media/${id}`);
  await deleteDb(`mediaDeletions/${id}`);
  if (batch) {
    await deleteDb(`mediaUploads/${batch}`);
  }
}

/** Opens the Advanced disclosure without toggling it closed when it is open. */
async function openAdvanced(form: Locator): Promise<void> {
  const details = form.locator('details.media-form-advanced');
  if (!(await details.evaluate((el: HTMLDetailsElement) => el.open))) {
    await details.locator('summary').click();
  }
  await expect(details).toHaveJSProperty('open', true);
}

test('pinned fixture uploads through the admin UI and stores the object and record', async ({ page }) => {
  const fixtureBytes = readFileSync(FIXTURE);
  const storageName = `e2e-admin-upload-${Date.now()}`;
  const key = `Video/${storageName}.mp4`;
  const iconKey = `Video/Icons/${storageName}.jpg`;
  let created: MediaRecord | null = null;

  try {
    await login(page, 'admin');
    await page.goto('/admin/video');
    await openMediaForm(page, 'video');

    const form = page.locator('.admin-media-upload-upload-form');
    await page.getByTestId('video-file-input').setInputFiles(FIXTURE);
    await expect(form.locator('input[name="videoStorageName"]')).not.toHaveValue('');

    // File selection starts async thumbnail capture. Wait for it to settle
    // before supplying the override so the two do not race.
    const settled = page
      .getByTestId('video-thumbnail-preview')
      .or(page.getByTestId('video-upload-error'));
    await expect(settled).toBeVisible();
    await page.getByTestId('video-thumbnail-input').setInputFiles(FIXTURE);
    await expect(page.getByTestId('video-thumbnail-preview')).toBeVisible();
    await openAdvanced(form);

    await form.locator('input[name="videoTitle"]').fill('admin upload');
    await expect(form.locator('input[name="videoTitle"]')).toHaveValue('admin upload');
    await form.locator('input[name="videoDate"]').fill('2026');
    await form.locator('input[name="videoStorageName"]').fill(storageName);
    await form.locator('.admin-form-action-button-upload').click();
    await expect(page.getByTestId('video-upload-success')).toContainText('Saved "admin upload".');

    await expect.poll(async () => (await findMediaByKey(key))?.id ?? null).not.toBeNull();
    created = await findMediaByKey(key);

    expect(created?.title).toBe('admin upload');
    expect(created?.type).toBe('video');
    expect(created?.format).toBe('video/mp4');
    expect(created?.fileName).toBe(`${storageName}.mp4`);
    expect(created?.urls?.download).toBe(sinkUrl(key));
    expect(created?.urls?.icon).toBe(sinkUrl(iconKey));
    expect(created?.storage?.managed).toBe(true);
    expect(created?.storage?.key).toBe(key);
    expect(created?.storage?.iconKey).toBe(iconKey);
    expect(created?.storage?.bytes).toBe(fixtureBytes.length);

    const stored = await sinkHead(key);
    expect(stored).not.toBeNull();
    expect(stored?.size).toBe(fixtureBytes.length);
    expect(stored?.contentType).toBe('video/mp4');
    const storedBytes = await sinkGet(key);
    expect(storedBytes).not.toBeNull();
    expect(storedBytes?.equals(fixtureBytes)).toBe(true);
    expect(stored?.batchId).toBe(created?.storage?.batchId);
    expect((await sinkHead(iconKey))?.batchId).toBe(created?.storage?.batchId);
  } finally {
    await cleanupRecord(created?.id);
  }
});

test('uploads: a recent upload previews and approves into a new album without a stuck spinner', async ({ page }) => {
  const uploadId = 'e2e-recent-upload';
  const sourcePath = 'userUploads/e2e/recent.png';
  const title = `E2E Recent Album ${Date.now()}`;
  await putStorageObject(sourcePath);
  // A freshly created record stores an empty url, exactly as createUserUpload does.
  await writeDb(`userUploads/${uploadId}`, {
    id: uploadId,
    url: '',
    path: sourcePath,
    dateAdded: Date.now(),
    eventName: 'E2E Recent',
    status: 'pending',
    uploader: { name: 'Regular User', email: 'user@e2e.local' },
    fileName: 'recent.png',
    fileType: 'image/png',
    fileSize: TINY_PNG.length,
  });
  let createdAlbumId: string | null = null;

  try {
    await login(page, 'admin');
    await page.goto('/admin/user-uploads');

    const row = page.getByRole('row').filter({ hasText: 'recent.png' });
    await expect(row).toBeVisible();
    await expect(row.locator('td[data-label="Added"]')).toHaveText(/^\d{4}-\d{2}-\d{2}-\d{4}$/);

    // The recent record carries an empty url (as createUserUpload writes it),
    // so the preview must resolve the Storage path to a fresh download URL.
    await row.click();
    const preview = page.locator('.upload-preview-dialog');
    await expect(preview).toBeVisible();
    await expect(preview.locator('.preview-meta')).toContainText(/Added \d{4}-\d{2}-\d{2}-\d{4}/);
    const previewImage = preview.locator('img[alt="Preview"]');
    await expect(previewImage).toBeVisible();
    await expect
      .poll(() => previewImage.evaluate((el: HTMLImageElement) => el.naturalWidth), { timeout: 15000 })
      .toBeGreaterThan(0);
    await preview.getByRole('button', { name: 'Close preview' }).click();
    await expect(preview).toBeHidden();

    await row.click();
    await expect(preview).toBeVisible();
    await expect(preview.locator('.app-dialog-title')).toContainText('Approve Upload');
    await expect(preview.locator('.album-decision')).toBeVisible();
    await preview.getByPlaceholder('Album title').fill(title);
    await preview.getByRole('button', { name: 'Approve', exact: true }).click();

    // Bounded wait: the pending row must leave the queue, which only happens
    // when the approval promise settles and clears the in-flight flag.
    await expect(row).toHaveCount(0, { timeout: 15000 });
    await expect(preview).toBeHidden();

    await expect
      .poll(async () => (await readDb<{ status?: string }>(`userUploads/${uploadId}`))?.status)
      .toBe('approved');

    const albums = (await readDb<Record<string, any>>('photoAlbums')) ?? {};
    const album = Object.values(albums).find((candidate) => candidate?.title === title);
    expect(album).toBeTruthy();
    createdAlbumId = album!.id;
    const photos = (await readDb<Record<string, any>>('photos')) ?? {};
    const added = Object.values(photos).filter((photo) => photo?.albumId === createdAlbumId);
    expect(added).toHaveLength(1);
    expect(added[0].path).toContain(`photos/${createdAlbumId}/`);

    const approvedPath = String(added[0].path);
    const copied = await getStorageObject(approvedPath);
    expect(copied.status).toBe(200);
    const copiedBytes = Buffer.from(await copied.arrayBuffer());
    expect(copiedBytes.equals(TINY_PNG)).toBe(true);
    const source = await getStorageObject(sourcePath);
    expect(source.status).toBe(404);

    // The row now shows Approved with no spinner left behind.
    await page.getByRole('button', { name: /All \(\d+\)/ }).click();
    const approvedRow = page.getByRole('row').filter({ hasText: 'recent.png' });
    await expect(approvedRow).toContainText('Approved');
    await expect(approvedRow.locator('.spin')).toHaveCount(0);
  } finally {
    const photos = (await readDb<Record<string, any>>('photos')) ?? {};
    for (const [id, photo] of Object.entries(photos)) {
      if (photo?.albumId === createdAlbumId) {
        await deleteDb(`photos/${id}`);
        await deleteStorageObject(String(photo.path));
      }
    }
    if (createdAlbumId) {
      await deleteDb(`photoAlbums/${createdAlbumId}`);
    }
    await deleteDb(`userUploads/${uploadId}`);
    await putStorageObject(sourcePath);
  }
});
