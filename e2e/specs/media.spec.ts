import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, Page, Locator } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { openMediaForm } from '../helpers/media-admin';
import { deleteDb, readDb, writeDb } from '../helpers/admin-db';
import { get } from '../helpers/rules';
import { sinkGet, sinkHead, sinkPut, sinkUrl } from '../helpers/sink';

test.afterEach(async ({ collector }) => collector.assertClean());

/** Closes the open media dialog and waits for the overlay to leave. */
async function closeMediaForm(page: Page): Promise<void> {
  await page.locator('mat-dialog-container .app-dialog-close').click();
  await expect(page.locator('mat-dialog-container')).toBeHidden();
}

const FIXTURE_DIR = join(process.cwd(), 'dist/lecoursville/browser/assets/e2e-fixtures');
const fixturePath = (name: string): string => join(FIXTURE_DIR, name);

interface MediaRecord {
  id: string;
  title: string;
  fileName?: string;
  folderName?: string;
  duration?: string;
  listing?: string[];
  urls?: { download: string; icon: string };
  type?: string;
  format?: string;
  storage?: {
    managed?: boolean;
    key?: string;
    iconKey?: string;
    batchId?: string;
    bytes?: number;
    contentType?: string;
    uploadedByHash?: string;
    folder?: string;
    coverKey?: string;
    zipKey?: string;
    trackKeys?: string[];
    albumId?: string;
  };
  [field: string]: unknown;
}

function mediaRow(page: Page, title: string): Locator {
  return page.locator('.media-list-item').filter({ hasText: title }).first();
}

async function allMedia(): Promise<Record<string, MediaRecord>> {
  return (await readDb<Record<string, MediaRecord>>('media')) ?? {};
}

async function findMediaByKey(key: string): Promise<MediaRecord | null> {
  const media = await allMedia();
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

/**
 * Selects the MP4 and settles thumbnail capture before supplying the override.
 * Waiting for either the preview or the capture error keeps the override from
 * racing the async frame capture that file selection starts.
 */
async function prepareVideo(page: Page, fileName = 'fixture.mp4'): Promise<Locator> {
  const form = page.locator('.admin-media-upload-upload-form');
  await page.getByTestId('video-file-input').setInputFiles(fixturePath(fileName));
  await expect(form.locator('input[name="videoStorageName"]')).not.toHaveValue('');
  const settled = page
    .getByTestId('video-thumbnail-preview')
    .or(page.getByTestId('video-upload-error'));
  await expect(settled).toBeVisible();
  await page.getByTestId('video-thumbnail-input').setInputFiles(fixturePath('fixture.png'));
  await expect(page.getByTestId('video-thumbnail-preview')).toBeVisible();
  await openAdvanced(form);
  return form;
}

/** Opens the Advanced disclosure without toggling it closed when already open. */
async function openAdvanced(panel: Locator): Promise<void> {
  const details = panel.locator('details.media-form-advanced');
  if (!(await details.evaluate((el: HTMLDetailsElement) => el.open))) {
    await details.locator('summary').click();
  }
  await expect(details).toHaveJSProperty('open', true);
}

async function waitForRecordByKey(storageName: string): Promise<MediaRecord> {
  const key = `Video/${storageName}.mp4`;
  await expect.poll(async () => (await findMediaByKey(key))?.id ?? null).not.toBeNull();
  return (await findMediaByKey(key)) as MediaRecord;
}

async function uploadManaged(
  page: Page,
  storageName: string,
  title?: string,
): Promise<MediaRecord> {
  await openMediaForm(page, 'video');
  const form = await prepareVideo(page);
  if (title !== undefined) {
    await form.locator('input[name="videoTitle"]').fill(title);
  }
  await form.locator('input[name="videoDate"]').fill('2026');
  await form.locator('input[name="videoStorageName"]').fill(storageName);
  await form.locator('.admin-form-action-button-upload').click();
  await expect(page.getByTestId('video-upload-success')).toContainText(
    `Saved "${title ?? 'fixture'}".`,
  );
  return waitForRecordByKey(storageName);
}

const ALBUM_TRACKS = ['01-fixture.mp3', '02-fixture.mp3'];

function albumCard(page: Page): Locator {
  return page.locator('app-admin-media-upload-audio-album');
}

/** Mirrors the app's plus-for-space folder convention for ASCII titles. */
function albumFolderFor(title: string): string {
  return title.trim().replace(/ +/g, '+');
}

function albumKeys(folder: string) {
  return {
    folderPath: `Music/Albums/${folder}`,
    cover: `Music/Albums/Covers/${folder}.jpg`,
    zip: `Music/Albums/Zips/${folder}.zip`,
    track: (fileName: string) => `Music/Albums/${folder}/${fileName}`,
  };
}

async function openAlbumUpload(page: Page): Promise<Locator> {
  await login(page, 'admin');
  await page.goto('/admin/audio');
  await openMediaForm(page, 'audio');
  const card = albumCard(page);
  await expect(card.locator('input[name="albumTitle"]')).toBeVisible();
  return card;
}

async function findAlbumByFolder(folder: string): Promise<MediaRecord | null> {
  const media = await allMedia();
  return (
    Object.values(media).find(
      (record) => record?.type === 'audio-album' && record?.folderName === folder,
    ) ?? null
  );
}

async function waitForAlbum(folder: string): Promise<MediaRecord> {
  await expect.poll(async () => (await findAlbumByFolder(folder))?.id ?? null).not.toBeNull();
  return (await findAlbumByFolder(folder)) as MediaRecord;
}

interface AlbumOptions {
  title: string;
  tracks?: string[];
  manualZip?: boolean;
  zipFile?: string;
}

/**
 * Fills the album form and settles cover extraction before any upload click.
 * Cover extraction runs async from file selection; waiting on the preview or
 * the validation error keeps the click from racing it.
 */
async function prepareAlbum(page: Page, options: AlbumOptions): Promise<Locator> {
  const card = albumCard(page);
  const folder = albumFolderFor(options.title);
  await card.locator('input[name="albumTitle"]').fill(options.title);
  await expect(card.locator('input[name="albumFolderName"]')).toHaveValue(folder);

  const tracks = options.tracks ?? ALBUM_TRACKS;
  if (tracks.length > 0) {
    await card.getByTestId('album-tracks-input').setInputFiles(tracks.map(fixturePath));
    await expect(card.locator('.album-track-row')).toHaveCount(tracks.length);
    await expect(
      card.getByTestId('album-cover-preview').or(card.getByTestId('album-upload-error')),
    ).toBeVisible();
  }

  if (options.manualZip) {
    await openAdvanced(card);
    await card.getByRole('switch', { name: 'Use my own zip' }).click();
    await expect(card.getByTestId('album-zip-input')).toBeVisible();
    if (options.zipFile) {
      await card.getByTestId('album-zip-input').setInputFiles(fixturePath(options.zipFile));
    }
  }
  return card;
}

async function uploadAlbum(
  page: Page,
  options: AlbumOptions,
): Promise<MediaRecord> {
  const card = await prepareAlbum(page, options);
  await card.locator('.admin-form-action-button-upload').click();
  await expect(page.getByTestId('album-upload-success')).toContainText(
    `Saved album "${options.title}".`,
  );
  return waitForAlbum(albumFolderFor(options.title));
}

async function findBatchForAsset(key: string): Promise<string | null> {
  const batches = (await readDb<Record<string, { assets?: Array<{ key?: string }> }>>(
    'mediaUploads',
  )) ?? {};
  const entry = Object.entries(batches).find(([, batch]) =>
    (batch?.assets ?? []).some((asset) => asset?.key === key),
  );
  return entry?.[0] ?? null;
}

interface UploadBatch {
  status?: string;
  assets?: Array<{ role?: string; key?: string; size?: number }>;
}

async function readBatchForAsset(
  key: string,
): Promise<{ id: string; batch: UploadBatch } | null> {
  const id = await findBatchForAsset(key);
  if (!id) {
    return null;
  }
  const batch = await readDb<UploadBatch>(`mediaUploads/${id}`);
  return batch ? { id, batch } : null;
}

async function batchesForFolder(folder: string): Promise<string[]> {
  const folderPath = `Music/Albums/${folder}`;
  const batches =
    (await readDb<Record<string, { assets?: Array<{ key?: string }> }>>('mediaUploads')) ?? {};
  return Object.entries(batches)
    .filter(([, batch]) =>
      (batch?.assets ?? []).some(
        (asset) => typeof asset?.key === 'string' && asset.key.startsWith(`${folderPath}/`),
      ),
    )
    .map(([id]) => id);
}

/**
 * Removes every record and batch an album case could have created. Sink objects
 * are covered by the per-project reset, so nothing here touches the sink.
 */
async function cleanupAlbumFolder(folder: string): Promise<void> {
  const folderPath = `Music/Albums/${folder}`;
  const media = (await readDb<Record<string, MediaRecord>>('media')) ?? {};
  const entries = Object.entries(media);
  const albumEntry = entries.find(
    ([, record]) => record?.type === 'audio-album' && record?.folderName === folder,
  );
  const album = albumEntry?.[1];
  const trackEntries = entries.filter(([, record]) => {
    const key = record?.storage?.key;
    return typeof key === 'string' && key.startsWith(`${folderPath}/`);
  });

  const recordIds = new Set<string>([
    ...(album?.listing ?? []),
    ...trackEntries.map(([id]) => id),
    ...(albumEntry ? [albumEntry[0]] : []),
  ]);
  for (const id of recordIds) {
    await deleteDb(`media/${id}`);
    await deleteDb(`mediaDeletions/${id}`);
  }

  const batches = (await readDb<Record<string, { assets?: Array<{ key?: string }> }>>(
    'mediaUploads',
  )) ?? {};
  for (const [id, batch] of Object.entries(batches)) {
    const belongs = (batch?.assets ?? []).some(
      (asset) =>
        typeof asset?.key === 'string' &&
        (asset.key.startsWith(`${folderPath}/`) ||
          asset.key === albumKeys(folder).cover ||
          asset.key === albumKeys(folder).zip),
    );
    if (belongs) {
      await deleteDb(`mediaUploads/${id}`);
    }
  }
}

test.describe('media', () => {
  test('signed-out explorer without an id redirects to sign-in', async ({ page }) => {
    await page.goto('/media/explorer');
    await expect(page).toHaveURL('/signin');
    await expect(page.getByTestId('auth-email')).toBeVisible();
  });

  test('signed-out audio and video routes still redirect to sign-in', async ({ page }) => {
    for (const route of ['/media/audio', '/media/video']) {
      await page.goto(route);
      await expect(page).toHaveURL('/signin');
      await expect(page.getByTestId('auth-email')).toBeVisible();
    }
  });

  test('signed-out shared link plays the referenced item', async ({ page }) => {
    await page.goto('/media/explorer?id=media-audio');
    await expect(page).toHaveURL(/\/media\/explorer\?id=media-audio$/);
    await expect(page.locator('.audio-player-container')).toBeVisible();
    await expect(page.locator('.audio-player-element')).toHaveAttribute('src', /fixture\.wav/);
    await expect(page.getByTestId('auth-email')).toHaveCount(0);
    await expect(page.locator('.media-list-item')).toHaveCount(0);

    // A copied link to a Drive video must also open signed out. Stub the
    // external iframe so the assertion does not depend on the network.
    await page.route('https://drive.google.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html></html>' }),
    );
    await page.goto('/media/explorer?id=media-video', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/media\/explorer\?id=media-video$/);
    const videoFrame = page.locator('app-video-player-drive-iframe iframe.video-iframe');
    await expect(videoFrame).toBeVisible();
    await expect(videoFrame).toHaveAttribute(
      'src',
      'https://drive.google.com/file/d/e2efixture/preview',
    );
    await expect(videoFrame).toHaveAttribute('title', 'E2E Video');
    await expect(page.getByTestId('auth-email')).toHaveCount(0);
    await expect(page.locator('.media-list-item')).toHaveCount(0);

    // A native (non-Drive) shared link opens the inline player without auth.
    await page.goto('/media/explorer?id=media-video-s3');
    await expect(page).toHaveURL(/\/media\/explorer\?id=media-video-s3$/);
    const nativePlayer = page.getByTestId('native-video-player');
    await expect(nativePlayer).toBeVisible();
    await expect(nativePlayer).toHaveAttribute(
      'src',
      'http://localhost:5000/assets/e2e-fixtures/fixture.mp4',
    );
    await expect(page.getByTestId('auth-email')).toHaveCount(0);
    await expect(page.locator('.media-list-item')).toHaveCount(0);
  });

  test('media list keeps the loading skeleton up instead of flashing the empty state', async ({ page }) => {
    await login(page, 'admin');
    // Hold only the media list query: auth must resolve so app-media-list mounts,
    // but the list data stays pending underneath the loading skeleton.
    let release = () => {};
    await page.routeWebSocket(/ws:\/\/[^/]*:9000\/.*/, (ws) => {
      const server = ws.connectToServer();
      const held: (string | Buffer)[] = [];
      let released = false;
      release = () => {
        released = true;
        for (const message of held.splice(0)) {
          server.send(message);
        }
      };
      ws.onMessage((message) => {
        const text = message.toString();
        const isMediaListQuery = (() => {
          try {
            return JSON.parse(text)?.d?.b?.p === '/media';
          } catch {
            return false;
          }
        })();
        if (isMediaListQuery && !released) {
          held.push(message);
          return;
        }
        server.send(message);
      });
    });
    await page.goto('/media/explorer');
    // Data is held: the list must still be loading, not claim it found nothing.
    await expect(page.getByTestId('media-skeleton')).toBeVisible();
    await expect(page.getByText("We couldn't find any media.")).toHaveCount(0);
    release();
    await expect(page.locator('.media-list-item').first()).toBeVisible({ timeout: 15000 });
  });

  test('detail: the breadcrumb clears the selection back to the list', async ({ page }) => {
    await login(page, 'admin');

    await page.goto('/media/video');
    await mediaRow(page, 'E2E S3 Video').click();
    let back = page.locator('.media-explorer-back');
    await expect(back).toHaveAccessibleName('All Video');
    await expect(page.getByTestId('native-video-player')).toBeVisible();
    await back.click();
    await expect(page.getByTestId('native-video-player')).toHaveCount(0);
    await expect(
      page.locator('.media-list-item').filter({ hasText: 'E2E S3 Video' }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/media\/video$/);

    await page.goto('/media/audio');
    await mediaRow(page, 'E2E Audio').click();
    back = page.locator('.media-explorer-back');
    await expect(back).toHaveAccessibleName('All Audio');
    await back.click();
    await expect(page.locator('.audio-player-container')).toHaveCount(0);
    await expect(
      page.locator('.media-list-item').filter({ hasText: 'E2E Audio' }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/media\/audio$/);
  });

  test('explorer lists the seeded media entries', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');
    await expect(page.getByText('E2E Audio').first()).toBeVisible();
    await expect(page.getByText('E2E Doc').first()).toBeVisible();
    await expect(page.getByText('E2E Video').first()).toBeVisible();
    await expect(page.getByText('E2E S3 Video').first()).toBeVisible();
  });

  test('only public media is exposed; admins still see non-public and hidden records', async ({ page }) => {
    // The public index is world-readable, but excludes non-public and hidden.
    const publicIndex = await get('publicMedia');
    expect(publicIndex.status).toBe(200);
    const records = await publicIndex.json();
    expect(records).toHaveProperty('media-video');
    expect(records).not.toHaveProperty('media-not-public');
    expect(records).not.toHaveProperty('media-hidden');

    // The private node stays closed to signed-out visitors.
    expect((await get('media')).status).not.toBe(200);

    // An approved admin still sees every record, including both edge cases.
    await login(page, 'admin');
    await page.goto('/admin/video');
    await expect(page.getByText('E2E Not Public Video').first()).toBeVisible();
    await expect(page.getByText('E2E Hidden Video').first()).toBeVisible();
  });

  test('the publicMedia trigger mirrors visible records and drops the rest', async () => {
    const id = `e2e-pub-${Date.now()}`;
    const record = {
      id,
      title: 'E2E Public Trigger',
      artist: '',
      date: '2026',
      folderName: 'E2E',
      fileName: 'fixture.mp4',
      isSticky: false,
      isHidden: false,
      isPublic: true,
      listing: [],
      urls: { download: 'http://localhost:5000/assets/e2e-fixtures/fixture.mp4', icon: '' },
      type: 'video',
      format: 'video/mp4',
      dateUpdated: new Date().toISOString(),
    };

    try {
      await writeDb(`media/${id}`, record);
      await expect
        .poll(async () => !!(await readDb(`publicMedia/${id}`)), { timeout: 15000 })
        .toBe(true);

      await writeDb(`media/${id}`, { ...record, isPublic: false });
      await expect
        .poll(async () => !!(await readDb(`publicMedia/${id}`)), { timeout: 15000 })
        .toBe(false);

      await writeDb(`media/${id}`, { ...record, isHidden: true });
      await expect
        .poll(async () => !!(await readDb(`publicMedia/${id}`)), { timeout: 15000 })
        .toBe(false);

      await writeDb(`media/${id}`, record);
      await expect
        .poll(async () => !!(await readDb(`publicMedia/${id}`)), { timeout: 15000 })
        .toBe(true);

      await deleteDb(`media/${id}`);
      await expect
        .poll(async () => !!(await readDb(`publicMedia/${id}`)), { timeout: 15000 })
        .toBe(false);
    } finally {
      await deleteDb(`media/${id}`);
      await deleteDb(`publicMedia/${id}`);
    }
  });

  test('video player renders a native element for a CloudFront URL', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video-s3');
    const nativePlayer = page.getByTestId('native-video-player');
    await expect(nativePlayer).toBeVisible();
    await expect(nativePlayer).toHaveAttribute(
      'src',
      'http://localhost:5000/assets/e2e-fixtures/fixture.mp4',
    );
    await expect(nativePlayer).toHaveAttribute(
      'poster',
      'http://localhost:5000/assets/e2e-fixtures/fixture.png',
    );
    await expect(nativePlayer).toHaveAttribute('playsinline', '');
    await expect(nativePlayer).toHaveAttribute('aria-label', 'E2E S3 Video');
  });

  test('video: the native player actually plays', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video-s3');
    const nativePlayer = page.getByTestId('native-video-player');
    await expect(nativePlayer).toBeVisible();

    // Autoplay can be blocked; drive play explicitly and wait for time to
    // advance, which proves decoding and playback rather than just metadata.
    await nativePlayer.evaluate((el) => (el as HTMLVideoElement).play().catch(() => {}));
    await expect
      .poll(
        async () => nativePlayer.evaluate((el) => (el as HTMLVideoElement).currentTime),
        { timeout: 15000 },
      )
      .toBeGreaterThan(0);
    await expect
      .poll(
        async () => nativePlayer.evaluate((el) => (el as HTMLVideoElement).readyState),
        { timeout: 15000 },
      )
      .toBeGreaterThanOrEqual(2);
    await expect(page.locator('.video-error')).toHaveCount(0);
  });

  test('video: selecting one autoplays it muted', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');
    await mediaRow(page, 'E2E S3 Video').click();

    const nativePlayer = page.getByTestId('native-video-player');
    await expect(nativePlayer).toBeVisible();
    await expect
      .poll(
        async () => nativePlayer.evaluate((el) => (el as HTMLVideoElement).readyState),
        { timeout: 15000 },
      )
      .toBeGreaterThanOrEqual(2);
    await expect
      .poll(async () => nativePlayer.evaluate((el) => (el as HTMLVideoElement).muted))
      .toBe(true);
    await expect
      .poll(
        async () => nativePlayer.evaluate((el) => (el as HTMLVideoElement).paused),
        { timeout: 15000 },
      )
      .toBe(false);
  });

  test('video: a phone selection scrolls the player into view and autoplays', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'admin');
    await page.goto('/media/explorer');

    // Start at the row, the way a thumb scrolls to it, then tap.
    const row = mediaRow(page, 'E2E S3 Video');
    await row.scrollIntoViewIfNeeded();
    await row.click();

    const nativePlayer = page.getByTestId('native-video-player');
    await expect(nativePlayer).toBeVisible();
    await expect
      .poll(async () => nativePlayer.evaluate((el) => (el as HTMLVideoElement).muted))
      .toBe(true);
    await expect
      .poll(
        async () => nativePlayer.evaluate((el) => (el as HTMLVideoElement).paused),
        { timeout: 15000 },
      )
      .toBe(false);
    await expect
      .poll(async () =>
        nativePlayer.evaluate((el) => {
          const top = el.getBoundingClientRect().top;
          return top >= -1 && top < window.innerHeight / 2;
        }),
      )
      .toBe(true);
  });

  test('detail: phone rows give each item a 64px tap target', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video-s3');

    const rows = page.locator('.media-list-item');
    await expect(rows.first()).toBeVisible();
    const heights = await rows.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().height),
    );
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(64);
  });

  test('detail: audio and video rows share the same density styling', async ({ page }) => {
    await login(page, 'admin');

    await page.goto('/media/video?id=media-video-s3');
    const videoHeight = await page
      .locator('.media-list-item')
      .first()
      .evaluate((el) => el.getBoundingClientRect().height);

    await page.goto('/media/audio?id=media-audio');
    const audioHeight = await page
      .locator('.media-list-item')
      .first()
      .evaluate((el) => el.getBoundingClientRect().height);

    expect(videoHeight).toBeGreaterThanOrEqual(56);
    expect(audioHeight).toBeGreaterThanOrEqual(56);
    expect(audioHeight).toBeCloseTo(videoHeight, 0);
  });

  test('video: download and share are compact secondary actions', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video-s3');

    const actions = page.locator('.media-explorer-actions-container');
    await expect(actions.getByRole('button', { name: /Download/ })).toBeVisible();
    await expect(actions.getByRole('button', { name: /Share/ })).toBeVisible();

    const layout = await page.evaluate(() => {
      const actionsEl = document.querySelector('.media-explorer-actions-container')!;
      const buttons = Array.from(actionsEl.querySelectorAll('button'));
      const downloadEl = buttons.find((button) => button.textContent?.includes('Download'))!;
      const shareEl = buttons.find((button) => button.textContent?.includes('Share'))!;
      const container = actionsEl.getBoundingClientRect();
      const d = downloadEl.getBoundingClientRect();
      const s = shareEl.getBoundingClientRect();
      return {
        containerWidth: container.width,
        downloadWidth: d.width,
        shareWidth: s.width,
        downloadY: d.y,
        shareY: s.y,
        downloadHeight: d.height,
        downloadBorder: getComputedStyle(downloadEl).borderTopWidth,
        shareBorder: getComputedStyle(shareEl).borderTopWidth,
      };
    });
    // Neither action stretches across the rail or wears a bordered CTA shell.
    expect(layout.downloadWidth).toBeLessThan(layout.containerWidth * 0.6);
    expect(layout.shareWidth).toBeLessThan(layout.containerWidth * 0.6);
    expect(layout.downloadY).toBeCloseTo(layout.shareY, 0);
    expect(layout.downloadHeight).toBeGreaterThanOrEqual(40);
    expect(layout.downloadHeight).toBeLessThanOrEqual(48);
    expect(layout.downloadBorder).toBe('0px');
    expect(layout.shareBorder).toBe('0px');
  });

  test('video: a legacy Google Docs file link routes to the Drive iframe player', async ({ page }) => {
    await page.route('https://docs.google.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html></html>' }),
    );
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video-docs');
    await expect(page.locator('app-video-player-drive-iframe')).toBeVisible();
    await expect(page.getByTestId('native-video-player')).toHaveCount(0);
  });

  test('video: reselecting a failed source retries and shows the error again', async ({ page }) => {
    await page.route('**/assets/e2e-fixtures/fixture.mp4', (route) =>
      route.fulfill({ status: 200, contentType: 'text/plain', body: 'not a video' }),
    );
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video-s3');
    await expect(page.locator('.video-error')).toBeVisible();
    await expect(page.locator('.video-open-link')).toHaveCount(0);

    await page.locator('.media-list-item').filter({ hasText: 'E2E S3 Video' }).first().click();
    await expect(page.locator('.video-error')).toBeVisible();
  });

  test('video: a broken source shows an announced error instead of a blank player', async ({ page }) => {
    await page.route('**/assets/e2e-fixtures/fixture.mp4', (route) =>
      route.fulfill({ status: 200, contentType: 'text/plain', body: 'not a video' }),
    );
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video-s3');

    const error = page.locator('.video-error');
    await expect(error).toBeVisible();
    await expect(error).toHaveAttribute('role', 'alert');
    await expect(error).toContainText('could not be played');
  });

  test('video: an unrecognized Drive link shows the in-app fallback with retry', async ({ page }) => {
    const id = 'media-video-unrecognized';
    await writeDb(`media/${id}`, {
      id,
      title: 'E2E Unrecognized Video',
      artist: '',
      date: '2026',
      folderName: 'E2E',
      fileName: 'fixture.mp4',
      isSticky: false,
      isHidden: false,
      listing: [],
      urls: { download: 'https://drive.google.com/not-a-file/abc', icon: '' },
      type: 'video',
      format: 'video/mp4',
      dateUpdated: new Date().toISOString(),
      duration: '00:30',
    });

    try {
      await login(page, 'admin');
      await page.goto(`/media/explorer?id=${id}`);

      const fallback = page.locator('.video-fallback');
      await expect(fallback).toBeVisible();
      await expect(fallback.locator('.video-error')).toHaveAttribute('role', 'alert');
      await expect(fallback.getByRole('button', { name: 'Try again' })).toBeVisible();
      await expect(page.locator('iframe.video-iframe')).toHaveCount(0);

      // The fallback sizes to its content: no reserved 16:9 player box.
      const fallbackBox = await page.locator('.video-iframe-container').boundingBox();
      expect(fallbackBox!.height).toBeLessThan(260);
    } finally {
      await deleteDb(`media/${id}`);
    }
  });

  test('video: detail shows a back link, title, date, and duration', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video');

    const back = page.locator('.media-explorer-back');
    await expect(back).toBeVisible();
    await expect(back).toHaveAccessibleName('All Media');
    await expect(back).toHaveAttribute('type', 'button');
    await expect(page.locator('.media-explorer-title')).toHaveText('E2E Video');
    await expect(page.locator('.media-explorer-meta')).toContainText('2026');
    await expect(page.locator('.media-explorer-meta')).toContainText('0:30');
    await expect(page.locator('.media-explorer-meta')).not.toContainText('00:30');
    await expect(page.locator('.media-explorer-meta-sep')).toHaveText('·');
    await expect(page.locator('input[name="media-explorer-filter"]')).toHaveCount(0);
  });

  test('video: player top edge is on the first screen at 844x390', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video-s3');

    const player = page.getByTestId('native-video-player');
    await expect(player).toBeVisible();
    const box = await player.boundingBox();
    expect(box!.y).toBeLessThan(320);
  });

  test('list route keeps the filter field', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');

    await expect(page.locator('input[name="media-explorer-filter"]')).toBeVisible();
  });

  test('detail: related rows keep their year even when it matches the open item', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video');

    const row = mediaRow(page, 'E2E S3 Video');
    await expect(row.locator('.media-details-year')).toHaveText('2026');
    await expect(row.locator('.media-details-artist')).toHaveCount(0);
    await expect(row.locator('.media-details-location')).toHaveCount(0);
    await expect(row).toHaveAccessibleName(/E2E S3 Video/);

    const layout = await row.evaluate((el) => {
      const details = el.querySelector('.media-details-compact') as HTMLElement;
      return {
        display: getComputedStyle(details).display,
        flexWrap: getComputedStyle(el).flexWrap,
      };
    });
    expect(layout.display).toBe('flex');
    expect(layout.flexWrap).toBe('nowrap');
  });

  test('detail: related rows show a year that differs from the open item', async ({ page }) => {
    const id = 'media-video-2019';
    await writeDb(`media/${id}`, {
      id,
      title: 'E2E Older Video',
      artist: '',
      date: '2019',
      folderName: 'E2E',
      fileName: 'fixture.mp4',
      isSticky: false,
      isHidden: false,
      listing: [],
      urls: {
        download: 'http://localhost:5000/assets/e2e-fixtures/fixture.mp4',
        icon: '',
      },
      type: 'video',
      format: 'video/mp4',
      dateUpdated: new Date().toISOString(),
      duration: '00:10',
    });

    try {
      await login(page, 'admin');
      await page.goto('/media/explorer?id=media-video');

      await expect(
        mediaRow(page, 'E2E Older Video').locator('.media-details-year'),
      ).toHaveText('2019');
    } finally {
      await deleteDb(`media/${id}`);
    }
  });

  test('detail: the sidebar marks the selected row and moves it on reselect', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/video');
    await mediaRow(page, 'E2E S3 Video').click();

    const selected = page.locator('.media-list-item-selected');
    await expect(selected).toHaveCount(1);
    await expect(selected).toHaveAttribute('aria-current', 'true');
    await expect(selected).toContainText('E2E S3 Video');

    const layout = await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll('.media-list-item'));
      const selectedEl = document.querySelector('.media-list-item-selected') as HTMLElement;
      const other = items.find((el) => el !== selectedEl) as HTMLElement;
      return {
        selectedBackground: getComputedStyle(selectedEl).backgroundColor,
        otherBackground: getComputedStyle(other).backgroundColor,
        accent: getComputedStyle(selectedEl).boxShadow,
      };
    });
    expect(layout.selectedBackground).not.toBe(layout.otherBackground);
    expect(layout.accent).toContain('inset');

    await mediaRow(page, 'E2E Video').click();
    await expect(page.locator('.media-list-item-selected')).toHaveCount(1);
    await expect(page.locator('.media-list-item-selected')).toContainText('E2E Video');
  });

  test('detail: related list renders as dense rows with title, artist, and year', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video');

    const list = page.locator('app-media-list .media-list-container');
    await expect(list).toHaveClass(/media-list-dense/);

    const rows = page.locator('.media-list-item');
    await expect(rows.nth(0)).toBeVisible();
    const first = await rows.nth(0).boundingBox();
    const second = await rows.nth(1).boundingBox();
    expect(second!.y).toBeGreaterThan(first!.y);
    expect(Math.abs(first!.x - second!.x)).toBeLessThanOrEqual(1);
    // Dense list rows, not tall cover tiles.
    expect(first!.height).toBeLessThan(64);

    await expect(rows.nth(0).locator('.media-details-name')).not.toBeEmpty();
    await expect(page.locator('.media-details-artist').first()).toBeVisible();

    const borderBottom = await rows.nth(0).evaluate(
      (el) => getComputedStyle(el).borderBottomWidth,
    );
    expect(borderBottom).toBe('1px');
  });

  test('detail: the related rail scrolls on its own without moving the page', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video');
    // Short viewport forces the seven-item rail to overflow its own box.
    await page.setViewportSize({ width: 1280, height: 280 });

    const rail = page.locator('.media-list-container.col-lg-5');
    await expect(rail).toHaveCSS('position', 'sticky');
    await expect(rail).toHaveCSS('overflow-y', 'auto');

    const metrics = await rail.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

    const pageBefore = await page.evaluate(() => window.scrollY);
    await rail.evaluate((el) => {
      el.scrollTop = 120;
    });
    const railTop = await rail.evaluate((el) => el.scrollTop);
    const pageAfter = await page.evaluate(() => window.scrollY);

    expect(railTop).toBeGreaterThan(0);
    expect(pageAfter).toBe(pageBefore);
  });

  test('video: actions render above the player, right aligned', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-video-s3');
    const player = page.getByTestId('native-video-player');
    await expect(player).toBeVisible();

    const actions = page.locator('.media-explorer-actions-container');
    await expect(actions.getByRole('button', { name: /Download/ })).toBeVisible();
    await expect(actions.getByRole('button', { name: /Share/ })).toBeVisible();

    const layout = await page.evaluate(() => {
      const playerEl = document.querySelector('[data-testid="native-video-player"]')!;
      const actionsEl = document.querySelector('.media-explorer-actions-container')!;
      const buttons = Array.from(actionsEl.querySelectorAll('button'));
      const rightmost = Math.max(
        ...buttons.map((button) => button.getBoundingClientRect().right),
      );
      return {
        abovePlayer:
          actionsEl.getBoundingClientRect().bottom <= playerEl.getBoundingClientRect().top,
        justifyContent: getComputedStyle(actionsEl).justifyContent,
        downloadRightGap: actionsEl.getBoundingClientRect().right - rightmost,
      };
    });
    expect(layout.abovePlayer).toBe(true);
    expect(layout.justifyContent).toBe('flex-end');
    expect(layout.downloadRightGap).toBeCloseTo(0, 0);
  });

  test('doc: actions render above the document viewer, right aligned', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-doc');
    const viewer = page.locator('.doc-viewer-container').first();
    await expect(viewer).toBeVisible({ timeout: 20000 });

    const actions = page.locator('.media-explorer-actions-container');
    await expect(actions.getByRole('button', { name: /Share/ })).toBeVisible();
    const layout = await page.evaluate(() => {
      const viewerEl = document.querySelector('.doc-viewer-container')!;
      const actionsEl = document.querySelector('.media-explorer-actions-container')!;
      return {
        beforeViewer:
          actionsEl.getBoundingClientRect().bottom <= viewerEl.getBoundingClientRect().top,
        justifyContent: getComputedStyle(actionsEl).justifyContent,
      };
    });
    expect(layout.beforeViewer).toBe(true);
    expect(layout.justifyContent).toBe('flex-end');
  });

  test('photo album: actions render above the album, right aligned', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer?id=media-photo-album');
    const album = page.locator('app-photo-album');
    await expect(album).toBeAttached();

    const actions = page.locator('.media-explorer-actions-container');
    await expect(actions.getByRole('button', { name: /Download/ })).toBeVisible();
    await expect(actions.getByRole('button', { name: /Share/ })).toBeVisible();
    const layout = await page.evaluate(() => {
      const albumEl = document.querySelector('app-photo-album')!;
      const actionsEl = document.querySelector('.media-explorer-actions-container')!;
      return {
        beforeAlbum:
          actionsEl.getBoundingClientRect().bottom <= albumEl.getBoundingClientRect().top,
        justifyContent: getComputedStyle(actionsEl).justifyContent,
      };
    });
    expect(layout.beforeAlbum).toBe(true);
    expect(layout.justifyContent).toBe('flex-end');
  });

  test('music: actions render above the track list, right aligned', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');
    await page.getByText('E2E Audio').first().click();

    const tracklist = page.locator('.audio-player-tracklist');
    const actions = page.locator('.media-explorer-actions-container');
    await expect(tracklist).toBeVisible();
    await expect(actions.locator('button', { hasText: 'Share' })).toBeVisible();

    const layout = await page.evaluate(() => {
      const tracklistEl = document.querySelector('.audio-player-tracklist')!;
      const actionsEl = document.querySelector('.media-explorer-actions-container')!;
      return {
        beforeTracklist:
          actionsEl.getBoundingClientRect().bottom <=
          tracklistEl.getBoundingClientRect().top,
        justifyContent: getComputedStyle(actionsEl).justifyContent,
      };
    });
    expect(layout.beforeTracklist).toBe(true);
    expect(layout.justifyContent).toBe('flex-end');
  });

  test('audio: player shell renders and the local WAV plays', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');
    await page.getByText('E2E Audio').first().click();
    await expect(page.locator('.audio-player-container')).toBeVisible();
    const audio = page.locator('.audio-player-element');
    await expect(audio).toHaveAttribute('src', /fixture\.wav/);
    // Autoplay can be blocked; drive play explicitly and wait for time to advance.
    await audio.evaluate((el) => (el as HTMLAudioElement).play().catch(() => {}));
    await expect
      .poll(async () => (await audio.evaluate((el) => (el as HTMLAudioElement).currentTime)) ?? 0, {
        timeout: 15000,
      })
      .toBeGreaterThan(0);
  });

  test('media card thumbnail renders square with no radius', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');
    const row = mediaRow(page, 'E2E S3 Video');
    await expect(row).toBeVisible();

    await expect(row.locator('.imageContainer')).toHaveCSS('border-radius', '0px');
    await expect(row.locator('.imageCenterer img')).toHaveCSS('border-radius', '0px');
    await expect(row).toHaveCSS('border-radius', '8px');
  });

  test('video thumbnail preview renders 1:1 with no radius', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/video');
    await openMediaForm(page, 'video');
    await prepareVideo(page);

    const preview = page.getByTestId('video-thumbnail-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toHaveCSS('border-radius', '0px');
    const ratio = await preview.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return rect.height ? rect.width / rect.height : 0;
    });
    expect(ratio).toBeCloseTo(1, 1);
  });

  test('media: separate pages, advanced disclosure, and dialog actions', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/video');
    await openMediaForm(page, 'video');

    await expect(page.locator('app-admin-media-upload-video')).toBeVisible();
    await expect(page.locator('app-admin-media-upload-audio-album')).toHaveCount(0);
    await expect(page.getByTestId('video-file-input')).toBeVisible();

    const advanced = page.locator('app-admin-media-upload-video details.media-form-advanced');
    await expect(advanced).toHaveAttribute('open', '');
    await expect(page.getByLabel('Storage name')).toBeVisible();
    await advanced.locator('summary').click();
    await expect(advanced).not.toHaveAttribute('open', '');
    await expect(page.getByLabel('Storage name')).toBeHidden();
    await advanced.locator('summary').click();
    await expect(advanced).toHaveAttribute('open', '');
    await expect(page.getByLabel('Storage name')).toBeVisible();
    // The switch conversion must not leave a literal `>` text node behind.
    await expect(advanced).not.toContainText('>');

    await page.getByTestId('video-file-input').setInputFiles(fixturePath('fixture.mp4'));
    await expect(page.getByTestId('video-thumbnail-preview')).toBeVisible();

    // A dialog scrolls its whole body, so the footer is a normal block rather
    // than a bar pinned to the admin-content scrollport.
    const footer = page.locator('app-admin-media-upload-video .media-form-footer');
    await expect(footer).toHaveCSS('position', 'static');

    await page.goto('/admin/audio');
    await openMediaForm(page, 'audio');
    const audioPanel = page.locator('app-admin-media-upload-audio-album');
    await expect(audioPanel).toBeVisible();
    await expect(audioPanel.getByLabel('Album tracks')).toBeVisible();
    await expect(page.locator('app-admin-media-upload-video')).toHaveCount(0);
    await expect(audioPanel).not.toContainText('>');
  });

  test('audio cover preview renders with no radius', async ({ page }) => {
    const card = await openAlbumUpload(page);
    await prepareAlbum(page, { title: `E2E Cover radius ${Date.now()}` });

    const cover = card.getByTestId('album-cover-preview');
    await expect(cover).toBeVisible();
    await expect(cover).toHaveCSS('border-radius', '0px');
  });

  test('audio: selecting an album autoplays from track 1', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/audio');
    await page.getByText('E2E Audio').first().click();

    const tracks = page.locator('.audio-player-track');
    const audio = page.locator('.audio-player-element');
    await expect(tracks).toHaveCount(2);
    await expect(tracks.nth(0)).toHaveClass(/active/);
    await expect(tracks.nth(0)).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.audio-player-track-title')).toHaveText('E2E Track');
    // Track 1 and track 2 use different fixture files, so the source proves
    // the queue started at the first track rather than merely loading one.
    await expect(audio).toHaveAttribute('src', /fixture\.wav$/);
    await expect(audio).not.toHaveAttribute('src', /fixture-2\.wav/);
    await expect(page.locator('.audio-player-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(async () => audio.evaluate((el) => (el as HTMLAudioElement).paused), {
        timeout: 15000,
      })
      .toBe(false);

    await page.locator('.audio-player-toggle').click();
  });

  test('audio: transport plays, advances and pauses', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');
    await page.getByText('E2E Audio').first().click();

    const audio = page.locator('.audio-player-element');
    const toggle = page.locator('.audio-player-toggle');
    const elapsed = page.locator('.audio-player-elapsed');
    // Wait for the initial autoplay request to start or settle; toggling while
    // play() is still pending can abort the resumed playback.
    await expect
      .poll(async () =>
        audio.evaluate((el) => {
          const media = el as HTMLAudioElement;
          return media.paused || media.currentTime > 0;
        }),
      )
      .toBe(true);
    if (!(await audio.evaluate((el) => (el as HTMLAudioElement).paused))) {
      await toggle.click();
    }
    await expect
      .poll(async () => audio.evaluate((el) => (el as HTMLAudioElement).paused))
      .toBe(true);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    const startTime = await audio.evaluate((el) => (el as HTMLAudioElement).currentTime);
    const startElapsed = ((await elapsed.textContent()) ?? '').trim();

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(async () => (await audio.evaluate((el) => (el as HTMLAudioElement).currentTime)) ?? 0, {
        timeout: 15000,
      })
      .toBeGreaterThan(startTime);
    await expect.poll(async () => ((await elapsed.textContent()) ?? '').trim()).not.toBe(startElapsed);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect
      .poll(async () => audio.evaluate((el) => (el as HTMLAudioElement).paused))
      .toBe(true);
  });

  test('audio: clicking a track autoplays it', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');
    await page.getByText('E2E Audio').first().click();

    const audio = page.locator('.audio-player-element');
    const toggle = page.locator('.audio-player-toggle');
    const tracks = page.locator('.audio-player-track');
    await expect(tracks).toHaveCount(2);
    await expect(tracks.nth(1)).not.toHaveClass(/active/);

    await tracks.nth(1).click();

    await expect(tracks.nth(1)).toHaveClass(/active/);
    await expect(tracks.nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.audio-player-track-title')).toHaveText('E2E Track Two');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(async () => (await audio.evaluate((el) => (el as HTMLAudioElement).currentTime)) ?? 0, {
        timeout: 15000,
      })
      .toBeGreaterThan(0);
    await expect.poll(async () => audio.evaluate((el) => (el as HTMLAudioElement).paused)).toBe(false);

    await toggle.click();
  });

  test('audio: transport controls are keyboard reachable and announce state', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');
    await page.getByText('E2E Audio').first().click();

    const toggle = page.locator('.audio-player-toggle');
    const seek = page.getByLabel('Seek');
    const total = page.locator('.audio-player-total');
    await expect.poll(async () => ((await total.textContent()) ?? '').trim()).not.toBe('0:00');

    // Selecting the album autoplays; start the keyboard proof from paused.
    if ((await toggle.getAttribute('aria-pressed')) === 'true') {
      await toggle.click();
    }
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    // WebKit's default Tab policy skips non-text controls, so prove keyboard
    // reachability by focusability plus DOM order, then drive the slider.
    const transport = await page.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll(
          '.audio-player-toggle, .audio-player-seek, .audio-player-mute, .audio-player-volume',
        ),
      ) as HTMLElement[];
      const index = (selector: string) => nodes.findIndex((n) => n.matches(selector));
      return {
        focusable: nodes.every((n) => n.tabIndex >= 0 && !(n as HTMLButtonElement).disabled),
        toggleBeforeSeek: index('.audio-player-toggle') < index('.audio-player-seek'),
        seekBeforeMute: index('.audio-player-seek') < index('.audio-player-mute'),
      };
    });
    expect(transport.focusable).toBe(true);
    expect(transport.toggleBeforeSeek).toBe(true);
    expect(transport.seekBeforeMute).toBe(true);

    await seek.focus();
    await expect(seek).toBeFocused();
    await expect(seek).toHaveAttribute('aria-valuetext', /^\d+:\d{2} of \d+:\d{2}$/);
    // Arrow-key seeking is native range behaviour and the component's
    // onSeek wiring is owned by the unit spec; this e2e owns focus and ARIA.
  });

  test('audio: the play/pause toggle uses the brand green fill', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');
    await page.getByText('E2E Audio').first().click();

    const toggle = page.locator('.audio-player-toggle');
    const seek = page.getByLabel('Seek');
    await expect(toggle).toBeVisible();
    await expect(seek).toBeVisible();

    const brandPrimary = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = getComputedStyle(document.documentElement)
        .getPropertyValue('--color-brand-primary')
        .trim();
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    });

    // Brand solid (#27744A), not the near-black neutral control fill.
    await expect(toggle).toHaveCSS('background-color', 'rgb(39, 116, 74)');
    await expect(toggle).not.toHaveCSS('background-color', 'rgb(35, 42, 50)');
    await expect(seek).not.toHaveCSS('accent-color', brandPrimary);
  });

  test('resume control keeps the accent colours, never white on white', async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem(
        'mediaUploadBatch:e2e-resume-visual',
        JSON.stringify({
          batchId: 'e2e-resume-visual',
          kind: 'video',
          mode: 'create',
          storageName: 'e2e-resume-visual',
          folderName: '',
          createdAt: Date.now(),
        }),
      );
    });
    await login(page, 'admin');
    await page.goto('/admin/video');
    await openMediaForm(page, 'video');

    const resume = page.getByRole('button', { name: 'Resume upload' });
    await expect(resume).toBeVisible();

    const color = await resume.evaluate((el) => getComputedStyle(el).color);
    expect(color).not.toBe('rgb(255, 255, 255)');

    const cardBackground = await page
      .locator('mat-dialog-container .mat-mdc-dialog-surface')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    const buttonBackground = await resume.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(buttonBackground).not.toBe(cardBackground);
  });

  test('video: player shell (drive iframe) renders; playback not asserted', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');
    await page.getByText('E2E Video').first().click();
    await expect(page.locator('iframe.video-iframe')).toBeVisible();
  });

  test('doc: the PDF viewer container renders', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/explorer');
    await page.getByText('E2E Doc').first().click();
    await expect(page.locator('.doc-viewer-container').first()).toBeVisible({ timeout: 20000 });
  });

  test('video upload keeps the form and shows the duplicate message', async ({ page }) => {
    const storageName = `e2e-duplicate-${Date.now()}`;
    let created: MediaRecord | null = null;

    try {
      await login(page, 'admin');
      await page.goto('/admin/video');
      created = await uploadManaged(page, storageName);

      const form = await prepareVideo(page);
      await form.locator('input[name="videoDate"]').fill('2026');
      await form.locator('input[name="videoStorageName"]').fill(storageName);
      await form.locator('.admin-form-action-button-upload').click();

      await expect(page.getByTestId('video-upload-error')).toContainText(
        `A record named "Video/${storageName}.mp4" already exists. Delete it or choose a different name.`,
      );
      await expect(form.locator('input[name="videoTitle"]')).toHaveValue('fixture');
      await expect(form.locator('input[name="videoDate"]')).toHaveValue('2026');
      await expect(form.locator('input[name="videoStorageName"]')).toHaveValue(storageName);
    } finally {
      await cleanupRecord(created?.id);
    }
  });

  test('video upload rejects a non-MP4 file', async ({ page }) => {
    const before = Object.keys(await allMedia()).sort();

    await login(page, 'admin');
    await page.goto('/admin/video');
    await openMediaForm(page, 'video');
    await page.getByTestId('video-file-input').setInputFiles(fixturePath('fixture.wav'));

    await expect(page.getByTestId('video-upload-error')).toContainText('Choose an MP4 file.');
    expect(Object.keys(await allMedia()).sort()).toEqual(before);
  });

  test('video upload requires a title and date', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/video');
    await openMediaForm(page, 'video');
    const form = await prepareVideo(page);

    await form.locator('input[name="videoDate"]').fill('');
    await form.locator('.admin-form-action-button-upload').click();
    await expect(page.getByTestId('video-upload-error')).toContainText(
      'Enter the date before uploading.',
    );

    await form.locator('input[name="videoTitle"]').fill('');
    await form.locator('.admin-form-action-button-upload').click();
    await expect(page.getByTestId('video-upload-error')).toContainText(
      'Enter the title before uploading.',
    );
  });

  test('video metadata edit preserves storage', async ({ page }) => {
    const storageName = `e2e-edit-${Date.now()}`;
    let created: MediaRecord | null = null;

    try {
      await login(page, 'admin');
      await page.goto('/admin/video');
      created = await uploadManaged(page, storageName);

      await expect(mediaRow(page, 'fixture')).toBeVisible();
      await closeMediaForm(page);
      await mediaRow(page, 'fixture').click();
      const form = page.locator('.admin-media-upload-upload-form');
      await openAdvanced(form);
      await expect(form.locator('input[name="videoDuration"]')).toBeVisible();

      await form.locator('input[name="videoTitle"]').fill('fixture edited');
      await form.locator('input[name="videoDate"]').fill('2025');
      await form.locator('input[name="videoDuration"]').fill('3:45');
      const sticky = form.getByRole('switch', { name: 'Is Sticky' });
      const hidden = form.getByRole('switch', { name: 'Hide from Lists' });
      await expect(sticky).toHaveAttribute('aria-checked', 'false');
      await sticky.click();
      await hidden.click();
      await expect(sticky).toHaveAttribute('aria-checked', 'true');
      await expect(hidden).toHaveAttribute('aria-checked', 'true');
      await form.locator('.admin-form-action-button-upload').click();
      await expect(page.getByTestId('video-upload-success')).toContainText(
        'Saved "fixture edited".',
      );

      const updated = await readDb<MediaRecord>(`media/${created.id}`);
      expect(updated?.title).toBe('fixture edited');
      expect(updated?.date).toBe('2025');
      expect(updated?.duration).toBe('3:45');
      expect(updated?.isSticky).toBe(true);
      expect(updated?.isHidden).toBe(true);
      expect(updated?.storage?.key).toBe(created.storage?.key);
      expect(updated?.storage?.iconKey).toBe(created.storage?.iconKey);
      expect(updated?.urls).toEqual(created.urls);
    } finally {
      await cleanupRecord(created?.id);
    }
  });

  test('video replace reuses the icon when no thumbnail is supplied', async ({ page }) => {
    const storageName = `e2e-replace-${Date.now()}`;
    const title = `E2E Replace ${storageName}`;
    let created: MediaRecord | null = null;

    try {
      await login(page, 'admin');
      await page.goto('/admin/video');
      created = await uploadManaged(page, storageName, title);
      const key = created.storage?.key as string;
      const iconKey = created.storage?.iconKey as string;
      const originalBytes = await sinkGet(key);
      expect(originalBytes).not.toBeNull();

      await closeMediaForm(page);
      await mediaRow(page, title).click();
      const form = page.locator('.admin-media-upload-upload-form');
      await openAdvanced(form);
      await expect(form.locator('input[name="videoDuration"]')).toBeVisible();

      await page
        .getByRole('switch', { name: 'Replace video file' }).click();
      await expect(page.getByTestId('video-file-input')).toBeVisible();
      await page.getByTestId('video-file-input').setInputFiles(fixturePath('fixture-2.mp4'));
      await expect(page.locator('.media-file-name')).toHaveText('fixture-2.mp4');
      await expect(
        page
          .getByTestId('video-thumbnail-preview')
          .or(page.getByTestId('video-upload-error')),
      ).toBeVisible();

      const replacement = readFileSync(fixturePath('fixture-2.mp4'));
      await form.locator('.admin-form-action-button-upload').click();
      // The record write lands before the toast; waiting on the stored size
      // keeps the toast assertion from carrying the whole upload latency.
      // 30s timeout: webkit full-suite load can exceed the 15s default (ledger C-20261023-01).
      await expect
        .poll(async () => (await readDb<MediaRecord>(`media/${created?.id}`))?.storage?.bytes, {
          timeout: 30_000,
        })
        .toBe(replacement.length);
      // 30s timeout: webkit full-suite load can exceed the 15s default (ledger C-20261023-01).
      await expect(page.getByTestId('video-upload-success')).toContainText(`Saved "${title}".`, {
        timeout: 30_000,
      });

      const updated = await readDb<MediaRecord>(`media/${created.id}`);
      expect(updated?.id).toBe(created.id);
      expect(updated?.storage?.key).toBe(key);
      expect(updated?.storage?.iconKey).toBe(iconKey);

      // 30s timeout: webkit full-suite load can exceed the 15s default (ledger C-20261023-01).
      await expect
        .poll(async () => (await sinkGet(key))?.equals(replacement), { timeout: 30_000 })
        .toBe(true);
      expect(originalBytes?.equals(replacement)).toBe(false);
    } finally {
      await cleanupRecord(created?.id);
    }
  });

  test('video delete removes the record from the library', async ({ page }) => {
    const storageName = `e2e-delete-${Date.now()}`;
    const title = `E2E Delete ${storageName}`;
    let created: MediaRecord | null = null;

    try {
      await login(page, 'admin');
      await page.goto('/admin/video');
      created = await uploadManaged(page, storageName, title);

      await closeMediaForm(page);
      await mediaRow(page, title).click();
      await page.locator('.admin-form-action-button-delete').click();
      await page.getByRole('button', { name: 'Delete video' }).click();
      await expect(page.getByTestId('video-upload-success')).toContainText(
        `Deleted "${title}".`,
      );

      await expect(mediaRow(page, title)).toHaveCount(0);
    } finally {
      await cleanupRecord(created?.id, created?.storage?.batchId);
    }
  });

  test('legacy video delete stays database-only', async ({ page }) => {
    const original = await readDb<MediaRecord>('media/media-video');
    expect(original).not.toBeNull();

    try {
      await login(page, 'admin');
      await page.goto('/admin/video');
      await mediaRow(page, 'E2E Video').click();
      await openAdvanced(page.locator('.admin-media-upload-upload-form'));
      await expect(page.locator('input[name="videoDuration"]')).toBeVisible();

      await page.locator('.admin-form-action-button-delete').click();
      await page.getByRole('button', { name: 'Delete video' }).click();
      await expect(page.getByTestId('video-upload-success')).toContainText(
        'Deleted "E2E Video".',
      );
      await expect.poll(async () => readDb('media/media-video')).toBeNull();
      await expect(page.locator('.admin-error')).toHaveCount(0);
    } finally {
      if (original) {
        await writeDb('media/media-video', original);
      }
      await deleteDb('mediaDeletions/media-video');
    }
  });

  test('retry finalize does not re-upload', async ({ page }) => {
    const storageName = `e2e-retry-${Date.now()}`;
    const key = `Video/${storageName}.mp4`;
    let created: MediaRecord | null = null;
    let videoPuts = 0;
    let finalizePosts = 0;

    await page.route(/emulatorMediaSink/, async (route, request) => {
      if (request.method() === 'PUT') {
        const putKey = new URL(request.url()).searchParams.get('key') ?? '';
        if (putKey === key) {
          videoPuts += 1;
        }
      }
      await route.continue();
    });
    await page.route(/finalizeMediaUpload/, async (route, request) => {
      if (request.method() !== 'POST') {
        await route.continue();
        return;
      }
      finalizePosts += 1;
      if (finalizePosts === 1) {
        await route.fulfill({
          status: 500,
          headers: {
            'access-control-allow-origin': 'http://localhost:5000',
            'content-type': 'application/json',
          },
          body: JSON.stringify({ error: { status: 'INTERNAL', message: 'forced failure' } }),
        });
        return;
      }
      await route.continue();
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/video');
      await openMediaForm(page, 'video');
      const form = await prepareVideo(page);
      await form.locator('input[name="videoDate"]').fill('2026');
      await form.locator('input[name="videoStorageName"]').fill(storageName);
      await form.locator('.admin-form-action-button-upload').click();

      await expect(page.getByTestId('video-upload-error')).toContainText(
        'The file uploaded but the record could not be saved. Choose Retry to finish saving.',
      );
      await expect(page.getByTestId('video-finalize-reason')).toContainText(
        'forced failure',
      );
      // The reason line stacks beneath the message, not beside it.
      const stacked = await page.getByTestId('video-upload-error').evaluate((el) => {
        const reason = el.querySelector('.admin-error-reason')!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el.firstChild as Node);
        return {
          messageBottom: range.getBoundingClientRect().bottom,
          reasonTop: reason.top,
        };
      });
      expect(stacked.reasonTop).toBeGreaterThanOrEqual(stacked.messageBottom - 1);
      const retry = page.locator('.admin-form-action-button-retry');
      await expect(retry).toBeVisible();
      await retry.click();
      await expect(page.getByTestId('video-upload-success')).toContainText('Saved "fixture".');

      created = await waitForRecordByKey(storageName);
      expect(videoPuts).toBe(1);
      expect(finalizePosts).toBe(2);
    } finally {
      await cleanupRecord(created?.id);
    }
  });

  test('video upload controls expose labels and live regions', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/video');
    await openMediaForm(page, 'video');

    await expect(page.getByLabel('Video file')).toBeVisible();
    await openAdvanced(page.locator('.admin-media-upload-upload-form'));
    await expect(page.getByLabel('Storage name')).toBeVisible();
    await expect(page.getByLabel('Thumbnail frame')).toBeVisible();
    await expect(page.getByLabel('Choose thumbnail image')).toBeVisible();

    const progress = page.getByTestId('video-upload-progress');
    await expect(progress).toHaveAttribute('role', 'status');

    await page.locator('.admin-form-action-button-upload').click();
    const error = page.getByTestId('video-upload-error');
    await expect(error).toBeVisible();
    await expect(error).toHaveAttribute('role', 'alert');
  });

  test('album upload generates the zip and saves tracks', async ({ page }) => {
    const title = `E2E Album generated ${Date.now()}`;
    const folder = albumFolderFor(title);
    const keys = albumKeys(folder);

    try {
      await openAlbumUpload(page);
      const card = await prepareAlbum(page, { title });

      const rows = card.locator('.album-track-row');
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toHaveCSS('border-top-width', '0px');
      await expect(rows.nth(0)).toHaveCSS('border-top-style', 'none');
      await expect(rows.nth(0).locator('input')).toHaveValue('01 fixture');
      await expect(rows.nth(1).locator('input')).toHaveValue('02 fixture');
      await expect(rows.nth(0).locator('.album-track-file')).toHaveText('01-fixture.mp3');
      await expect(rows.nth(1).locator('.album-track-file')).toHaveText('02-fixture.mp3');
      await expect(card.getByTestId('album-cover-source')).toHaveText('From track art');
      await expect(card.getByTestId('album-cover-preview')).toBeVisible();
      await expect(card.locator('.media-zip-controls')).toContainText(
        'Album zip will be generated',
      );

      const album = await uploadAlbum(page, { title });

      expect(album.listing?.length).toBe(2);
      const trackIds = album.listing as string[];
      expect(new Set(trackIds).size).toBe(2);
      expect(album.storage?.managed).toBe(true);
      expect(album.storage?.folder).toBe(keys.folderPath);
      expect(album.urls?.icon).toBe(sinkUrl(keys.cover));
      expect(album.urls?.download).toBe(sinkUrl(keys.zip));
      expect(album.storage?.trackKeys).toEqual([
        keys.track('01-fixture.mp3'),
        keys.track('02-fixture.mp3'),
      ]);

      const tracks = await Promise.all(
        trackIds.map((id) => readDb<MediaRecord>(`media/${id}`)),
      );
      expect(tracks.every((track) => track?.type === 'audio-track')).toBe(true);
      expect(tracks.every((track) => track?.storage?.albumId === album.id)).toBe(true);
      expect(tracks.every((track) => track?.urls?.icon === album.urls?.icon)).toBe(true);
      expect(tracks.map((track) => track?.storage?.key).sort()).toEqual([
        keys.track('01-fixture.mp3'),
        keys.track('02-fixture.mp3'),
      ]);

      for (const key of [
        keys.cover,
        keys.zip,
        keys.track('01-fixture.mp3'),
        keys.track('02-fixture.mp3'),
      ]) {
        const head = await sinkHead(key);
        expect(head).not.toBeNull();
        expect(head?.batchId).toBe(album.storage?.batchId);
      }
    } finally {
      await cleanupAlbumFolder(folder);
    }
  });

  test('album upload requires tracks', async ({ page }) => {
    const title = `E2E Album empty ${Date.now()}`;
    const folder = albumFolderFor(title);

    try {
      await openAlbumUpload(page);
      const card = albumCard(page);
      await card.locator('input[name="albumTitle"]').fill(title);
      await card.locator('.admin-form-action-button-upload').click();

      await expect(card.getByTestId('album-upload-error')).toContainText(
        'Add at least one MP3 track.',
      );
      expect(await findAlbumByFolder(folder)).toBeNull();
    } finally {
      await cleanupAlbumFolder(folder);
    }
  });

  test('album upload requires a cover when the track has none', async ({ page }) => {
    const title = `E2E Album noart ${Date.now()}`;
    const folder = albumFolderFor(title);

    try {
      await openAlbumUpload(page);
      const card = albumCard(page);
      await card.locator('input[name="albumTitle"]').fill(title);
      await card.getByTestId('album-tracks-input').setInputFiles(fixturePath('fixture-noart.mp3'));

      await expect(card.locator('.album-track-row')).toHaveCount(1);
      await expect(card.getByTestId('album-upload-error')).toContainText('Add a cover image.');
      await expect(card.getByTestId('album-cover-preview')).toHaveCount(0);

      await card.locator('.admin-form-action-button-upload').click();
      await expect(card.getByTestId('album-upload-error')).toContainText('Add a cover image.');
      expect(await findAlbumByFolder(folder)).toBeNull();
    } finally {
      await cleanupAlbumFolder(folder);
    }
  });

  test('album upload accepts a manual zip override', async ({ page }) => {
    const title = `E2E Album manualzip ${Date.now()}`;
    const folder = albumFolderFor(title);
    const keys = albumKeys(folder);

    try {
      await openAlbumUpload(page);
      const album = await uploadAlbum(page, {
        title,
        manualZip: true,
        zipFile: 'fixture.zip',
      });

      const stored = await sinkGet(keys.zip);
      expect(stored).not.toBeNull();
      expect(stored?.equals(readFileSync(fixturePath('fixture.zip')))).toBe(true);
      expect(album.urls?.download).toBe(sinkUrl(keys.zip));
    } finally {
      await cleanupAlbumFolder(folder);
    }
  });

  test('album folder uses the plus convention', async ({ page }) => {
    const stamp = Date.now();
    const title = `E2E Album ${stamp}`;
    const folder = `E2E+Album+${stamp}`;
    const keys = albumKeys(folder);

    try {
      await openAlbumUpload(page);
      const card = albumCard(page);
      await card.locator('input[name="albumTitle"]').fill(title);
      await expect(card.getByTestId('album-folder-preview')).toContainText(
        `Music/Albums/${folder}/`,
      );

      const album = await uploadAlbum(page, { title });

      expect(album.folderName).toBe(folder);
      expect(decodeURIComponent(String(album.urls?.download))).toContain('E2E+Album');
      expect(decodeURIComponent(String(album.urls?.icon))).toContain('E2E+Album');
      expect(album.urls?.download).toBe(sinkUrl(keys.zip));

      const trackIds = album.listing as string[];
      for (const id of trackIds) {
        const track = await readDb<MediaRecord>(`media/${id}`);
        expect(decodeURIComponent(String(track?.urls?.download))).toContain('E2E+Album');
        expect(track?.storage?.key?.startsWith(`${keys.folderPath}/`)).toBe(true);
      }
    } finally {
      await cleanupAlbumFolder(folder);
    }
  });

  test('album metadata edit changes titles and order without rewriting tracks', async ({ page }) => {
    const title = `E2E Album edit ${Date.now()}`;
    const editedTitle = `${title} edited`;
    const folder = albumFolderFor(title);

    try {
      await openAlbumUpload(page);
      const created = await uploadAlbum(page, { title });
      const originalListing = created.listing as string[];
      const [firstId, secondId] = originalListing;
      const beforeFirst = await readDb<MediaRecord>(`media/${firstId}`);
      const beforeSecond = await readDb<MediaRecord>(`media/${secondId}`);

      await closeMediaForm(page);
      const card = albumCard(page);
      await page.locator('app-media-list .media-list-item').filter({ hasText: title }).first().click();
      await expect(card.locator('input[name="albumFolderName"]')).toHaveCount(0);
      await expect(card).toContainText(
        'To change tracks, delete this album and upload it again.',
      );

      await card.locator('input[name="albumTitle"]').fill(editedTitle);
      await card.locator('.album-track-row').nth(0).locator('input').fill('Intro edited');
      await card.getByRole('button', { name: 'Move track down' }).first().click();
      await expect(card.locator('.album-track-file')).toHaveText([
        '02-fixture.mp3',
        '01-fixture.mp3',
      ]);

      await openAdvanced(card);
      const sticky = card.getByRole('switch', { name: 'Is Sticky' });
      const hidden = card.getByRole('switch', { name: 'Hide from Lists' });
      await expect(sticky).toHaveAttribute('aria-checked', 'false');
      await sticky.click();
      await hidden.click();
      await expect(sticky).toHaveAttribute('aria-checked', 'true');
      await expect(hidden).toHaveAttribute('aria-checked', 'true');

      await card.locator('.admin-form-action-button-upload').click();
      await expect(page.getByTestId('album-upload-success')).toContainText(
        `Saved album "${editedTitle}".`,
      );

      const updated = await readDb<MediaRecord>(`media/${created.id}`);
      expect(updated?.title).toBe(editedTitle);
      expect(updated?.isSticky).toBe(true);
      expect(updated?.isHidden).toBe(true);
      expect(updated?.listing).toEqual([secondId, firstId]);
      expect(updated?.storage?.trackKeys).toEqual(created.storage?.trackKeys);
      expect(updated?.storage?.coverKey).toBe(created.storage?.coverKey);
      expect(updated?.storage?.zipKey).toBe(created.storage?.zipKey);
      expect(updated?.urls).toEqual(created.urls);

      const afterFirst = await readDb<MediaRecord>(`media/${firstId}`);
      const afterSecond = await readDb<MediaRecord>(`media/${secondId}`);
      expect(afterFirst?.title).toBe('Intro edited');
      expect(afterSecond?.title).toBe(beforeSecond?.title);
      expect(afterFirst?.urls).toEqual(beforeFirst?.urls);
      expect(afterSecond?.urls).toEqual(beforeSecond?.urls);
    } finally {
      await cleanupAlbumFolder(folder);
    }
  });

  test('album delete cascades records and objects', async ({ page }) => {
    const title = `E2E Album delete ${Date.now()}`;
    const folder = albumFolderFor(title);
    const keys = albumKeys(folder);
    let album: MediaRecord | null = null;

    try {
      await openAlbumUpload(page);
      album = await uploadAlbum(page, { title });
      const trackIds = album.listing as string[];
      const albumId = album.id;

      await closeMediaForm(page);
      const card = albumCard(page);
      await page.locator('app-media-list .media-list-item').filter({ hasText: title }).first().click();
      await card.locator('.admin-form-action-button-delete').click();
      await page.getByRole('button', { name: 'Delete album' }).click();
      await expect(page.getByTestId('album-upload-success')).toContainText(
        `Deleted "${title}".`,
      );

      await expect.poll(async () => readDb(`media/${albumId}`)).toBeNull();
      for (const id of trackIds) {
        await expect.poll(async () => readDb(`media/${id}`)).toBeNull();
      }
      for (const key of [
        keys.cover,
        keys.zip,
        keys.track('01-fixture.mp3'),
        keys.track('02-fixture.mp3'),
      ]) {
        await expect.poll(async () => sinkHead(key)).toBeNull();
      }
    } finally {
      await cleanupAlbumFolder(folder);
      if (album?.id) {
        await deleteDb(`mediaDeletions/${album.id}`);
      }
    }
  });

  test('cancel cleans up the batch and objects', async ({ page }) => {
    const title = `E2E Album cancel ${Date.now()}`;
    const folder = albumFolderFor(title);
    const keys = albumKeys(folder);
    const firstTrackKey = keys.track('01-fixture.mp3');

    let markHeld: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      markHeld = resolve;
    });
    let releaseHeld: () => void = () => {};
    const release = new Promise<void>((resolve) => {
      releaseHeld = resolve;
    });
    let canceled = false;

    await page.route(/emulatorMediaSink/, async (route, request) => {
      if (request.method() === 'PUT') {
        const key = new URL(request.url()).searchParams.get('key') ?? '';
        if (key === firstTrackKey) {
          markHeld();
          await release;
          if (canceled) {
            try {
              await route.abort('failed');
            } catch {
              // Cancel unsubscribed and the browser already dropped the request.
            }
            return;
          }
        }
      }
      await route.continue();
    });

    try {
      await openAlbumUpload(page);
      const card = await prepareAlbum(page, { title });
      await card.locator('.admin-form-action-button-upload').click();
      await held;

      await expect
        .poll(async () => (await findBatchForAsset(firstTrackKey)) ?? null)
        .not.toBeNull();
      const batchId = (await findBatchForAsset(firstTrackKey)) as string;

      await card.locator('.admin-form-action-button-cancel').click();
      await expect.poll(async () => readDb(`mediaUploads/${batchId}`)).toBeNull();
      await expect.poll(async () => sinkHead(firstTrackKey)).toBeNull();
      await expect.poll(async () => sinkHead(keys.cover)).toBeNull();
      await expect.poll(async () => sinkHead(keys.zip)).toBeNull();
    } finally {
      canceled = true;
      releaseHeld();
      await page.unroute(/emulatorMediaSink/);
      await cleanupAlbumFolder(folder);
    }
  });

  test('resume after reload completes the missing asset', async ({ page }) => {
    const title = `E2E Album resume ${Date.now()}`;
    const folder = albumFolderFor(title);
    const keys = albumKeys(folder);
    const secondTrackKey = keys.track('02-fixture.mp3');
    let album: MediaRecord | null = null;

    // Store the bytes in the sink, then fail the browser response, so the
    // reload sees a complete batch while the client still believes it failed.
    await page.route(/emulatorMediaSink/, async (route, request) => {
      if (
        request.method() === 'PUT' &&
        new URL(request.url()).searchParams.get('key') === secondTrackKey
      ) {
        // Intercepted XHR uploads expose no body buffer, so replay the fixture
        // bytes explicitly while the sink still stores the real object.
        await route.fetch({ postData: readFileSync(fixturePath('02-fixture.mp3')) });
        await route.fulfill({
          status: 500,
          headers: {
            'access-control-allow-origin': 'http://localhost:5000',
            'content-type': 'text/plain',
          },
          body: 'forced failure',
        });
        return;
      }
      await route.continue();
    });

    try {
      await openAlbumUpload(page);
      const card = await prepareAlbum(page, { title });
      await card.locator('.admin-form-action-button-upload').click();
      await expect(card.getByTestId('album-upload-error')).toBeVisible();
      await expect(card.locator('.admin-form-action-button-upload')).toHaveText('Upload');

      await page.unroute(/emulatorMediaSink/);
      await page.goto('/admin/audio');
      await openMediaForm(page, 'audio');
      const resume = page.getByRole('button', { name: 'Resume upload' });
      await expect(resume).toBeVisible();
      await resume.click();

      await expect(page.getByTestId('album-upload-success')).toContainText(
        `Saved album "${title}".`,
      );
      album = await waitForAlbum(folder);
      expect(album.listing?.length).toBe(2);
      expect(album.storage?.trackKeys).toEqual([
        keys.track('01-fixture.mp3'),
        keys.track('02-fixture.mp3'),
      ]);

      for (const id of album.listing as string[]) {
        const track = await readDb<MediaRecord>(`media/${id}`);
        expect(track?.storage?.albumId).toBe(album.id);
        expect(await sinkHead(track?.storage?.key as string)).not.toBeNull();
      }
    } finally {
      await page.unroute(/emulatorMediaSink/);
      await cleanupAlbumFolder(folder);
    }
  });

  test('video resume after reload saves the typed metadata', async ({ page }) => {
    const stamp = Date.now();
    const storageName = `e2e-resume-video-${stamp}`;
    const title = `E2E Resume Video ${stamp}`;
    const key = `Video/${storageName}.mp4`;
    const iconKey = `Video/Icons/${storageName}.jpg`;
    let created: MediaRecord | null = null;
    let batchId: string | null = null;

    // Let both PUTs land, then fail the finalize response once. The reload has
    // complete objects and only needs the persisted metadata to finish.
    await page.route(/finalizeMediaUpload/, async (route) => {
      await route.fulfill({
        status: 500,
        headers: {
          'access-control-allow-origin': 'http://localhost:5000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ error: { status: 'INTERNAL', message: 'forced failure' } }),
      });
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/video');
      await openMediaForm(page, 'video');
      const form = await prepareVideo(page);
      await form.locator('input[name="videoTitle"]').fill(title);
      await form.locator('input[name="videoDate"]').fill('2026');
      await form.locator('input[name="videoStorageName"]').fill(storageName);
      await form.locator('.admin-form-action-button-upload').click();

      await expect(page.getByTestId('video-upload-error')).toContainText('record could not be saved');
      await expect(page.getByTestId('video-finalize-reason')).toContainText('forced failure');
      await expect.poll(async () => (await readBatchForAsset(key))?.id ?? null).not.toBeNull();
      batchId = (await readBatchForAsset(key))?.id ?? null;
      expect((await sinkHead(key))?.size).toBeGreaterThan(0);
      expect((await sinkHead(iconKey))?.size).toBeGreaterThan(0);

      await page.reload();
      await page.unroute(/finalizeMediaUpload/);
      await openMediaForm(page, 'video');
      const resume = page.getByRole('button', { name: 'Resume upload' });
      await expect(resume).toBeVisible();
      await resume.click();

      await expect(page.getByTestId('video-upload-success')).toContainText(
        `Saved "${title}".`,
      );
      created = await waitForRecordByKey(storageName);
      expect(created.title).toBe(title);
      expect(created.date).toBe('2026');
    } finally {
      await page.unroute(/finalizeMediaUpload/);
      await cleanupRecord(created?.id, batchId);
    }
  });

  test('album resume after reload asks for a missing track and finishes after reselect', async ({
    page,
  }) => {
    const title = `E2E Album resume missing ${Date.now()}`;
    const folder = albumFolderFor(title);
    const keys = albumKeys(folder);
    const missingKey = keys.track('02-fixture.mp3');
    let batchId: string | null = null;

    // Abort before the sink sees the bytes, so the asset is genuinely missing.
    await page.route(/emulatorMediaSink/, async (route, request) => {
      if (
        request.method() !== 'PUT' ||
        new URL(request.url()).searchParams.get('key') !== missingKey
      ) {
        await route.continue();
        return;
      }
      await route.abort('failed');
    });

    try {
      await openAlbumUpload(page);
      const card = await prepareAlbum(page, { title });
      await card.locator('.admin-form-action-button-upload').click();
      await expect(card.getByTestId('album-upload-error')).toBeVisible();
      await expect(card.locator('.admin-form-action-button-upload')).toHaveText('Upload');

      await expect
        .poll(async () => (await readBatchForAsset(missingKey))?.id ?? null)
        .not.toBeNull();
      batchId = (await readBatchForAsset(missingKey))?.id ?? null;
      expect(await sinkHead(missingKey)).toBeNull();

      await page.unroute(/emulatorMediaSink/);
      await page.reload();
      await openMediaForm(page, 'audio');

      const resume = page.getByRole('button', { name: 'Resume upload' });
      await expect(resume).toBeVisible();
      await resume.click();
      await expect(card.getByTestId('album-upload-error')).toContainText(
        'Some album files are missing. Select the tracks again, then choose Resume upload.',
      );

      await card.getByTestId('album-tracks-input').setInputFiles(ALBUM_TRACKS.map(fixturePath));
      await expect(card.locator('.album-track-row')).toHaveCount(2);
      await resume.click();

      await expect(page.getByTestId('album-upload-success')).toContainText(
        `Saved album "${title}".`,
      );
      const album = await waitForAlbum(folder);
      expect(album.listing?.length).toBe(2);
      expect(album.storage?.trackKeys).toEqual([
        keys.track('01-fixture.mp3'),
        keys.track('02-fixture.mp3'),
      ]);
      expect(await batchesForFolder(folder)).toEqual([batchId]);
      for (const id of album.listing as string[]) {
        const track = await readDb<MediaRecord>(`media/${id}`);
        expect(await sinkHead(track?.storage?.key as string)).not.toBeNull();
      }
    } finally {
      await page.unroute(/emulatorMediaSink/);
      await cleanupAlbumFolder(folder);
    }
  });

  test('album upload passes through the orphan-object message', async ({ page }) => {
    const title = `E2E Album orphan ${Date.now()}`;
    const folder = albumFolderFor(title);
    const coverKey = albumKeys(folder).cover;

    await sinkPut(coverKey, Buffer.from('orphan-cover'), { contentType: 'image/jpeg' });

    try {
      await openAlbumUpload(page);
      const card = await prepareAlbum(page, { title });
      await card.locator('.admin-form-action-button-upload').click();

      await expect(card.getByTestId('album-upload-error')).toHaveText(
        `An orphan file named "${coverKey}" exists. Choose a different name; the storage sweep will remove it later.`,
      );
      expect(await findAlbumByFolder(folder)).toBeNull();
      expect(await batchesForFolder(folder)).toEqual([]);
    } finally {
      await fetch(sinkUrl(coverKey), { method: 'DELETE' });
      await cleanupAlbumFolder(folder);
    }
  });

  test('album upload controls expose labels and live regions', async ({ page }) => {
    await openAlbumUpload(page);
    const card = albumCard(page);

    await expect(card.getByLabel('Folder name')).toBeVisible();
    await expect(card.getByLabel('Album tracks')).toBeVisible();
    await expect(card.getByLabel('Choose cover image')).toBeVisible();

    await openAdvanced(card);
    await expect(card.getByRole('switch', { name: 'Use my own zip' })).toBeVisible();

    await card.getByRole('switch', { name: 'Use my own zip' }).click();
    await expect(card.getByLabel('Zip file')).toBeVisible();

    const progress = card.getByTestId('album-upload-progress');
    await expect(progress).toHaveAttribute('role', 'status');

    await card.locator('.admin-form-action-button-upload').click();
    const error = card.getByTestId('album-upload-error');
    await expect(error).toBeVisible();
    await expect(error).toHaveAttribute('role', 'alert');
  });

  test('admin media forms keep a shared action row', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/video');
    await openMediaForm(page, 'video');

    const videoCard = page.locator('app-admin-media-upload-video');
    await expect(videoCard).toBeVisible({ timeout: 20000 });
    await expect(videoCard.locator('.w-100')).toHaveCount(0);

    const videoActions = videoCard.locator('.admin-form-actions');
    await expect(videoActions).toHaveCSS('justify-content', 'flex-end');
    await expect(videoActions.getByRole('button', { name: 'Clear' })).toHaveCSS('height', '36px');

    await closeMediaForm(page);
    await page.goto('/admin/audio');
    await openMediaForm(page, 'audio');
    const audioCard = page.locator('app-admin-media-upload-audio-album');
    await expect(audioCard).toBeVisible();
    const audioActions = audioCard.locator('.admin-form-actions');
    await expect(audioActions).toHaveCSS('justify-content', 'flex-end');
    await expect(audioActions.getByRole('button', { name: 'Clear' })).toHaveCSS('height', '36px');
  });

  test('video S3 path box uses the 8px info-panel radius', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/video');
    await openMediaForm(page, 'video');
    const form = page.locator('app-admin-media-upload-video .admin-media-upload-upload-form');
    await openAdvanced(form);
    const preview = page.getByTestId('video-path-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toHaveCSS('border-radius', '8px');
  });
});
