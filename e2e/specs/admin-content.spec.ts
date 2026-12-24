import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { openMediaForm } from '../helpers/media-admin';
import { setFeatureFlag } from '../helpers/flags';
import { deleteDb, readDb, writeDb } from '../helpers/admin-db';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const STORAGE_ORIGIN = 'http://127.0.0.1:9199';
const STORAGE_BUCKET = 'lecoursville-dev.appspot.com';
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** Download URL the app's Storage SDK can parse (host must match its emulator). */
function storageUrl(path: string): string {
  return `http://localhost:9199/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}?alt=media`;
}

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

async function storageObjectExists(path: string): Promise<boolean> {
  const response = await fetch(
    `${STORAGE_ORIGIN}/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}`,
  );
  return response.ok;
}

test.afterEach(async ({ collector }) => collector.assertClean());

test.describe('admin content surfaces', () => {
  test('media: video drop zone reads the requested copy', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/video');
    await openMediaForm(page, 'video');

    const zone = page.locator('app-admin-media-upload-video .media-drop-zone');
    await expect(zone).toBeVisible();
    await expect(zone.locator('.media-drop-zone-hint')).toHaveText(
      'Drag/Drop an mp4 here, or click to select a file',
    );
  });

  test('media: each panel renders on its own route and a filtered-out audio panel shows an empty message', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/video');
    await expect(page.getByTestId('admin-video-open-form')).toBeVisible();
    await expect(page.locator('app-media-list')).toBeVisible();
    await openMediaForm(page, 'video');
    await expect(page.locator('app-admin-media-upload-video')).toBeVisible();
    await expect(page.locator('app-admin-media-upload-audio-album')).toHaveCount(0);
    await page.locator('mat-dialog-container .app-dialog-close').click();
    await expect(page.locator('mat-dialog-container')).toBeHidden();

    await page.goto('/admin/audio');
    await expect(page.getByTestId('admin-audio-open-form')).toBeVisible();
    const audioList = page.locator('app-media-list');
    await expect(audioList.locator('.media-list-item').first()).toBeVisible();

    // Filtering everything out must leave an explicit message, never a
    // blank pane.
    await page.getByTestId('admin-media-search').fill('zzz-no-match');
    await expect(audioList.locator('.no-results-message')).toBeVisible();
    await expect(audioList.locator('.no-results-message')).toContainText("We couldn't find any media matching");

    await page.getByTestId('admin-media-search').fill('');
    await expect(audioList.locator('.media-list-item').first()).toBeVisible();

    await page.goto('/admin/photos');
    await expect(page.locator('app-admin-photo-albums')).toBeVisible();
    await expect(page.locator('.admin-album-grid')).toBeVisible();
  });

  test('content sidebar order and the Photos route embeds the album manager', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin');
    const nav = page.getByTestId('admin-nav');
    await expect(nav).toHaveAttribute('aria-busy', 'false');
    const contentIds = await nav
      .locator('[data-testid="admin-nav-group-content"] [data-testid^="admin-nav-link-"]')
      .evaluateAll(elements => elements.map(element => element.getAttribute('data-testid')));
    expect(contentIds).toEqual([
      'admin-nav-link-photos',
      'admin-nav-link-video',
      'admin-nav-link-audio',
      'admin-nav-link-expressions',
      'admin-nav-link-songs',
      'admin-nav-link-familyTrees',
      'admin-nav-link-uploads',
    ]);

    await page.goto('/admin/photos');
    await expect(page.locator('app-admin-photo-albums')).toBeVisible();
    await expect(page.locator('.admin-album-grid')).toBeVisible();
    await expect(page.getByText('E2E Album One')).toBeVisible();
    await expect(page.locator('.page-toolbar-title')).toHaveText('Photos');
    const photosToolbar = page.locator('.page-toolbar');
    await expect(photosToolbar.getByTestId('admin-photos-search')).toBeVisible();
    await expect(photosToolbar.getByRole('button', { name: 'Upload Folder' })).toBeVisible();
    await expect(photosToolbar.getByRole('button', { name: 'New Photo Album' })).toBeVisible();
    await expect(page.locator('.upload-drop-zone')).toHaveCount(0);
    await expect(photosToolbar.locator('.page-toolbar-meta')).toHaveText(/\d+ albums?/);
    await expect(page.locator('.admin-media-section-switch')).toHaveCount(0);
  });

  test('photo albums: seeded albums render, and a throwaway album delete can be cancelled then confirmed', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/photos');
    await expect(page.getByText('E2E Album One')).toBeVisible();
    await expect(page.locator('.admin-album-grid')).toBeVisible();

    await page.getByRole('button', { name: 'New Photo Album' }).click();
    const createDialog = page.locator('mat-dialog-container');
    await expect(createDialog.locator('mat-form-field.admin-upload-input')).toBeVisible();
    await createDialog.getByLabel('Album title').fill('E2E Throwaway Album');
    await createDialog.getByRole('button', { name: 'Create' }).click();

    const throwaway = page.locator('.admin-album-card', { hasText: 'E2E Throwaway Album' });
    await expect(throwaway).toBeVisible();

    // The index card opens the drill-in; drag handles only appear in arrange mode.
    await expect(throwaway.locator('button.album-drag-handle')).toHaveCount(0);
    await expect(page.getByTestId('arrange-albums')).toBeVisible();
    await throwaway.click();
    await expect(page.locator('.album-photos-panel')).toBeVisible();
    const headerActions = page.locator('.album-photos-actions');
    const addPhotos = headerActions.getByRole('button', { name: 'Add Photos' });
    await expect(addPhotos).toBeVisible();
    await expect(addPhotos).toHaveClass(/mat-mdc-unelevated-button/);
    await expect(addPhotos.locator('mat-icon')).toHaveText('add');
    const addBox = await addPhotos.boundingBox();
    expect(addBox!.height).toBe(36);
    const lastAction = headerActions.locator('button').last();
    await expect(lastAction).toHaveText(/Add Photos/);
    await expect(headerActions.getByRole('button', { name: 'Edit Album' })).toBeVisible();
    // Edit is a neutral secondary outline; Delete Album stays error red.
    await expect(headerActions.getByRole('button', { name: 'Edit Album' })).toHaveCSS(
      'color',
      'rgb(35, 42, 50)',
    );
    await expect(headerActions.getByRole('button', { name: 'Delete Album' })).toHaveCSS(
      'color',
      'rgb(179, 38, 30)',
    );

    await headerActions.getByRole('button', { name: 'Delete Album' }).click();
    const confirm = page.locator('app-confirm-dialog');
    // 30s timeout: webkit full-suite load can exceed the 15s default (ledger C-20261023-01).
    await expect(confirm).toBeVisible({ timeout: 30_000 });
    await expect(confirm).toContainText('E2E Throwaway Album');
    // Destructive confirm renders brand red with white ink, not M3 green.
    const deleteAlbumButton = confirm.getByRole('button', { name: 'Delete album' });
    await expect(deleteAlbumButton).toHaveCSS('background-color', 'rgb(179, 38, 30)');
    await expect(deleteAlbumButton).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(deleteAlbumButton.locator('mat-icon')).toBeVisible();
    const cancelAlbumButton = confirm.getByRole('button', { name: 'Cancel' });
    await expect(cancelAlbumButton).not.toHaveCSS('background-color', 'rgb(179, 38, 30)');
    await cancelAlbumButton.click();
    await expect(confirm).toBeHidden();
    await expect(page.locator('.album-photos-panel')).toBeVisible();

    await headerActions.getByRole('button', { name: 'Delete Album' }).click();
    await expect(confirm).toBeVisible({ timeout: 30_000 });
    await page.locator('app-confirm-dialog').getByRole('button', { name: 'Delete album' }).click();
    await expect(throwaway).toBeHidden();
    await expect(page.getByText('E2E Album One')).toBeVisible();
  });

  test('photo albums: grid follows the density ladder and covers crop 4:3', async ({ page }) => {
    await login(page, 'admin');

    for (const [width, expected] of [[1600, 5], [1440, 5], [1280, 3], [1024, 2], [390, 1]] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/admin/photos');
      await expect(page.locator('.admin-album-card').first()).toBeVisible();
      const columns = await page
        .locator('.admin-album-grid')
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      expect(columns).toBe(expected);
    }

    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/admin/photos');
    await expect(page.locator('.admin-album-card').first()).toBeVisible();
    const cardBottoms = await page
      .locator('.admin-album-card')
      .evaluateAll((els) => els.slice(0, 4).map((el) => Math.round(el.getBoundingClientRect().bottom)));
    expect(new Set(cardBottoms).size).toBe(1);
    await expect(
      page.locator('.admin-album-card', { hasText: 'E2E Delete Album' }).locator('.album-count'),
    ).toHaveText('1 photo');
    const cover = await page.locator('.admin-album-card .album-cover').first().boundingBox();
    expect(cover!.width / cover!.height).toBeCloseTo(4 / 3, 1);

    await page.locator('.admin-album-card', { hasText: 'E2E Album One' }).click();
    await expect(page.locator('.admin-photo-card').first()).toBeVisible();
    await expect(page.locator('.upload-drop-zone')).toHaveCount(0);
    const firstPhotoCard = page.locator('.admin-photo-card').first();
    await expect(firstPhotoCard).toHaveAttribute('role', 'button');
    await expect(firstPhotoCard).toHaveAttribute('aria-label', /^Edit /);
    await expect(page.locator('.admin-photo-card .photo-actions, .admin-photo-card .photo-action')).toHaveCount(0);
    await expect(firstPhotoCard.locator('.photo-info, .photo-location, .photo-year, .photo-taken-by')).toHaveCount(0);

    await firstPhotoCard.click();
    const editDialog = page.getByRole('dialog').filter({ hasText: 'Edit Photo' });
    await expect(editDialog).toBeVisible();
    await expect(editDialog.getByRole('heading', { name: 'Edit Photo' })).toBeVisible();
    const coverControl = editDialog.locator('.photo-dialog-cover');
    await expect(coverControl).toHaveAttribute('aria-pressed', 'true');
    await expect(coverControl).toHaveAttribute('aria-label', 'Album cover');
    await expect(coverControl.locator('.photo-dialog-action-label')).toHaveText('Cover');
    await expect(coverControl).toHaveCSS('background-color', 'rgb(235, 237, 240)');
    await expect(coverControl).toHaveCSS('color', 'rgb(35, 42, 50)');
    const cancelButton = editDialog.getByRole('button', { name: 'Cancel' });
    await expect(cancelButton).toHaveCSS('color', 'rgb(35, 42, 50)');
    await expect(editDialog.getByRole('button', { name: 'Save' })).toHaveCSS('background-color', 'rgb(39, 116, 74)');
    const deletePhotoBtn = editDialog.getByRole('button', { name: 'Delete photo' });
    await expect(deletePhotoBtn).toHaveCSS('color', 'rgb(179, 38, 30)');
    await deletePhotoBtn.hover();
    await expect(deletePhotoBtn).toHaveCSS('color', 'rgb(179, 38, 30)');
    const downloadLink = editDialog.getByRole('link', { name: 'Download photo in a new tab' });
    await expect(downloadLink).toBeVisible();
    await expect(downloadLink).toHaveCSS('color', 'rgb(91, 100, 112)');
    await expect(downloadLink).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(downloadLink).toHaveAttribute('target', '_blank');
    await expect(downloadLink).toHaveAttribute('matTooltip', 'Download in a new tab');
    await expect(downloadLink).toHaveAttribute('download', 'photos/album-1/photo1.png');
    await expect(downloadLink).toHaveAttribute('href', /photos%2Falbum-1%2Fphoto1\.png/);
    await cancelButton.click();
    await expect(editDialog).toHaveCount(0);
  });

  test('photo albums: the edit dialog saves once, guards double-submit, and cancel discards', async ({ page }) => {
    const original = await readDb<Record<string, any>>('photos/photo-1-1');
    try {
      await login(page, 'admin');
      await page.goto('/admin/photos');
      await page.locator('.admin-album-card', { hasText: 'E2E Album One' }).click();
      const cards = page.locator('.admin-photo-card');
      await expect(cards).toHaveCount(2);

      // Cancel discards the draft without touching the database.
      await cards.first().click();
      let dialog = page.getByRole('dialog').filter({ hasText: 'Edit Photo' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByLabel('Caption (info)')).toHaveValue(original?.info ?? '');
      await dialog.getByLabel('Caption (info)').fill('Discarded caption');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(async () => (await readDb<Record<string, any>>('photos/photo-1-1'))?.info).toBe(original?.info);

      // Save is guarded against double-submit and persists once.
      await cards.first().click();
      dialog = page.getByRole('dialog').filter({ hasText: 'Edit Photo' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Caption (info)').fill('Updated caption');
      await dialog.getByRole('button', { name: 'Save' }).evaluate((el: HTMLButtonElement) => {
        el.click();
        el.click();
      });
      await expect(dialog).toHaveCount(0);
      await expect.poll(async () => (await readDb<Record<string, any>>('photos/photo-1-1'))?.info).toBe('Updated caption');

      // The header close button also discards any draft.
      await cards.first().click();
      dialog = page.getByRole('dialog').filter({ hasText: 'Edit Photo' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Caption (info)').fill('Closed without saving');
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(async () => (await readDb<Record<string, any>>('photos/photo-1-1'))?.info).toBe('Updated caption');
    } finally {
      await writeDb('photos/photo-1-1', original);
    }
  });

  test('photo albums: setting a new cover overrides the current cover in the UI and restores it', async ({ page }) => {
    const originalCover = await readDb<string>('photoAlbums/album-1/coverPhotoId');
    try {
      await login(page, 'admin');
      await page.goto('/admin/photos');
      await page.locator('.admin-album-card', { hasText: 'E2E Album One' }).click();
      const cards = page.locator('.admin-photo-card');
      await expect(cards).toHaveCount(2);

      await cards.nth(0).click();
      let dialog = page.getByRole('dialog').filter({ hasText: 'Edit Photo' });
      await expect(dialog.locator('.photo-dialog-cover')).toHaveAttribute('aria-pressed', 'true');
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toHaveCount(0);

      await cards.nth(1).click();
      dialog = page.getByRole('dialog').filter({ hasText: 'Edit Photo' });
      const cover = dialog.locator('.photo-dialog-cover');
      await expect(cover).toHaveAttribute('aria-pressed', 'false');
      await expect(cover).toHaveAttribute('aria-label', 'Set as album cover');
      await cover.click();
      await expect(cover).toHaveAttribute('aria-pressed', 'true');
      await expect(cover).toHaveAttribute('aria-label', 'Album cover');
      await expect.poll(async () => await readDb('photoAlbums/album-1/coverPhotoId')).toBe('photo-1-2');
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('.album-header-cover')).toHaveAttribute('src', /photo-1-2/);

      await page.getByRole('button', { name: 'Back to albums' }).click();
      await expect(
        page.locator('.admin-album-card', { hasText: 'E2E Album One' }).locator('.album-cover img'),
      ).toHaveAttribute('src', /photo-1-2/);

      await page.locator('.admin-album-card', { hasText: 'E2E Album One' }).click();
      await page.locator('.admin-photo-card').first().click();
      dialog = page.getByRole('dialog').filter({ hasText: 'Edit Photo' });
      await dialog.locator('.photo-dialog-cover').click();
      await expect.poll(async () => await readDb('photoAlbums/album-1/coverPhotoId')).toBe('photo-1-1');
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toHaveCount(0);
    } finally {
      await writeDb('photoAlbums/album-1/coverPhotoId', originalCover);
    }
  });

  test('photo albums: folder upload shows one aggregate progress row', async ({ page }) => {
    await login(page, 'admin');
    // Slow the emulator's Storage API so the in-flight aggregate is observable;
    // the assertions still wait on visible content, the delay is instrumentation.
    await page.route('**/v0/b/**', async route => {
      await new Promise(r => setTimeout(r, 1200));
      await route.continue();
    });
    let dir: string | null = null;
    try {
      await page.goto('/admin/photos');
      // webkitdirectory inputs need a real directory path, not file buffers.
      dir = mkdtempSync(join(tmpdir(), 'e2e-upload-batch-'));
      writeFileSync(join(dir, 'one.png'), TINY_PNG);
      writeFileSync(join(dir, 'two.png'), TINY_PNG);
      await page.getByRole('button', { name: 'Upload Folder' }).click();
      await expect(page.locator('mat-dialog-container')).toBeVisible();
      await page.locator('input[webkitdirectory]').setInputFiles(dir);
      const uploadDialog = page.locator('mat-dialog-container');
      await uploadDialog.getByLabel('Album title').fill('E2E Upload Batch');
      await uploadDialog.getByRole('button', { name: 'Start Upload' }).click();

      const summary = page.locator('.active-uploads');
      await expect(summary).toBeVisible();
      await expect(summary.locator('app-photo-upload-progress')).toHaveCount(0);
      await expect(summary.locator('mat-progress-bar')).toHaveCount(1);
      await expect(summary).toContainText('Uploading 2 photos');
      await expect(summary).toContainText('of 2 complete');
      await expect(summary).toBeHidden({ timeout: 30_000 });
    } finally {
      await page.unroute('**/v0/b/**');
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
      const albums = (await readDb<Record<string, any>>('photoAlbums')) ?? {};
      const entry = Object.entries(albums).find(([, album]) => album?.title === 'E2E Upload Batch');
      if (entry) {
        const albumId = entry[0];
        const photos = (await readDb<Record<string, any>>('photos')) ?? {};
        for (const [photoId, photo] of Object.entries(photos)) {
          if (photo?.albumId === albumId) {
            if (photo.path) {
              await deleteStorageObject(photo.path);
            }
            await deleteDb(`photos/${photoId}`);
          }
        }
        await deleteDb(`photoAlbums/${albumId}`);
      }
    }
  });

  test('photo albums: deleting an album cascades to its photo record and Storage object', async ({ page }) => {
    const albumsBefore = (await readDb<Record<string, any>>('photoAlbums')) ?? {};
    const photosBefore = (await readDb<Record<string, any>>('photos')) ?? {};
    const albumRecord = albumsBefore['album-3'];
    const photoRecord = photosBefore['photo-3-1'];
    expect(albumRecord).toBeTruthy();
    expect(photoRecord).toBeTruthy();
    expect(await storageObjectExists('photos/album-3/photo1.png')).toBe(true);

    try {
      await login(page, 'admin');
      await page.goto('/admin/photos');
      const card = page.locator('.admin-album-card', { hasText: 'E2E Delete Album' });
      await expect(card).toBeVisible();

      await card.click();
      await expect(page.locator('.album-photos-panel')).toBeVisible();
      await page.locator('.album-photos-actions').getByRole('button', { name: 'Delete Album' }).click();
      const confirm = page.locator('app-confirm-dialog');
      await expect(confirm).toContainText('E2E Delete Album');
      await expect(confirm).toContainText('1 photo');
      await confirm.getByRole('button', { name: 'Delete album' }).click();

      await expect.poll(async () => readDb('photoAlbums/album-3')).toBeNull();
      await expect.poll(async () => readDb('photos/photo-3-1')).toBeNull();
      await expect
        .poll(async () => storageObjectExists('photos/album-3/photo1.png'))
        .toBe(false);

      const albumsAfter = (await readDb<Record<string, any>>('photoAlbums')) ?? {};
      const photosAfter = (await readDb<Record<string, any>>('photos')) ?? {};
      const expectedAlbums = { ...albumsBefore };
      const expectedPhotos = { ...photosBefore };
      delete expectedAlbums['album-3'];
      delete expectedPhotos['photo-3-1'];
      expect(albumsAfter).toEqual(expectedAlbums);
      expect(photosAfter).toEqual(expectedPhotos);
    } finally {
      await writeDb('photoAlbums/album-3', albumRecord);
      await writeDb('photos/photo-3-1', photoRecord);
      await putStorageObject('photos/album-3/photo1.png');
    }
  });

  test('photo albums: drag order persists to the member grid', async ({ page }) => {
    const captured = (await readDb<Record<string, any>>('photoAlbums')) ?? {};
    try {
      await login(page, 'admin');
      // A tall single column keeps both cards on-screen and the drop deterministic.
      await page.setViewportSize({ width: 500, height: 1800 });
      await page.goto('/admin/photos');
      const cards = page.locator('.admin-album-card');
      const titles = cards.locator('.album-title');
      await expect(titles.first()).toHaveText('E2E Album One');
      await expect(page.locator('.admin-pagination-footer')).toHaveCount(0);

      // Locked by default: no grips and the Upload Folder action is available.
      await expect(page.getByTestId('arrange-albums')).toBeVisible();
      await expect(page.locator('.arrange-grip')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Upload Folder' })).toBeVisible();

      await page.getByTestId('arrange-albums').click();
      await expect(page.getByTestId('arrange-albums')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.admin-album-grid.arrange-mode')).toBeVisible();
      await expect(page.locator('.arrange-grip')).toHaveCount(await cards.count());
      await expect(page.locator('.arrange-bar')).toBeVisible();

      // The whole card is the drag source; there is no handle.
      const sourceBox = await cards.nth(1).boundingBox();
      const targetBox = await cards.nth(0).boundingBox();
      if (!sourceBox || !targetBox) {
        throw new Error('drag geometry unavailable');
      }
      const startX = sourceBox.x + sourceBox.width / 2;
      const startY = sourceBox.y + sourceBox.height / 2;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX, startY - 12, { steps: 4 });
      await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height * 0.25, { steps: 12 });
      // Mixed-orientation grid sorting keeps the drop slot first in DOM order while dragging.
      await expect(page.locator('.admin-album-card').first()).toHaveClass(/cdk-drag-placeholder/);
      await page.mouse.up();

      await expect(titles.first()).toHaveText('E2E Album Two');
      await expect.poll(async () => readDb('photoAlbums/album-2/sortOrder')).toBe(0);

      // While arranging, clicking a card must not drill in.
      await cards.first().click();
      await expect(page.locator('.album-photos-panel')).toBeHidden();

      await page.getByTestId('arrange-albums').click();
      await expect(page.locator('.arrange-grip')).toHaveCount(0);

      // Once arranged and done, a normal card click opens the drill-in again.
      await cards.first().click();
      await expect(page.locator('.album-photos-panel')).toBeVisible();
      await page.getByRole('button', { name: 'Back to albums' }).click();
      await expect(page.locator('.album-photos-panel')).toBeHidden();

      await page.reload();
      await expect(page.locator('.admin-album-card .album-title').first()).toHaveText('E2E Album Two');

      await page.goto('/photos');
      await expect(page.locator('.album-tile-title').first()).toHaveText('E2E Album Two');
    } finally {
      for (const [id, album] of Object.entries(captured)) {
        await writeDb(`photoAlbums/${id}`, album);
      }
    }
  });

  test('photo albums: deleting an album with a stale stored id removes only that album', async ({ page }) => {
    const now = Date.now();
    try {
      await writeDb('photoAlbums/e2e-victim-album', {
        id: 'e2e-victim-album',
        title: 'E2E Victim Album',
        coverPhotoId: '',
        createdAt: now,
        updatedAt: now,
      });
      await writeDb('photoAlbums/e2e-stale-album', {
        id: 'e2e-victim-album',
        title: 'E2E Stale Album',
        coverPhotoId: '',
        createdAt: now,
        updatedAt: now + 1,
      });

      await login(page, 'admin');
      await page.goto('/admin/photos');

      const staleCard = page.locator('.admin-album-card', { hasText: 'E2E Stale Album' });
      await staleCard.click();
      await expect(page.locator('.album-photos-panel')).toBeVisible();
      await page.locator('.album-photos-actions').getByRole('button', { name: 'Delete Album' }).click();
      const confirm = page.locator('app-confirm-dialog');
      await confirm.getByRole('button', { name: 'Delete album' }).click();

      await expect(staleCard).toBeHidden();
      await expect(page.locator('.admin-album-card', { hasText: 'E2E Victim Album' })).toBeVisible();
      expect(await readDb('photoAlbums/e2e-victim-album')).not.toBeNull();
    } finally {
      await deleteDb('photoAlbums/e2e-victim-album');
      await deleteDb('photoAlbums/e2e-stale-album');
    }
  });

  test('uploads: pending and all filters, and a rejected upload is kept when the confirm is cancelled', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/user-uploads');

    // The seed has one pending upload; the approved fixture is not in the queue.
    await expect(page.getByText('pending.png').first()).toBeVisible();
    await expect(page.getByText('fixture.png')).toHaveCount(0);

    await page.getByRole('button', { name: /All \(\d+\)/ }).click();
    await expect(page.locator('.admin-table')).toBeVisible();
    await expect(page.getByText('fixture.png').first()).toBeVisible();
    await expect(page.getByText('pending.png').first()).toBeVisible();
    await expect(page.getByText('rejected.png').first()).toBeVisible();

    const pendingRow = page.locator('.uploads-table tbody tr').filter({ hasText: 'pending.png' });
    await pendingRow.click();
    const preview = page.locator('.upload-preview-dialog');
    await expect(preview).toBeVisible();
    await preview.getByRole('button', { name: 'Reject', exact: true }).click();
    const confirm = page.locator('app-confirm-dialog');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('pending.png');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    await preview.getByRole('button', { name: 'Close preview' }).click();
    await expect(preview).toBeHidden();

    await expect(page.getByText('fixture.png').first()).toBeVisible();
    await expect(page.getByText('pending.png').first()).toBeVisible();
    await page.getByRole('button', { name: /Pending \(\d+\)/ }).click();
    await expect(page.getByText('pending.png').first()).toBeVisible();
    await expect(page.getByText('fixture.png')).toHaveCount(0);
  });

  test('uploads: a rejected upload is removed after confirming, and the seeded record is restored', async ({ page }) => {
    // The seed's fixture.png lives on Hosting, not in Storage, so the real
    // reject path cannot delete it. Point the seeded record at a throwaway
    // Storage object, exercise the actual delete, then restore the record.
    const original = await readDb('userUploads/upload-1');
    expect(original).not.toBeNull();
    await putStorageObject('userUploads/e2e-reject.png');
    await writeDb('userUploads/upload-1', {
      ...(original as Record<string, unknown>),
      url: storageUrl('userUploads/e2e-reject.png'),
      path: 'userUploads/e2e-reject.png',
      status: 'pending',
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/user-uploads');
      await page.getByRole('button', { name: /All \(\d+\)/ }).click();
      const row = page.locator('.admin-table tbody tr').filter({ hasText: 'fixture.png' });
      await expect(row).toBeVisible();

      await row.click();
      const preview = page.locator('.upload-preview-dialog');
      await expect(preview).toBeVisible();
      await preview.getByRole('button', { name: 'Reject', exact: true }).click();
      const confirm = page.locator('app-confirm-dialog');
      await expect(confirm).toContainText('Reject Upload?');
      await expect(confirm).toContainText('permanently deletes');
      await expect(confirm).toContainText('fixture.png');
      await confirm.getByRole('button', { name: 'Reject upload' }).click();
      await expect(preview).toBeHidden();

      await expect(page.getByText('fixture.png')).toHaveCount(0);
      await expect(page.getByText('pending.png').first()).toBeVisible();
      await expect(page.getByText('rejected.png').first()).toBeVisible();
      await expect.poll(async () => readDb('userUploads/upload-1')).toBeNull();
    } finally {
      await writeDb('userUploads/upload-1', original);
      await deleteStorageObject('userUploads/e2e-reject.png');
    }
  });

  test('uploads: a pending upload is approved through the inline album decision and cleaned up', async ({ page }) => {
    const uploadId = 'e2e-approve-upload';
    const sourcePath = 'userUploads/e2e-approve.png';
    const destPath = 'photos/album-1/e2e-approve.png';
    const originalAlbum = await readDb('photoAlbums/album-1');

    await putStorageObject(sourcePath);
    await writeDb(`userUploads/${uploadId}`, {
      id: uploadId,
      url: storageUrl(sourcePath),
      path: sourcePath,
      dateAdded: Date.now(),
      eventName: 'E2E Approve',
      status: 'pending',
      uploader: { name: 'Regular User', email: 'user@e2e.local' },
      fileName: 'e2e-approve.png',
      fileType: 'image/png',
      fileSize: TINY_PNG.length,
    });

    try {
      await login(page, 'admin');
      // Make sure the root album stream has settled before the modal opens.
      await page.goto('/admin/photos');
      await expect(page.getByText('E2E Album One')).toBeVisible();
      await page.goto('/admin/user-uploads');
      const row = page.getByRole('row').filter({ hasText: 'e2e-approve.png' });
      await expect(row).toBeVisible();

      await row.click();
      const preview = page.locator('.upload-preview-dialog');
      await expect(preview).toBeVisible();
      await expect(preview.locator('.album-decision')).toBeVisible();
      await expect(preview.locator('mat-form-field.admin-upload-input').first()).toBeVisible();
      await preview.locator('mat-button-toggle', { hasText: 'Use Existing' }).click();
      await preview.locator('mat-select').click();
      await page.getByRole('option', { name: 'E2E Album One' }).click();
      await preview.getByRole('button', { name: 'Approve', exact: true }).click();
      await expect(preview).toBeHidden();

      await expect
        .poll(async () => (await readDb<{ status?: string }>(`userUploads/${uploadId}`))?.status, {
          timeout: 15000,
        })
        .toBe('approved');
      // updateAlbum is the last write in the approval chain; wait for it before
      // restoring the seeded album in finally.
      await expect
        .poll(async () => (await readDb<{ updatedAt?: number }>('photoAlbums/album-1'))?.updatedAt)
        .not.toBe((originalAlbum as { updatedAt?: number } | null)?.updatedAt);

      await page.getByRole('button', { name: /All \(\d+\)/ }).click();
      await expect(
        page.getByRole('row').filter({ hasText: 'e2e-approve.png' }),
      ).toContainText('Approved');
    } finally {
      await deleteDb(`userUploads/${uploadId}`);
      const photos = (await readDb<Record<string, any>>('photos')) ?? {};
      for (const [id, photo] of Object.entries(photos)) {
        // Approvals now suffix the destination with the photo push id, so match
        // the suffix as well as the legacy exact path.
        const path = String(photo?.path ?? '');
        if (path === destPath || path.endsWith('_e2e-approve.png')) {
          await deleteDb(`photos/${id}`);
          await deleteStorageObject(path);
        }
      }
      if (originalAlbum === null) {
        await deleteDb('photoAlbums/album-1');
      } else {
        await writeDb('photoAlbums/album-1', originalAlbum);
      }
      await deleteStorageObject(sourcePath);
      await deleteStorageObject(destPath);
    }
  });

  test('uploads: the preview dialog names the uploader and event, and reject closes it', async ({ page }) => {
    const uploadId = `e2e-preview-${Date.now()}`;
    const fileName = `${uploadId}.png`;
    const path = `userUploads/${fileName}`;

    await putStorageObject(path);
    await writeDb(`userUploads/${uploadId}`, {
      id: uploadId,
      url: storageUrl(path),
      path,
      dateAdded: Date.now(),
      eventName: 'E2E Preview',
      status: 'pending',
      uploader: { name: 'Regular User', email: 'user@e2e.local' },
      fileName,
      fileType: 'image/png',
      fileSize: TINY_PNG.length,
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/user-uploads');
      const row = page.getByRole('row').filter({ hasText: fileName });
      await expect(row).toBeVisible();

      await row.click();
      const preview = page.locator('.upload-preview-dialog');
      await expect(preview).toBeVisible();
      await expect(preview).toContainText('Uploaded by Regular User');
      await expect(preview).toContainText('Event: E2E Preview');
      await expect(preview).toContainText('Type: image/png');
      await expect(preview).toContainText('Status: Pending');
      await expect(preview.locator('.preview-meta')).toContainText(/Added \d{4}-\d{2}-\d{2}-\d{4}/);

      await preview.getByRole('button', { name: 'Reject' }).click();
      const confirm = page.locator('app-confirm-dialog');
      await expect(confirm).toContainText('Reject Upload?');
      await confirm.getByRole('button', { name: 'Reject upload' }).click();

      await expect(preview).toBeHidden();
      await expect(page.getByText('pending.png').first()).toBeVisible();
      await expect(page.getByText(fileName)).toHaveCount(0);
      await expect.poll(async () => readDb(`userUploads/${uploadId}`)).toBeNull();
    } finally {
      await deleteDb(`userUploads/${uploadId}`);
      await deleteStorageObject(path);
    }
  });

  test('calendars and families: Add focuses the first field; calendar links open safely in a new tab', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/calendars');

    const year = new Date().getFullYear().toString();
    const row = page.locator('.admin-table tbody tr').filter({ hasText: year });
    await expect(row.getByRole('button', { name: `Edit ${year}` })).toBeVisible();
    await expect(row.getByRole('button', { name: `Delete ${year}` })).toBeVisible();

    const link = row.locator('a.calendar-url-link');
    await expect(link).toHaveAttribute('target', '_blank');
    expect(await link.getAttribute('rel')).toContain('noopener');
    expect(await link.getAttribute('rel')).toContain('noreferrer');

    await page.getByRole('button', { name: 'Add Calendar' }).click();
    const yearInput = page.getByLabel('Year (e.g. 2026)');
    await expect(yearInput).toBeFocused();
    await yearInput.fill(year);
    await page.getByLabel('Firebase Storage URL').fill('https://example.test/replacement.pdf');
    await page.getByRole('button', { name: 'Add', exact: true }).click();

    const confirm = page.locator('app-confirm-dialog');
    await expect(confirm).toContainText(`A calendar already exists for ${year}`);
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    await expect(yearInput).toHaveValue(year);

    await page.goto('/admin/families');
    await expect(page.locator('.families-table tbody tr')).toHaveCount(2, { timeout: 20000 });
    await page.getByRole('button', { name: 'Add Family' }).click();
    const familyDialog = page.getByRole('dialog').filter({ hasText: 'Add New Family' });
    await expect(familyDialog).toBeVisible();
    await expect(familyDialog.getByLabel('Sort Order')).toBeFocused();
    await familyDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(familyDialog).toBeHidden();
  });

  test('admin families and the people filter offer the same family names', async ({ page }) => {
    await login(page, 'admin');

    await page.goto('/admin/families');
    const adminRows = page.locator('.families-table tbody tr .family-name');
    await expect(adminRows).toHaveCount(2, { timeout: 20000 });
    await expect(adminRows.filter({ hasText: 'Alder' })).toBeVisible();
    await expect(adminRows.filter({ hasText: 'Cedar' })).toBeVisible();
    await expect(page.getByText('No families yet')).toHaveCount(0);
    const adminNames = (await adminRows.allTextContents()).map((name) => name.trim()).sort();

    await page.goto('/people');
    await page.locator('.family-filter-form-field mat-select').click({ force: true });
    const options = page.getByRole('option');
    await expect(options).toHaveCount(adminNames.length);
    const filterNames = (await options.allTextContents()).map((name) => name.trim()).sort();

    expect(filterNames).toEqual(adminNames);
    await page.keyboard.press('Escape');
  });

  test('features: rows carry icon tiles, grouped headings, and contained toggles', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/features');
    await expect(page.getByTestId('feature-toggle-people')).toBeVisible();

    const rows = page.locator('.feature-row');
    await expect(rows).toHaveCount(11);

    const tiles = await page.locator('.feature-row .feature-icon').evaluateAll((elements) =>
      elements.map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          background: getComputedStyle(el).backgroundColor,
          icon: el.querySelector('mat-icon')?.textContent?.trim() ?? '',
        };
      }),
    );
    expect(tiles).toHaveLength(11);
    for (const tile of tiles) {
      expect(tile.width).toBe(32);
      expect(tile.height).toBe(32);
      expect(tile.background).not.toBe('rgba(0, 0, 0, 0)');
      expect(tile.icon).not.toBe('');
    }

    const groups = page.locator('.feature-group');
    await expect(groups).toHaveCount(3);
    const headings = await groups.evaluateAll((elements) =>
      elements.map((group) => {
        const label = group.querySelector('.feature-group-label') as HTMLElement;
        const styles = getComputedStyle(label);
        return {
          top: styles.marginTop,
          bottom: styles.marginBottom,
          border: styles.borderTopWidth,
        };
      }),
    );
    expect(headings[0]).toEqual({ top: '0px', bottom: '8px', border: '0px' });
    expect(headings[1]).toEqual({ top: '20px', bottom: '8px', border: '1px' });
    expect(headings[2]).toEqual({ top: '20px', bottom: '8px', border: '1px' });

    // `.mdc-switch__handle` is the one allowed Material-internal hook: measure
    // the switch button as the track and require the thumb to stay inside it.
    const thumb = async (id: string) =>
      page
        .getByTestId(`feature-toggle-${id}`)
        .locator('button[role="switch"]')
        .evaluate((button) => {
          const track = button.getBoundingClientRect();
          const handle = button.querySelector('.mdc-switch__handle')!.getBoundingClientRect();
          return {
            trackLeft: track.left,
            trackRight: track.right,
            handleLeft: handle.left,
            handleRight: handle.right,
          };
        });

    const off = await thumb('chat');
    const on = await thumb('contacts');
    for (const state of [off, on]) {
      expect(state.handleLeft).toBeGreaterThanOrEqual(state.trackLeft + 1);
      expect(state.handleRight).toBeLessThanOrEqual(state.trackRight - 1);
    }
    expect(on.handleLeft).toBeGreaterThan(off.handleLeft);
  });

  test('features: the dynamic calendar printer toggle is labelled and persists its flag', async ({ page }) => {
    await login(page, 'admin');
    try {
      // Legacy mode (dynamic off) shows the Calendars admin nav.
      await page.goto('/admin');
      await expect(page.getByTestId('admin-nav-link-calendars')).toBeVisible();

      await page.goto('/admin/features');
      const toggle = page.getByTestId('feature-toggle-dynamicCalendarPrinter');
      await expect(toggle).toBeVisible();
      await expect(toggle).toContainText('Dynamic Calendar Printer');
      const switchButton = toggle.locator('button[role="switch"]');
      await expect(switchButton).toHaveAttribute('aria-checked', 'false');

      await switchButton.click();
      await expect(switchButton).toHaveAttribute('aria-checked', 'true');
      await expect
        .poll(async () => (await readDb<{ enabled?: boolean }>('features/dynamicCalendarPrinter'))?.enabled)
        .toBe(true);

      // Dynamic mode hides the Calendars admin nav.
      await page.goto('/admin');
      await expect(page.getByTestId('admin-nav-link-calendars')).toHaveCount(0);
    } finally {
      await setFeatureFlag(page, 'dynamicCalendarPrinter', false);
    }
  });

  test('390x844: the uploads table becomes cards and the album grid is one column without overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'admin');

    await page.goto('/admin/user-uploads');
    await page.getByRole('button', { name: /All \(\d+\)/ }).click();
    await expect(page.getByText('fixture.png').first()).toBeVisible();
    await expect(page.locator('.admin-table thead')).toBeHidden();
    await expect(page.locator('td[data-label="File"]').first()).toBeVisible();

    const uploadsOverflow = await page.evaluate(() => {
      const content = document.querySelector('.admin-content') as HTMLElement;
      return { scrollWidth: content.scrollWidth, clientWidth: content.clientWidth };
    });
    expect(uploadsOverflow.scrollWidth).toBeLessThanOrEqual(uploadsOverflow.clientWidth + 1);

    await page.goto('/admin/photos');
    await expect(page.getByText('E2E Album One')).toBeVisible();
    const columns = await page
      .locator('.admin-album-grid')
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect(columns).toBe(1);

    const albumsOverflow = await page.evaluate(() => {
      const content = document.querySelector('.admin-content') as HTMLElement;
      return { scrollWidth: content.scrollWidth, clientWidth: content.clientWidth };
    });
    expect(albumsOverflow.scrollWidth).toBeLessThanOrEqual(albumsOverflow.clientWidth + 1);
  });

  test('390x844: filter rows and album drill-in actions stay reachable without overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'admin');

    const assertNoOverflow = async () => {
      const content = await page.evaluate(() => {
        const el = document.querySelector('.admin-content') as HTMLElement;
        return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
      });
      expect(content.scrollWidth).toBeLessThanOrEqual(content.clientWidth + 1);
    };

    await page.goto('/admin/user-uploads');
    const uploadsFilters = page.locator('.admin-filter-bar');
    await expect(uploadsFilters).toBeVisible();
    const segmentedHeight = await page
      .locator('.gallery-segmented')
      .evaluate((el) => el.getBoundingClientRect().height);
    expect(segmentedHeight).toBe(36);
    await expect(page.getByRole('button', { name: 'Storage' })).toBeVisible();
    await assertNoOverflow();

    await page.goto('/admin/photos');
    await expect(page.locator('.page-toolbar')).toBeVisible();
    await expect(page.getByLabel('Search')).toBeVisible();
    await expect(page.getByRole('button', { name: 'New Photo Album' })).toBeVisible();
    await assertNoOverflow();

    await page.locator('.admin-album-card', { hasText: 'E2E Album One' }).click();
    await expect(page.locator('.album-photos-header')).toBeVisible();
    for (const name of ['Add Photos', 'Edit Album', 'Delete Album']) {
      const action = page.getByRole('button', { name });
      await expect(action).toBeVisible();
      const box = await action.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(391);
    }
    await assertNoOverflow();

    await page.getByRole('button', { name: 'Edit Album' }).click();
    const renameDialog = page.locator('mat-dialog-container');
    await expect(renameDialog.getByRole('heading', { name: 'Edit Photo Album' })).toBeVisible();
    await expect(renameDialog.getByLabel('Album title')).toHaveValue('E2E Album One');
    await renameDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(renameDialog).toBeHidden();
  });

  test('album drill-in Search narrows photos, shows no-results copy, and clears', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/photos');
    await page.locator('.admin-album-card', { hasText: 'E2E Album One' }).click();
    await expect(page.locator('.admin-photo-card')).toHaveCount(2);

    const filter = page.getByRole('textbox', { name: 'Search' });
    await filter.fill('photo 1-1');
    await expect(page.locator('.admin-photo-card')).toHaveCount(1);
    await expect(page.locator('.album-photos-count')).toHaveText('1 of 2 photos');

    await filter.fill('zzz');
    await expect(page.locator('.admin-photo-card')).toHaveCount(0);
    await expect(page.getByText('We couldn\'t find any photos matching "zzz".')).toBeVisible();

    await page.getByRole('button', { name: 'Clear filter' }).click();
    await expect(page.locator('.admin-photo-card')).toHaveCount(2);
  });

  test('every switch uses the same 36x20 track and unselected tone', async ({ page }) => {
    const trackSize = (locator: import('@playwright/test').Locator) =>
      locator.locator('.mdc-switch__track').evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return { width: Math.round(rect.width), height: Math.round(rect.height) };
      });
    const trackColorToken = (locator: import('@playwright/test').Locator) =>
      locator.locator('.mdc-switch__track').evaluate((el) =>
        getComputedStyle(el).getPropertyValue('--mat-slide-toggle-unselected-track-color').trim(),
      );

    await login(page, 'admin');
    await page.goto('/admin/features');
    await expect(page.getByTestId('feature-toggle-contacts')).toBeVisible();
    const featureTrack = await trackSize(page.getByTestId('feature-toggle-contacts'));
    const featureToken = await trackColorToken(page.getByTestId('feature-toggle-contacts'));
    await expect(
      page.getByTestId('feature-toggle-contacts').locator('.mdc-switch__handle-track'),
    ).toHaveCSS('transition-duration', '0.175s');

    await page.goto('/admin/family-trees');
    await page.getByRole('button', { name: 'New Tree' }).click();
    const archiveDialog = page.locator('mat-dialog-container');
    await expect(archiveDialog).toBeVisible();
    // Wait out the dialog entrance scale so the switch measures its true track.
    await expect(page.locator('.mat-mdc-dialog-surface')).toHaveCSS('transform', 'none');
    const archiveSwitch = archiveDialog.getByRole('switch', { name: 'Published', exact: true });
    await expect(archiveSwitch).toBeVisible();
    const archiveTrack = await trackSize(archiveSwitch);
    const archiveToken = await trackColorToken(archiveSwitch);
    await archiveDialog.getByTestId('archive-cancel').click();
    await expect(archiveDialog).toBeHidden();

    expect(featureTrack).toEqual({ width: 36, height: 20 });
    expect(archiveTrack).toEqual(featureTrack);
    expect(featureToken).not.toBe('');
    expect(archiveToken).toBe(featureToken);
  });
});
