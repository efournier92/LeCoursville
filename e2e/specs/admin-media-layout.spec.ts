import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { openMediaForm } from '../helpers/media-admin';

const dialog = 'mat-dialog-container';

test('video: toolbar button opens the upload dialog and the list stays visible', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/video');

  const openButton = page.getByTestId('admin-video-open-form');
  await expect(openButton).toBeVisible();
  await expect(page.locator('app-page-toolbar').getByTestId('admin-media-search')).toBeVisible();
  await expect(page.locator('.media-list-header')).toHaveCount(0);
  await expect(page.locator('.admin-media-upload-upload-form')).toHaveCount(0);
  await expect(page.locator('app-media-list')).toBeVisible();
  await expect(page.locator('app-media-list .media-list-item').first()).toBeVisible();
  await expect(page.locator('app-page-toolbar .page-toolbar-meta')).toContainText(/\d+ items?/);

  await openButton.click();
  await expect(page.locator(dialog)).toBeVisible();
  await expect(page.locator(dialog).locator('.app-dialog-title')).toContainText(/new video/i);

  await page.locator(dialog).locator('.app-dialog-close').click();
  await expect(page.locator(dialog)).toBeHidden();
});

test('video: toolbar filter narrows the library', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/video');

  await expect(page.locator('.media-list-item').first()).toBeVisible();

  await page.getByTestId('admin-media-search').fill('zzz-no-match');
  await expect(page.locator('.media-list-item')).toHaveCount(0);
  await expect(page.locator('.no-results-message')).toBeVisible();
  await expect(page.locator('app-page-toolbar .page-toolbar-meta')).toContainText(/0 items?/);

  await page.locator('app-page-toolbar [aria-label="Clear"]').click();
  await expect(page.locator('.media-list-item').first()).toBeVisible();
  await expect(page.locator('app-page-toolbar .page-toolbar-meta')).not.toContainText(/^0 items?$/);
});

test('audio: toolbar button opens the album dialog', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/audio');

  const openButton = page.getByTestId('admin-audio-open-form');
  await expect(openButton).toBeVisible();
  await expect(page.locator('.admin-media-upload-upload-form')).toHaveCount(0);
  await expect(page.locator('app-media-list')).toBeVisible();

  await openButton.click();
  await expect(page.locator(dialog)).toBeVisible();
  await expect(page.locator(dialog).locator('.app-dialog-title')).toContainText(/new audio album/i);

  await page.locator(dialog).locator('.app-dialog-close').click();
  await expect(page.locator(dialog)).toBeHidden();
});

test('video: selecting a library row opens a prefilled edit dialog', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/video');

  await expect(page.locator('app-media-list .media-list-item').first()).toBeVisible();
  await page.locator('app-media-list .media-list-item').first().click();

  await expect(page.locator(dialog)).toBeVisible();
  await expect(page.locator(dialog).locator('.app-dialog-title')).toContainText(/edit video/i);
  await expect(page.locator(dialog).locator('input[name="videoTitle"]')).not.toHaveValue('');

  await page.locator(dialog).locator('.app-dialog-close').click();
  await expect(page.locator(dialog)).toBeHidden();
});

test('create buttons share a plus icon, brand fill, and 36px height across pages', async ({ page }) => {
  await login(page, 'admin');

  await page.goto('/admin/video');
  const videoBtn = page.getByTestId('admin-video-open-form');
  await expect(videoBtn).toBeVisible();
  await expect(videoBtn.locator('mat-icon')).toHaveText('add');
  expect(Math.round((await videoBtn.boundingBox())!.height)).toBe(36);
  const brandColor = await videoBtn.evaluate((el) => getComputedStyle(el).backgroundColor);

  await page.goto('/admin/audio');
  const audioBtn = page.getByTestId('admin-audio-open-form');
  await expect(audioBtn).toBeVisible();
  await expect(audioBtn.locator('mat-icon')).toHaveText('add');
  expect(Math.round((await audioBtn.boundingBox())!.height)).toBe(36);

  await page.goto('/admin/photos');
  const newAlbum = page.getByRole('button', { name: 'New Photo Album' });
  await expect(newAlbum).toBeVisible();
  await expect(newAlbum.locator('mat-icon')).toHaveText('add');
  expect(Math.round((await newAlbum.boundingBox())!.height)).toBe(36);
  await expect(newAlbum).toHaveClass(/mat-mdc-unelevated-button/);
  const albumColor = await newAlbum.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(albumColor).not.toBe('rgba(0, 0, 0, 0)');
  expect(albumColor).toBe(brandColor);

  const uploadFolder = page.getByRole('button', { name: 'Upload Folder' });
  await expect(uploadFolder.locator('mat-icon')).toHaveText('create_new_folder');
  await expect(uploadFolder).toHaveClass(/mat-mdc-unelevated-button/);
  const uploadColor = await uploadFolder.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(uploadColor).toBe(albumColor);
});

test('photos filter outline matches the media filter outline', async ({ page }) => {
  const readOutline = async (path: string) => {
    await page.goto(path);
    const field = page.locator('.page-toolbar .media-toolbar-filter').first();
    await expect(field).toBeVisible();
    return field.evaluate((el) => {
      const token = getComputedStyle(el).getPropertyValue('--mat-form-field-outlined-outline-color').trim();
      if (token) return token;
      const outline = el.querySelector('.mdc-notched-outline__leading');
      return outline ? getComputedStyle(outline).borderTopColor : '';
    });
  };

  await login(page, 'admin');
  const videoColor = await readOutline('/admin/video');
  const photosColor = await readOutline('/admin/photos');
  expect(videoColor).not.toBe('');
  expect(photosColor).toBe(videoColor);
});

test('video: phone layout keeps the button and dialog within the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'admin');
  await page.goto('/admin/video');

  await expect(page.getByTestId('admin-video-open-form')).toBeVisible();
  await openMediaForm(page, 'video');
  await expect(page.locator(dialog)).toBeVisible();

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
});
