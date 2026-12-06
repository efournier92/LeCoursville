import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { deleteDb, readDb } from '../helpers/admin-db';
import { expectNoHorizontalOverflow } from '../helpers/overflow';
import { expectInputFontSize, expectMinTouchTarget } from '../helpers/touch';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test.describe('photos', () => {
  test('top bars do not overflow horizontally at 900px and 768px', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    try {
      for (const width of [900, 768]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/photos');
        await expectNoHorizontalOverflow(page.locator('app-page-toolbar .page-toolbar'));
        await expectNoHorizontalOverflow(page.locator('mat-toolbar'));
      }
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('albums grid renders the 2 seeded album titles', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/photos');
    await expect(page.getByText('E2E Album One')).toBeVisible();
    await expect(page.getByText('E2E Album Two')).toBeVisible();
  });

  test('albums: Default sort leads the menu and session sorts reset on reload', async ({ page }) => {
    const curated = ['E2E Album One', 'E2E Album Two', 'E2E Delete Album', 'E2E Empty Album'];
    await login(page, 'admin');
    await page.goto('/photos');

    await expect(page.getByLabel('Sort albums')).toContainText('Default');

    const titles = page.locator('.album-tile-title');
    await expect(titles).toHaveCount(4);
    await expect(titles).toHaveText(curated);

    await page.getByLabel('Sort albums').click();
    await expect(page.getByRole('menuitem')).toHaveCount(4);
    for (const label of ['Default', 'Latest', 'Title A–Z', 'Title Z–A']) {
      await expect(page.getByRole('menuitem', { name: label })).toBeVisible();
    }
    await page.getByRole('menuitem', { name: 'Title Z–A' }).click();
    await expect(titles.first()).toHaveText('E2E Empty Album');

    await page.reload();
    await expect(titles).toHaveText(curated);
    await expect(page.getByLabel('Sort albums')).toContainText('Default');
  });

  test('albums page resolves without ever showing the empty state', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/photos');
    // The skeleton is transient (it clears 500ms after the first RTDB
    // emission), so the deterministic assertions are the invariant ones:
    // real content arrives and the empty state never renders for it.
    await expect(page.locator('[data-testid="albums-skeleton"], .album-tile').first()).toBeAttached();
    await expect(page.getByText('No Albums Yet.')).toHaveCount(0);
    await expect(page.getByText('E2E Album One')).toBeVisible();
    await expect(page.getByTestId('albums-skeleton')).toHaveCount(0);
  });

  test('album search with no matches shows a full-width no-results message', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/photos');
    await expect(page.getByText('E2E Album One')).toBeVisible();
    await page.getByLabel('Filter').fill('zzz-no-match');
    const message = page.locator('.no-results-message');
    await expect(message).toBeVisible();
    // The message spans the whole grid row, not one 180px cell.
    const [messageBox, gridBox] = await Promise.all([
      message.boundingBox(),
      page.locator('.album-grid').boundingBox(),
    ]);
    expect(messageBox!.width).toBeGreaterThan(gridBox!.width * 0.9);
  });

  test('photos toolbar is a Filter field with no album count and no search icon', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/photos');
    await expect(page.getByText('E2E Album One')).toBeVisible();
    const toolbar = page.locator('.page-toolbar');
    await expect(toolbar.locator('.gallery-count')).toHaveCount(0);
    await expect(toolbar).not.toContainText(/\d+ albums?/);
    await expect(toolbar.locator('mat-icon', { hasText: 'search' })).toHaveCount(0);
    await expect(toolbar.getByLabel('Filter')).toBeVisible();
  });

  test('album detail Filter narrows the photo grid and clears', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/photos/album-1');
    await expect(page.locator('.photo-tile')).toHaveCount(2);
    await page.getByLabel('Filter').fill('photo 1-1');
    await expect(page.locator('.photo-tile')).toHaveCount(1);
    await page.getByRole('button', { name: 'Clear filter' }).click();
    await expect(page.locator('.photo-tile')).toHaveCount(2);
  });

  test('album detail renders the seeded photos from the storage emulator', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/photos/album-1');
    await expect(page.getByText('E2E Album One').first()).toBeVisible();
    const imgs = page.locator('.photo-tile img');
    await expect(imgs).toHaveCount(2);
    // Images can still be decoding when they become visible; poll the decoded
    // width instead of sampling once.
    await expect
      .poll(async () =>
        (await imgs.evaluateAll((els) => els.map((e) => (e as HTMLImageElement).naturalWidth))).every(
          (w) => w > 0,
        ),
      )
      .toBe(true);
  });

  test('empty album shows a page-level centered empty state', async ({ page }) => {
    await login(page, 'admin');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/photos/album-4');
    const message = page.locator('.no-results-message');
    await expect(message).toBeVisible();
    const [messageBox, pageBox] = await Promise.all([
      message.boundingBox(),
      page.locator('.page-content').boundingBox(),
    ]);
    expect(messageBox!.width).toBeGreaterThanOrEqual(400);
    const messageCenter = messageBox!.x + messageBox!.width / 2;
    const pageCenter = pageBox!.x + pageBox!.width / 2;
    expect(Math.abs(messageCenter - pageCenter)).toBeLessThanOrEqual(2);
  });

  test('photo lightbox paints an opaque backdrop across the whole viewport', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/photos/album-1');
    await page.locator('.photo-tile').first().click();
    const pswp = page.locator('.pswp');
    await expect(pswp).toBeVisible();

    // The backdrop must reach every edge with full opacity; a translucent or
    // short backdrop leaves the page footer bleeding through at the bottom.
    await expect
      .poll(() =>
        pswp.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const bg = el.querySelector('.pswp__bg');
          return {
            covers:
              Math.abs(rect.top) < 1 &&
              Math.abs(rect.bottom - window.innerHeight) < 1 &&
              Math.abs(rect.height - window.innerHeight) < 1,
            bgOpacity: bg ? Number(getComputedStyle(bg).opacity) : 0,
          };
        }),
      )
      .toEqual({ covers: true, bgOpacity: 1 });
  });

  test('slideshow renders and next/prev advance the image', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/photos/album-1/slideshow');
    await expect(page.locator('.slideshow-image')).toBeVisible();
    const counter = page.locator('.slideshow-counter');
    await expect(counter).toContainText('/2');
    await page.locator('button[matTooltip="Next"]').click();
    await expect(counter).toContainText('2/2');
    await page.locator('button[matTooltip="Previous"]').click();
    await expect(counter).toContainText('1/2');
  });

  test('slideshow starts on the whole photo and keeps the Ken Burns crop small', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/photos/album-1/slideshow');
    const image = page.locator('.slideshow-image');
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);

    const fit = await image.evaluate((el) => {
      const img = el as HTMLImageElement;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const scale = Math.min(vw / img.naturalWidth, vh / img.naturalHeight);
      return {
        objectFit: getComputedStyle(img).objectFit,
        renderedWidth: img.naturalWidth * scale,
        renderedHeight: img.naturalHeight * scale,
        vw,
        vh,
      };
    });
    expect(fit.objectFit).toBe('contain');
    expect(fit.renderedWidth).toBeLessThanOrEqual(fit.vw + 0.5);
    expect(fit.renderedHeight).toBeLessThanOrEqual(fit.vh + 0.5);

    await expect
      .poll(() => image.evaluate((el) => el.getAnimations().length))
      .toBeGreaterThan(0);

    const geometry = await image.evaluate((el) => {
      const anim = el.getAnimations()[0];
      if (!anim) return null;
      anim.pause();
      anim.currentTime = 0;
      const start = new DOMMatrixReadOnly(getComputedStyle(el).transform);
      const duration = Number((anim.effect as KeyframeEffect).getTiming().duration);
      anim.currentTime = duration;
      const end = new DOMMatrixReadOnly(getComputedStyle(el).transform);
      return {
        startScale: start.a,
        endScale: end.a,
        translateX: Math.abs(end.e),
        translateY: Math.abs(end.f),
        vw: window.innerWidth,
        vh: window.innerHeight,
      };
    });
    if (!geometry) throw new Error('slideshow animation disappeared');

    expect(geometry.startScale).toBeCloseTo(1, 2);
    expect(geometry.endScale).toBeGreaterThan(1.01);
    expect(geometry.endScale).toBeLessThanOrEqual(1.07);
    expect(geometry.translateX).toBeLessThanOrEqual(geometry.vw * 0.02);
    expect(geometry.translateY).toBeLessThanOrEqual(geometry.vh * 0.02);
  });

  test('public slideshow renders for a signed-out viewer', async ({ page }) => {
    await page.goto('/photos/album-1/slideshow');
    await expect(page.locator('.slideshow-image')).toBeVisible();
    await expect(page.locator('.slideshow-counter')).toContainText('/2');
    const image = page.locator('.slideshow-image');
    await expect
      .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  });

  test('share copies the public slideshow URL', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __copied: string }).__copied = '';
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (text: string) => {
            (window as unknown as { __copied: string }).__copied = text;
            return Promise.resolve();
          },
        },
      });
    });
    await login(page, 'admin');
    await page.goto('/photos/album-1/slideshow');
    await expect(page.locator('.slideshow-image')).toBeVisible();
    await page.getByTestId('slideshow-share').click();
    const baseURL = test.info().project.use.baseURL as string;
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __copied: string }).__copied))
      .toBe(`${baseURL}/photos/album-1/slideshow`);
    await expect(page.getByTestId('slideshow-share-copied')).toBeVisible();
  });

  test('slideshow fullscreen hides chrome until mouse move and exit restores it', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/photos/album-1/slideshow');
    await expect(page.locator('.slideshow-image')).toBeVisible();
    const controls = page.locator('.slideshow-controls');
    const counter = page.locator('.slideshow-counter');
    const fullscreenButton = page.locator('button[matTooltip="Fullscreen"]');

    // Where the Fullscreen API is absent the control degrades away and the
    // normal in-page chrome stays; where it exists the control must enter.
    const apiSupported = await page.evaluate(
      () => typeof document.documentElement.requestFullscreen === 'function',
    );
    if (!apiSupported) {
      await expect(fullscreenButton).toHaveCount(0);
      await expect(controls).toBeVisible();
      await page.locator('button[matTooltip="Next"]').click();
      await expect(counter).toContainText('2/2');
      return;
    }

    await expect(fullscreenButton).toBeVisible();
    await fullscreenButton.click();
    await expect
      .poll(() => page.evaluate(() => !!document.fullscreenElement), { timeout: 5000 })
      .toBe(true);
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement?.classList.contains('slideshow-stage') ?? false))
      .toBe(true);

    // Pristine photo: chrome is hidden in fullscreen until the mouse moves.
    await expect(controls).toBeHidden();
    await page.mouse.move(400, 300);
    await expect(controls).toBeVisible();

    // Skip to the next photo while chrome is showing.
    await page.locator('button[matTooltip="Next"]').click();
    await expect(counter).toContainText('2/2');

    // Exit via the control: fullscreen clears and normal chrome returns.
    await page.mouse.move(410, 310);
    await expect(controls).toBeVisible();
    await page.locator('button[matTooltip="Exit fullscreen"]').click();
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
    await expect(controls).toBeVisible();
    await expect(fullscreenButton).toBeVisible();
  });

  test('upload photo: admin uploads a folder with one PNG and the album appears', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/photo-albums');
    // webkitdirectory inputs need a real directory path.
    const dir = mkdtempSync(join(tmpdir(), 'e2e-upload-'));
    const pngBase64 = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 600;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#b3261e';
      ctx.fillRect(0, 0, 800, 600);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    writeFileSync(join(dir, 'photo-e2e.png'), Buffer.from(pngBase64, 'base64'));
    const albumTitle = 'E2E Upload Album';
    try {
      await page.locator('input[webkitdirectory]').setInputFiles(dir);
      await expect(page.locator('.upload-dialog-summary')).toContainText('Detected 1');
      await expect(page.locator('.upload-dialog-summary')).toContainText('in the chosen directory');
      await page.getByLabel('Album title').fill(albumTitle);
      await page.getByRole('button', { name: 'Start Upload' }).click();
      // Upload completes through the real SDK to the storage emulator.
      await expect(page.getByText(albumTitle).first()).toBeVisible({ timeout: 30000 });

      let photoId = '';
      let thumbUrl = '';
      await expect
        .poll(async () => {
          const albums = (await readDb<Record<string, any>>('photoAlbums')) ?? {};
          const entry = Object.entries(albums).find(([, a]) => a?.title === albumTitle);
          if (!entry) {
            return false;
          }
          const albumId = entry[0];
          const photos = (await readDb<Record<string, any>>('photos')) ?? {};
          const photo = Object.values(photos).find((p: any) => p?.albumId === albumId) as any;
          if (!photo?.thumbUrl) {
            return false;
          }
          photoId = photo.id;
          thumbUrl = photo.thumbUrl;
          return true;
        }, { timeout: 30000 })
        .toBe(true);
      expect(thumbUrl).toBeTruthy();
      const photos = (await readDb<Record<string, any>>('photos')) ?? {};
      const record = Object.values(photos).find((p: any) => p?.id === photoId) as any;
      expect(record.thumbPath).toBe(`photos/thumbs/${photoId}.jpg`);

      await page.getByText(albumTitle).first().click();
      const cardImg = page.locator('.admin-photo-card img').first();
      await expect(cardImg).toHaveAttribute('src', thumbUrl);

      const dims = await page.evaluate(async (url) => {
        const img = new Image();
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = url;
        });
        return { width: img.naturalWidth, height: img.naturalHeight };
      }, thumbUrl);
      expect(dims).toEqual({ width: 480, height: 360 });

      await page.getByRole('button', { name: 'Back to albums' }).click();
      // The cover is assigned after all uploads finish, so poll the card.
      const cover = page.locator('.admin-album-card', { hasText: albumTitle }).first().locator('.album-cover img');
      await expect(cover).toHaveAttribute('src', thumbUrl, { timeout: 30000 });
    } finally {
      const albums = (await readDb<Record<string, any>>('photoAlbums')) ?? {};
      const entry = Object.entries(albums).find(([, a]) => a?.title === albumTitle);
      if (entry) {
        const albumId = entry[0];
        const photos = (await readDb<Record<string, any>>('photos')) ?? {};
        for (const [id, photo] of Object.entries(photos)) {
          if ((photo as any)?.albumId === albumId) {
            await deleteDb(`photos/${id}`);
          }
        }
        await deleteDb(`photoAlbums/${albumId}`);
      }
    }
  });
});

test.describe('control standard geometry (gallery)', () => {
  test('gallery filter field is a 44px control and the slideshow button is a 44px pill', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/photos');
    const filter = page.locator('.photos-filter-field .mat-mdc-text-field-wrapper').first();
    await expect(filter).toBeVisible();
    const filterHeight = await filter.evaluate((el) => getComputedStyle(el).height);
    expect(filterHeight).toBe('44px');

    await page.goto('/photos/album-1');
    const slideshow = page.locator('.gallery-slideshow-btn');
    await expect(slideshow).toBeVisible();
    const btnStyle = await slideshow.evaluate((el) => {
      const s = getComputedStyle(el);
      return { height: s.height, radius: s.borderRadius };
    });
    expect(btnStyle.height).toBe('44px');
    expect(btnStyle.radius).toBe('999px');
    await expect(slideshow.locator('mat-icon')).toHaveText('photo_library');
  });
});

test.describe('mobile touch targets', () => {
  test('gallery filter clears 24px and 16px text on albums and album detail', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'user');
    await page.goto('/photos');
    await expect(page.locator('.album-grid')).toBeVisible();
    await expectMinTouchTarget(page, '.photos-filter-field .mat-mdc-text-field-wrapper');
    await expectInputFontSize(page, '.photos-filter-field input', 16);

    await page.goto('/photos/album-1');
    await expect(page.locator('.photos-filter-field input')).toBeVisible();
    await expectMinTouchTarget(page, '.photos-filter-field .mat-mdc-text-field-wrapper');
    await expectInputFontSize(page, '.photos-filter-field input', 16);
  });

  test('toolbar tools stay inside the bar at 320px', async ({ page }) => {
    // WebKit stretched the column flex slot to its max-content width, so the
    // search field pushed the whole toolbar 28px past the viewport.
    await page.setViewportSize({ width: 320, height: 568 });
    await login(page, 'user');
    await page.goto('/photos');
    await expect(page.locator('.album-grid')).toBeVisible();
    await expectNoHorizontalOverflow(page.locator('.page-toolbar'));
    await expectNoHorizontalOverflow(page.locator('.app-container'));
  });
});

test.describe('mobile convergence', () => {
  test('album grid uses exactly two columns at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'user');
    await page.goto('/photos');
    const grid = page.locator('.album-grid:not([data-testid="albums-skeleton"])');
    await expect(grid).toBeVisible();
    const columns = await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns);
    const tracks = columns.split(/\s+/).filter((part) => part.length > 0);
    expect(tracks).toHaveLength(2);
  });

  test('album grid grows to three columns at 1200 and four at 1560', async ({ page }) => {
    await login(page, 'user');
    const grid = page.locator('.album-grid:not([data-testid="albums-skeleton"])');
    for (const [width, expected] of [[1600, 4], [1280, 3], [1024, 2]] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/photos');
      await expect(grid).toBeVisible();
      const columns = await grid.evaluate(
        (el) => getComputedStyle(el).gridTemplateColumns.split(/\s+/).filter(Boolean).length,
      );
      expect(columns).toBe(expected);
    }
  });

  test('album detail caps at four columns on desktop and narrows to three at 768 and two at 320', async ({ page }) => {
    await login(page, 'user');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/photos/album-1');
    const grid = page.locator('.photo-grid');
    await expect(grid).toBeVisible();
    const desktop = await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns);
    expect(desktop.split(/\s+/).filter(Boolean)).toHaveLength(4);

    await page.setViewportSize({ width: 768, height: 1024 });
    const wide = await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns);
    expect(wide.split(/\s+/).filter(Boolean)).toHaveLength(3);

    await page.setViewportSize({ width: 320, height: 568 });
    const narrow = await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns);
    expect(narrow.split(/\s+/).filter(Boolean)).toHaveLength(2);
  });
});
