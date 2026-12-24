import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { deleteDb, readDb, writeDb } from '../helpers/admin-db';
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
    const photo11 = (await readDb<Record<string, any>>('photos/photo-1-1'))!;
    await login(page, 'admin');
    await page.goto('/photos');
    await expect(page.getByText('E2E Album One')).toBeVisible();
    await expect(page.getByText('E2E Album Two')).toBeVisible();
    // The album cover resolves through the seeded cover photo's thumbnail object.
    await expect(
      page.locator('.album-tile', { hasText: 'E2E Album One' }).locator('img'),
    ).toHaveAttribute('src', photo11.thumbUrl);
  });

  test('albums: Default sort leads the menu and session sorts reset on reload', async ({ page }) => {
    const curated = ['E2E Album One', 'E2E Album Two', 'E2E Delete Album', 'E2E Empty Album', 'E2E Draft Album'];
    await login(page, 'admin');
    await page.goto('/photos');

    await expect(page.getByLabel('Sort albums')).toContainText('Default');

    const titles = page.locator('.album-tile-title');
    await expect(titles).toHaveCount(5);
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
    await page.getByLabel('Search').fill('zzz-no-match');
    const message = page.locator('.no-results-message');
    await expect(message).toBeVisible();
    // The message spans the whole grid row, not one 180px cell.
    const [messageBox, gridBox] = await Promise.all([
      message.boundingBox(),
      page.locator('.album-grid').boundingBox(),
    ]);
    expect(messageBox!.width).toBeGreaterThan(gridBox!.width * 0.9);
  });

  test('photos toolbar is a Search field with no album count and no search icon', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/photos');
    await expect(page.getByText('E2E Album One')).toBeVisible();
    const toolbar = page.locator('.page-toolbar');
    await expect(toolbar.locator('.gallery-count')).toHaveCount(0);
    await expect(toolbar).not.toContainText(/\d+ albums?/);
    await expect(toolbar.locator('mat-icon', { hasText: 'search' })).toHaveCount(0);
    await expect(toolbar.getByLabel('Search')).toBeVisible();
  });

  test('album detail Search narrows the photo grid and clears', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/photos/album-1');
    await expect(page.locator('.photo-tile')).toHaveCount(2);
    await page.getByLabel('Search').fill('photo 1-1');
    await expect(page.locator('.photo-tile')).toHaveCount(1);
    await page.getByRole('button', { name: 'Clear filter' }).click();
    await expect(page.locator('.photo-tile')).toHaveCount(2);
  });

  test('album detail renders the seeded photos from the storage emulator', async ({ page }) => {
    const photo11 = (await readDb<Record<string, any>>('photos/photo-1-1'))!;
    const photo12 = (await readDb<Record<string, any>>('photos/photo-1-2'))!;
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
    // Member tiles select the real seeded thumbnail object, not the full-size PNG.
    await expect(imgs.nth(0)).toHaveAttribute('src', photo11.thumbUrl);
    await expect(imgs.nth(1)).toHaveAttribute('src', photo12.thumbUrl);
    await expect(imgs.nth(0)).not.toHaveAttribute('src', photo11.url);
    await expect(imgs.nth(1)).not.toHaveAttribute('src', photo12.url);
    await expect(page.locator('.photo-tile').first()).toContainText('E2E photo 1-1');
    await expect(page.locator('.photo-tile').nth(1)).toContainText('E2E photo 1-2');
  });

  test('admin photos toolbar hosts the filter, album count, and album actions', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/photos');
    await expect(page.locator('.admin-album-grid')).toBeVisible();
    const toolbar = page.locator('.page-toolbar');
    await expect(toolbar.getByTestId('admin-photos-search')).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Upload Folder' })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'New Photo Album' })).toBeVisible();
    await expect(toolbar.locator('.page-toolbar-meta')).toHaveText(/\d+ albums?/);
    await expect(page.locator('.upload-drop-zone')).toHaveCount(0);

    await toolbar.getByTestId('admin-photos-search').fill('zzz-no-match');
    await expect(page.locator('.no-results-message')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filter' }).click();
    await expect(page.locator('.admin-album-card').first()).toBeVisible();
  });

  test('admin drag reorders the album and the member grid follows', async ({ page }) => {
    await login(page, 'admin');
    // A tall single column keeps both CDK cards on-screen and the drop deterministic.
    await page.setViewportSize({ width: 500, height: 2200 });
    const photo11 = (await readDb<Record<string, any>>('photos/photo-1-1'))!;
    const photo12 = (await readDb<Record<string, any>>('photos/photo-1-2'))!;
    const src11 = photo11.thumbUrl || photo11.url;
    const src12 = photo12.thumbUrl || photo12.url;
    try {
      await page.goto('/admin/photos');
      await page.locator('.admin-album-card', { hasText: 'E2E Album One' }).click();
      const cards = page.locator('.admin-photo-card');
      await expect(cards).toHaveCount(2);
      const cardImgs = page.locator('.admin-photo-card img');
      await expect(cardImgs.nth(0)).toHaveAttribute('src', src11);
      await expect(cardImgs.nth(1)).toHaveAttribute('src', src12);

      // Locked by default: cards are clickable edit targets, no grips, no in-card actions.
      await expect(page.getByTestId('arrange-photos')).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('.arrange-grip')).toHaveCount(0);
      await expect(cards.first()).toHaveAttribute('role', 'button');
      await expect(cards.first()).toHaveAttribute('aria-label', /^Edit /);
      await expect(page.locator('.photo-actions, .photo-action')).toHaveCount(0);

      await page.getByTestId('arrange-photos').click();
      await expect(page.getByTestId('arrange-photos')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.admin-photo-grid.arrange-mode')).toBeVisible();
      await expect(page.locator('.arrange-grip')).toHaveCount(2);
      await expect(page.locator('.arrange-bar')).toBeVisible();
      await expect(cards.first()).toHaveAttribute('role', 'listitem');
      await expect(cards.first()).toHaveAttribute('aria-label', /^Reorder /);
      await expect(page.locator('.photo-actions, .photo-action')).toHaveCount(0);

      // Clicking a card while arranging is a reorder gesture, never an edit.
      await cards.nth(0).click();
      await expect(page.getByRole('dialog').filter({ hasText: 'Edit Photo' })).toHaveCount(0);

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
      await expect(page.locator('.admin-photo-card').first()).toHaveClass(/cdk-drag-placeholder/);
      await page.mouse.up();

      await expect.poll(() => readDb('photos/photo-1-2/sortOrder')).toBe(0);
      await expect.poll(() => readDb('photos/photo-1-1/sortOrder')).toBe(1);
      await expect(cardImgs.nth(0)).toHaveAttribute('src', src12);

      // Done drops the grips and restores clickable edit cards.
      await page.getByTestId('arrange-photos').click();
      await expect(page.locator('.arrange-grip')).toHaveCount(0);
      await expect(cards.first()).toHaveAttribute('role', 'button');
      await expect(page.locator('.photo-actions, .photo-action')).toHaveCount(0);

      await page.goto('/photos/album-1');
      await expect(page.locator('.photo-tile').first()).toContainText('E2E photo 1-2');
    } finally {
      await writeDb('photos/photo-1-1/sortOrder', 0);
      await writeDb('photos/photo-1-2/sortOrder', 1);
    }
  });

  test('photo rearrange supports keyboard moves and restores actions', async ({ page }) => {
    await login(page, 'admin');
    await page.setViewportSize({ width: 500, height: 2200 });
    const photo12 = (await readDb<Record<string, any>>('photos/photo-1-2'))!;
    const src12 = photo12.thumbUrl || photo12.url;
    try {
      await page.goto('/admin/photos');
      await page.locator('.admin-album-card', { hasText: 'E2E Album One' }).click();
      const cards = page.locator('.admin-photo-card');
      await expect(cards).toHaveCount(2);

      await page.getByTestId('arrange-photos').click();
      await expect(page.getByTestId('arrange-photos')).toHaveAttribute('aria-pressed', 'true');

      await cards.nth(1).focus();
      await page.keyboard.press('ArrowLeft');

      await expect.poll(() => readDb('photos/photo-1-2/sortOrder')).toBe(0);
      const liveRegion = page.locator('.visually-hidden[role="status"][aria-live="polite"]');
      await expect(liveRegion).toContainText('moved to position 1');
      await expect(page.locator('.admin-photo-card img').first()).toHaveAttribute('src', src12);

      await page.getByTestId('arrange-photos').click();
      await expect(page.getByTestId('arrange-photos')).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('.admin-photo-card').first()).toHaveAttribute('role', 'button');
      await expect(page.locator('.photo-actions, .photo-action')).toHaveCount(0);
      await expect(page.locator('.arrange-grip')).toHaveCount(0);
    } finally {
      await writeDb('photos/photo-1-1/sortOrder', 0);
      await writeDb('photos/photo-1-2/sortOrder', 1);
    }
  });

  test('admin photo grid is exactly 5 tracks wide at 1440px and the edit dialog fits', async ({ page }) => {
    await login(page, 'admin');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin/photos');
    await page.locator('.admin-album-card', { hasText: 'E2E Album One' }).click();
    const grid = page.locator('.admin-photo-grid');
    await expect(grid).toBeVisible();
    const tracks = await grid.evaluate((el) =>
      getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length,
    );
    expect(tracks).toBe(5);
    await expect(page.locator('.admin-photo-card .photo-actions, .admin-photo-card .photo-action')).toHaveCount(0);

    const checkDialogActions = async () => {
      const dialog = page.getByRole('dialog').filter({ hasText: 'Edit Photo' });
      await expect(dialog).toBeVisible();
      await expect(page.locator('.mat-mdc-dialog-surface')).toHaveCSS('transform', 'none');
      const actions = dialog.locator('.photo-dialog-actions');
      const overflows = await actions.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
      expect(overflows).toBe(false);
      const controls = await dialog
        .locator('.photo-dialog-action, .photo-dialog-actions-primary button')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
      expect(controls).toHaveLength(5);
      for (const height of controls) {
        expect(height).toBeGreaterThanOrEqual(43.5);
      }
      const tops = await dialog
        .locator('.photo-dialog-action, .photo-dialog-actions-primary button')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
      expect(tops).toHaveLength(5);
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toHaveCount(0);
    };

    await page.locator('.admin-photo-card').first().click();
    await checkDialogActions();

    await page.setViewportSize({ width: 1600, height: 900 });
    const wideTracks = await grid.evaluate(
      (el) => getComputedStyle(el).gridTemplateColumns.split(/\s+/).filter(Boolean).length,
    );
    expect(wideTracks).toBe(5);
    await page.locator('.admin-photo-card').first().click();
    await checkDialogActions();
  });

  test('photo edit dialog actions are 44px targets with no overlap or overflow at 390px', async ({ page }) => {
    await login(page, 'admin');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin/photos');
    await page.locator('.admin-album-card', { hasText: 'E2E Album One' }).click();
    const card = page.locator('.admin-photo-card').first();
    await expect(card).toHaveAttribute('role', 'button');
    await card.click();

    const dialog = page.getByRole('dialog').filter({ hasText: 'Edit Photo' });
    await expect(dialog).toBeVisible();
    await expect(page.locator('.mat-mdc-dialog-surface')).toHaveCSS('transform', 'none');
    // Cover, Download, Delete, Cancel, Save.
    const boxes = await dialog
      .locator('.photo-dialog-action, .photo-dialog-actions-primary button')
      .evaluateAll((els) =>
        els.map((el) => {
          const rect = el.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
        }),
      );
    expect(boxes).toHaveLength(5);
    for (const box of boxes) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const overlaps = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        expect(overlaps).toBe(false);
      }
    }
    const overflow = await dialog.locator('.photo-dialog-actions').evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    expect(overflow).toBe(false);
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

  test('lightbox opened before full images load keeps the photo natural aspect ratio', async ({ page }) => {
    const photo11 = (await readDb<Record<string, any>>('photos/photo-1-1'))!;
    await login(page, 'user');

    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    let heldRequests = 0;
    await page.route(
      (url) => url.href === photo11.url,
      async (route) => {
        heldRequests += 1;
        await hold;
        await route.continue();
      },
    );

    try {
      await page.goto('/photos/album-1', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('.photo-tile').first()).toBeVisible();
      await expect.poll(() => heldRequests).toBeGreaterThan(0);

      await page.locator('.photo-tile').first().click();
      release();

      const slideImage = page.locator('.pswp__item[aria-hidden="false"] .pswp__img:not(.pswp__img--placeholder)');
      await expect(slideImage).toBeVisible();
      await expect
        .poll(() => slideImage.evaluate((el) => (el as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
      await slideImage.evaluate((el) => (el as HTMLImageElement).decode());

      const ratios = await slideImage.evaluate((el) => {
        const img = el as HTMLImageElement;
        const rect = img.getBoundingClientRect();
        return {
          rendered: rect.width / rect.height,
          natural: img.naturalWidth / img.naturalHeight,
        };
      });
      expect(Math.abs(ratios.rendered - ratios.natural)).toBeLessThan(0.02);
    } finally {
      release();
    }
  });

  test('slideshow renders and next/prev advance the image', async ({ page }) => {
    const photo11 = (await readDb<Record<string, any>>('photos/photo-1-1'))!;
    await login(page, 'admin');
    await page.goto('/photos/album-1/slideshow');
    await expect(page.locator('.slideshow-image')).toBeVisible();
    // The slideshow always paints the full-resolution photo, never the thumbnail.
    await expect(page.locator('.slideshow-image')).toHaveAttribute('src', photo11.url);
    await expect(page.locator('.slideshow-image')).not.toHaveAttribute('src', photo11.thumbUrl);
    const counter = page.locator('.slideshow-counter');
    await expect(counter).toContainText('/2');
    await page.locator('button[matTooltip="Next"]').click();
    await expect(counter).toContainText('2/2');
    await page.locator('button[matTooltip="Previous"]').click();
    await expect(counter).toContainText('1/2');
  });

  test('slideshow defaults to order and the toggle shuffles then restores order', async ({ page }) => {
    const photo11 = (await readDb<Record<string, any>>('photos/photo-1-1'))!;
    const photo12 = (await readDb<Record<string, any>>('photos/photo-1-2'))!;
    await page.goto('/photos/album-1/slideshow?duration=15');
    const image = page.locator('.slideshow-image');
    const counter = page.locator('.slideshow-counter');
    const toggle = page.getByTestId('slideshow-order-toggle');
    await expect(image).toBeVisible();
    await page.locator('button[matTooltip="Play / Pause"]').click();

    await expect(counter).toContainText('1/2');
    await expect(image).toHaveAttribute('src', photo11.url);
    await page.locator('button[matTooltip="Next"]').click();
    await expect(counter).toContainText('2/2');
    await expect(image).toHaveAttribute('src', photo12.url);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle).toHaveAttribute('aria-label', 'Play in order');
    await expect(counter).toContainText('1/2');
    await page.locator('button[matTooltip="Next"]').click();
    await expect(counter).toContainText('2/2');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(toggle).toHaveAttribute('aria-label', 'Shuffle order');
    await expect(counter).toContainText('1/2');
    await expect(image).toHaveAttribute('src', photo11.url);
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

  test('signed-out slideshow refuses a non-public album', async ({ page }) => {
    await page.goto('/photos/album-5/slideshow');
    await expect(page.locator('.slideshow-image')).toHaveCount(0);
    await expect(page.locator('app-load-error')).toBeVisible();
  });

  test('approved member sees the non-public draft album', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/photos');
    await expect(page.getByText('E2E Draft Album')).toBeVisible();
    await page.goto('/photos/album-5');
    await expect(page.getByText('E2E photo 5-1')).toBeVisible();
  });

  test('approved member starts the slideshow on the non-public album', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/photos/album-5/slideshow');
    await expect(page.locator('.slideshow-image')).toBeVisible();
    await expect(page.locator('.slideshow-counter')).toContainText('1/1');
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
    await page.goto('/admin/photos');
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
      await page.getByRole('button', { name: 'Upload Folder' }).click();
      await expect(page.locator('mat-dialog-container')).toBeVisible();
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

  test('upload sorts files by natural filename and assigns sequential sortOrder', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/admin/photos');
    const dir = mkdtempSync(join(tmpdir(), 'e2e-upload-order-'));
    const makePng = (fill: string) =>
      page.evaluate((color) => {
        const canvas = document.createElement('canvas');
        canvas.width = 800;
        canvas.height = 600;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 800, 600);
        return canvas.toDataURL('image/png').split(',')[1];
      }, fill);
    writeFileSync(join(dir, 'b.png'), Buffer.from(await makePng('#b3261e'), 'base64'));
    writeFileSync(join(dir, 'a.png'), Buffer.from(await makePng('#1d4ed8'), 'base64'));
    const albumTitle = `E2E Upload Order ${Date.now()}`;
    let albumId = '';
    try {
      await page.getByRole('button', { name: 'Upload Folder' }).click();
      await expect(page.locator('mat-dialog-container')).toBeVisible();
      await page.locator('input[webkitdirectory]').setInputFiles(dir);
      await expect(page.locator('.upload-dialog-summary')).toContainText('Detected 2');
      await page.getByLabel('Album title').fill(albumTitle);
      await page.getByRole('button', { name: 'Start Upload' }).click();
      await expect(page.getByText(albumTitle).first()).toBeVisible({ timeout: 30000 });

      await expect
        .poll(async () => {
          const albums = (await readDb<Record<string, any>>('photoAlbums')) ?? {};
          const entry = Object.entries(albums).find(([, a]) => a?.title === albumTitle);
          if (!entry) {
            return 0;
          }
          albumId = entry[0];
          const photos = (await readDb<Record<string, any>>('photos')) ?? {};
          return Object.values(photos).filter((p: any) => p?.albumId === albumId && p?.thumbUrl).length;
        }, { timeout: 30000 })
        .toBe(2);

      const photos = (await readDb<Record<string, any>>('photos')) ?? {};
      const albumPhotos = Object.values(photos).filter((p: any) => p?.albumId === albumId) as any[];
      const a = albumPhotos.find((p) => p.fileName === 'a.png');
      const b = albumPhotos.find((p) => p.fileName === 'b.png');
      expect(a?.sortOrder).toBe(0);
      expect(b?.sortOrder).toBe(1);

      await page.getByText(albumTitle).first().click();
      await expect(page.locator('.admin-photo-card img').first()).toHaveAttribute('src', a.thumbUrl);
    } finally {
      if (albumId) {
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

    const slideshow = page.locator('.gallery-slideshow-btn');
    await expect(slideshow.locator('.gallery-slideshow-label')).toBeVisible();
    await expect(slideshow.locator('.gallery-slideshow-label')).toHaveText('Slideshow');
    await expect(slideshow).toHaveCSS('height', '44px');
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

  test('album grid grows to four columns at 1200', async ({ page }) => {
    await login(page, 'user');
    const grid = page.locator('.album-grid:not([data-testid="albums-skeleton"])');
    for (const [width, expected] of [[1600, 4], [1280, 4], [1024, 2]] as const) {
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
