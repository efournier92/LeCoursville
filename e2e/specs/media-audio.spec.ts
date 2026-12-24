import { test, expect, Page } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { deleteDb, writeDb } from '../helpers/admin-db';
import { filterAllowedErrors } from '../helpers/console';

function audioToggle(page: Page) {
  return page.locator('.audio-view-toggle');
}

async function showSongs(page: Page): Promise<void> {
  await audioToggle(page)
    .locator('mat-button-toggle', { hasText: 'Songs' })
    .click();
  await expect(page.getByTestId('audio-songs-table')).toBeVisible();
}

async function showAlbums(page: Page): Promise<void> {
  await audioToggle(page)
    .locator('mat-button-toggle', { hasText: 'Albums' })
    .click();
  await expect(page.locator('.media-list-item').first()).toBeVisible();
}

async function songTitles(page: Page) {
  return page.getByTestId('audio-song-title').allTextContents();
}

function songRow(page: Page, title: string) {
  return page
    .getByTestId('audio-song-row')
    .filter({ has: page.getByRole('button', { name: title, exact: true }) });
}

function audioPlayer(page: Page) {
  return page.getByTestId('audio-player');
}

function audioRecord(
  id: string,
  type: 'audio-album' | 'audio-track',
  overrides: Record<string, unknown>,
) {
  return {
    id,
    title: '',
    artist: 'E2E Artist',
    date: '2026',
    folderName: '',
    fileName: '',
    isSticky: false,
    isHidden: false,
    isPublic: false,
    listing: [],
    urls: {
      download: 'http://localhost:5000/assets/e2e-fixtures/fixture.wav',
      icon: '',
    },
    type,
    format: type === 'audio-album' ? 'collection/audio' : 'audio/mpeg',
    dateUpdated: new Date().toISOString(),
    ...overrides,
  };
}

async function writeMedia(records: Record<string, unknown>): Promise<void> {
  for (const [id, record] of Object.entries(records)) {
    await writeDb(`media/${id}`, record);
  }
}

async function deleteMedia(ids: string[]): Promise<void> {
  for (const id of ids) {
    await deleteDb(`media/${id}`);
    await deleteDb(`publicMedia/${id}`);
  }
}

test.describe('media audio songs view', () => {
  test('defaults to Albums and toggles to the seeded songs table', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/audio');

    const toggle = audioToggle(page);
    await expect(toggle).toBeVisible();
    await expect(
      page.locator('.media-list-item').filter({ hasText: 'E2E Audio' }),
    ).toBeVisible();
    await expect(page.getByTestId('audio-songs-table')).toHaveCount(0);
    await expect(page.locator('app-audio-songs')).toHaveCount(0);

    await showSongs(page);
    await expect(page.getByLabel('Filter')).toBeVisible();
    await expect(page.getByLabel('Search')).toHaveCount(0);
    await expect(page.locator('.media-list-item')).toHaveCount(0);
    await expect(page.getByTestId('audio-song-row')).toHaveCount(2);
    await expect(page.getByTestId('audio-song-title')).toHaveText([
      'E2E Track',
      'E2E Track Two',
    ]);
    await expect(page.getByTestId('audio-song-title').first()).toHaveText('E2E Track');
    await expect(page.getByTestId('audio-song-row').first().locator('.audio-song-year')).toHaveText(
      '2026',
    );
    await expect(page.getByTestId('audio-song-row').first().locator('.audio-song-album')).toHaveText(
      'E2E Audio',
    );

    await showAlbums(page);
    await expect(page.getByTestId('audio-songs-table')).toHaveCount(0);
    await expect(
      page.locator('.media-list-item').filter({ hasText: 'E2E Audio' }),
    ).toBeVisible();
  });

  test('album rail shares the Songs rail chrome and filters albums while the album is open', async ({
    page,
  }) => {
    const stamp = Date.now();
    const albums = {
      alpha: `e2e-rail-alpha-${stamp}`,
      beta: `e2e-rail-beta-${stamp}`,
      gamma: `e2e-rail-gamma-${stamp}`,
    };
    const records = {
      [albums.alpha]: audioRecord(albums.alpha, 'audio-album', {
        title: 'FilterAlbumAlpha',
        date: '1991',
        listing: [],
      }),
      [albums.beta]: audioRecord(albums.beta, 'audio-album', {
        title: 'FilterAlbumBeta',
        date: '1992',
        listing: [],
      }),
      [albums.gamma]: audioRecord(albums.gamma, 'audio-album', {
        title: 'FilterAlbumGamma',
        date: '1993',
        listing: [],
      }),
    };

    try {
      await writeMedia(records);
      await page.setViewportSize({ width: 1280, height: 900 });
      await login(page, 'admin');
      await page.goto('/media/audio');
      await showSongs(page);

      const songsCardStyle = await page.locator('.audio-songs-scroll').evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          backgroundColor: style.backgroundColor,
          borderTopWidth: style.borderTopWidth,
          borderTopLeftRadius: style.borderTopLeftRadius,
          boxShadow: style.boxShadow,
        };
      });

      await showAlbums(page);
      await page.locator('.media-list-item').filter({ hasText: 'E2E Audio' }).click();

      const rail = page.locator('.media-list-container.media-rail-filtered');
      await expect(rail.locator('app-media-filter-row')).toBeVisible();
      await expect(page.getByLabel('Filter', { exact: true })).toBeVisible();
      await expect(page.getByLabel('Filter', { exact: true })).toHaveCount(1);
      await expect(page.getByLabel('Search', { exact: true })).toHaveCount(0);
      await expect(page.getByTestId('audio-play-results')).toHaveCount(0);

      const albumCard = page.locator('app-media-list.media-rail-card');
      await expect(albumCard).toBeVisible();
      const albumCardStyle = await albumCard.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          backgroundColor: style.backgroundColor,
          borderTopWidth: style.borderTopWidth,
          borderTopLeftRadius: style.borderTopLeftRadius,
          boxShadow: style.boxShadow,
        };
      });
      expect(albumCardStyle).toEqual(songsCardStyle);

      const fieldBox = (await rail.locator('.media-list-filters-input').boundingBox())!;
      expect(Math.abs(fieldBox.height - 44)).toBeLessThanOrEqual(1);
      const filterRowBox = (await rail.locator('.media-filter-row').boundingBox())!;
      const albumCardBox = (await albumCard.boundingBox())!;
      expect(albumCardBox.y - (filterRowBox.y + filterRowBox.height)).toBeGreaterThanOrEqual(8);

      const input = rail.locator('input[name="media-explorer-filter"]');
      await input.focus();
      const label = rail.locator('.media-list-filters-input .mdc-floating-label');
      await expect(label).toHaveClass(/mdc-floating-label--float-above/);
      const labelGeometry = await page.evaluate(() => {
        const container = document.querySelector('.media-list-container')!;
        const labelEl = document.querySelector(
          '.media-list-container .media-list-filters-input .mdc-floating-label',
        )!;
        const labelRect = labelEl.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const style = getComputedStyle(labelEl);
        return {
          labelTop: labelRect.top,
          containerTop: containerRect.top,
          labelVisible:
            labelRect.width > 0 &&
            labelRect.height > 0 &&
            style.visibility !== 'hidden' &&
            style.opacity !== '0',
        };
      });
      expect(labelGeometry.labelVisible).toBe(true);
      expect(labelGeometry.labelTop).toBeGreaterThanOrEqual(labelGeometry.containerTop - 0.5);

      const albumRows = rail.locator('.media-list-item');
      await input.fill('FilterAlbumAlpha');
      await expect(albumRows).toHaveCount(1);
      await expect(albumRows.first()).toContainText('FilterAlbumAlpha');
      await expect(page.locator('.media-explorer-title')).toHaveText('E2E Audio');
      await expect(page.locator('.audio-player-container')).toBeVisible();

      await input.fill('FilterAlbumBeta');
      await expect(albumRows).toHaveCount(1);
      await expect(albumRows.first()).toContainText('FilterAlbumBeta');

      await input.fill('zzz-no-album');
      await expect(albumRows).toHaveCount(0);

      await input.fill('');
      await expect(albumRows).toHaveCount(4);

      await page.setViewportSize({ width: 390, height: 844 });
      const mobile = await page.evaluate(() => {
        const card = document.querySelector('app-media-list.media-rail-card')!;
        const rowEl = document.querySelector('.media-list-container .media-filter-row')!;
        return {
          noDocumentOverflow: document.documentElement.scrollWidth <= window.innerWidth,
          noCardOverflow: card.scrollWidth <= card.clientWidth,
          noRowOverflow: rowEl.scrollWidth <= rowEl.clientWidth,
        };
      });
      expect(mobile.noDocumentOverflow).toBe(true);
      expect(mobile.noCardOverflow).toBe(true);
      expect(mobile.noRowOverflow).toBe(true);
    } finally {
      await deleteMedia(Object.values(albums));
    }
  });

  test('album row hover highlight is not clipped at the top edge', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/audio');

    const row = page.locator('.media-list-item').filter({ hasText: 'E2E Audio' });
    await expect(row).toBeVisible();
    await row.hover();

    await expect
      .poll(() => row.evaluate((el) => getComputedStyle(el).transform))
      .toContain('matrix(1, 0, 0, 1, 0, -1)');

    const topBorderHit = await row.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 0.5);
      return !!hit && (hit === el || el.contains(hit));
    });
    expect(topBorderHit).toBe(true);
  });

  test('search narrows by title, album and year and shows no-results', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/audio');
    await showSongs(page);

    const search = page.locator('input[name="media-explorer-filter"]');

    await search.fill('Track Two');
    await expect(page.getByTestId('audio-song-row')).toHaveCount(1);
    await expect(page.getByTestId('audio-song-title')).toHaveText(['E2E Track Two']);

    await search.fill('E2E Audio');
    await expect(page.getByTestId('audio-song-row')).toHaveCount(2);

    await search.fill('2026');
    await expect(page.getByTestId('audio-song-row')).toHaveCount(2);

    await search.fill('No Such Song');
    await expect(page.getByTestId('audio-song-row')).toHaveCount(0);
    await expect(
      page.getByText(/We couldn't find any songs matching "No Such Song"/),
    ).toBeVisible();

    await search.fill('');
    await expect(page.getByTestId('audio-song-row')).toHaveCount(2);
  });

  test('sorts by title, year and album without clearing the sort', async ({ page }) => {
    const stamp = Date.now();
    const ids = {
      zulu: `e2e-zulu-album-${stamp}`,
      alpha: `e2e-alpha-album-${stamp}`,
      songA: `e2e-song-a-${stamp}`,
      songZ: `e2e-song-z-${stamp}`,
      gamma: `e2e-gamma-song-${stamp}`,
    };
    const urls = {
      download: 'http://localhost:5000/assets/e2e-fixtures/fixture.wav',
      icon: '',
    };
    const base = {
      artist: 'E2E Artist',
      folderName: '',
      fileName: '',
      isSticky: false,
      isHidden: false,
      isPublic: false,
      urls,
      dateUpdated: new Date().toISOString(),
    };
    const records: Record<string, unknown> = {
      [ids.zulu]: {
        ...base,
        id: ids.zulu,
        title: 'Zulu Album',
        date: '1999',
        type: 'audio-album',
        format: 'collection/audio',
        listing: [ids.songA, ids.songZ],
      },
      [ids.alpha]: {
        ...base,
        id: ids.alpha,
        title: 'Alpha Album',
        date: '1999',
        type: 'audio-album',
        format: 'collection/audio',
        listing: [ids.gamma],
      },
      [ids.songA]: {
        ...base,
        id: ids.songA,
        title: 'Song A',
        date: '1985',
        type: 'audio-track',
        format: 'audio/mpeg',
        listing: [],
      },
      [ids.songZ]: {
        ...base,
        id: ids.songZ,
        title: 'Song Z',
        date: '2001',
        type: 'audio-track',
        format: 'audio/mpeg',
        listing: [],
      },
      [ids.gamma]: {
        ...base,
        id: ids.gamma,
        title: 'Gamma Song',
        date: '2020',
        type: 'audio-track',
        format: 'audio/mpeg',
        listing: [],
      },
    };

    try {
      for (const [id, record] of Object.entries(records)) {
        await writeDb(`media/${id}`, record);
      }
      await login(page, 'admin');
      await page.goto('/media/audio');
      await showSongs(page);
      await expect(page.getByTestId('audio-song-row')).toHaveCount(5);

      const titles = page.getByTestId('audio-song-title');
      const headers = page.locator('.audio-songs-table th.mat-sort-header');

      // Default: title ascending, folded alphabetical.
      await expect(titles).toHaveText([
        'E2E Track',
        'E2E Track Two',
        'Gamma Song',
        'Song A',
        'Song Z',
      ]);

      await headers.filter({ hasText: 'Title' }).click();
      await expect(titles).toHaveText([
        'Song Z',
        'Song A',
        'Gamma Song',
        'E2E Track Two',
        'E2E Track',
      ]);

      await headers.filter({ hasText: 'Year' }).click();
      await expect(titles).toHaveText([
        'Song A',
        'Song Z',
        'Gamma Song',
        'E2E Track',
        'E2E Track Two',
      ]);

      await headers.filter({ hasText: 'Year' }).click();
      await expect(titles).toHaveText([
        'E2E Track',
        'E2E Track Two',
        'Gamma Song',
        'Song Z',
        'Song A',
      ]);

      await headers.filter({ hasText: 'Album' }).click();
      await expect(titles).toHaveText([
        'Gamma Song',
        'E2E Track',
        'E2E Track Two',
        'Song A',
        'Song Z',
      ]);

      await headers.filter({ hasText: 'Album' }).click();
      await expect(titles).toHaveText([
        'Song A',
        'Song Z',
        'E2E Track',
        'E2E Track Two',
        'Gamma Song',
      ]);
      expect(await songTitles(page)).toHaveLength(5);
    } finally {
      for (const id of Object.values(ids)) {
        await deleteDb(`media/${id}`);
        await deleteDb(`publicMedia/${id}`);
      }
    }
  });

  test('clicking a song row opens the unified player with the playlist queue and Back returns to Songs', async ({
    page,
  }) => {
    await login(page, 'admin');
    await page.goto('/media/audio');
    await showSongs(page);

    await songRow(page, 'E2E Track Two').click();

    const player = audioPlayer(page);
    await expect(player).toBeVisible();
    await expect(page.getByLabel('Filter')).toBeVisible();
    await expect(page.getByLabel('Search')).toHaveCount(0);
    await expect(page.locator('app-audio-player')).toBeVisible();
    await expect(page.locator('app-audio-songs-player')).toHaveCount(0);
    await expect(page.locator('.audio-player-container')).toBeVisible();
    await expect(player.locator('.audio-player-track-title')).toHaveText('E2E Track Two');
    await expect(player.locator('.audio-player-element')).toHaveAttribute(
      'src',
      /fixture-2\.wav$/,
    );

    const selected = songRow(page, 'E2E Track Two');
    await expect(selected).toHaveClass(/audio-song-row-selected/);
    await expect(selected).toHaveAttribute('aria-current', 'true');
    const first = songRow(page, 'E2E Track');
    await expect(first).not.toHaveClass(/audio-song-row-selected/);
    await expect(first).not.toHaveAttribute('aria-current', 'true');

    const meta = player.locator('.audio-player-meta');
    await expect(meta).toContainText('E2E Artist');
    await expect(meta).toContainText('E2E Audio');
    await expect(meta).toContainText('2026');
    await expect(player.locator('img[src=""]')).toHaveCount(0);

    const tracklist = player.locator('.audio-player-tracklist');
    await expect(tracklist).toBeVisible();
    const queueRows = player.locator('.audio-player-track');
    await expect(queueRows).toHaveCount(2);
    await expect(player.locator('.audio-player-track-name')).toHaveText([
      'E2E Track',
      'E2E Track Two',
    ]);
    await expect(queueRows.nth(1)).toHaveClass(/active/);
    await expect(queueRows.nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(queueRows.nth(0)).not.toHaveClass(/active/);
    await expect(queueRows.nth(0)).not.toHaveAttribute('aria-current', 'true');

    await queueRows.nth(0).click();
    await expect(player.locator('.audio-player-track-title')).toHaveText('E2E Track');
    await expect(player.locator('.audio-player-element')).toHaveAttribute('src', /fixture\.wav$/);
    await expect(queueRows.nth(0)).toHaveClass(/active/);
    await expect(queueRows.nth(0)).toHaveAttribute('aria-current', 'true');
    await expect(queueRows.nth(1)).not.toHaveClass(/active/);
    await expect(queueRows.nth(1)).not.toHaveAttribute('aria-current', 'true');

    const back = page.locator('.media-explorer-back');
    await expect(back).toHaveAccessibleName('All Songs');
    await back.click();

    await expect(player).toHaveCount(0);
    await expect(page.getByTestId('audio-songs-table')).toBeVisible();
    await expect(page.locator('.audio-view-toggle .mat-button-toggle-checked')).toContainText(
      'Songs',
    );
  });

  test('toggle stays visible and usable at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'admin');
    await page.goto('/media/audio');

    const toggle = audioToggle(page);
    await expect(toggle).toBeVisible();
    await showSongs(page);
    await expect(page.getByTestId('audio-song-row')).toHaveCount(2);
  });
  test('strips track-number prefixes from display, sorting and search', async ({ page }) => {
    const stamp = Date.now();
    const albumId = `e2e-prefix-album-${stamp}`;
    const alphaId = `e2e-prefix-alpha-${stamp}`;
    const zebraId = `e2e-prefix-zebra-${stamp}`;
    const urls = {
      download: 'http://localhost:5000/assets/e2e-fixtures/fixture.wav',
      icon: '',
    };
    const base = {
      artist: 'E2E Artist',
      folderName: '',
      fileName: '',
      isSticky: false,
      isHidden: false,
      isPublic: false,
      urls,
      dateUpdated: new Date().toISOString(),
    };
    const records: Record<string, unknown> = {
      [albumId]: {
        ...base,
        id: albumId,
        title: 'Prefix Album',
        date: '2024',
        type: 'audio-album',
        format: 'collection/audio',
        listing: [alphaId, zebraId],
      },
      [alphaId]: {
        ...base,
        id: alphaId,
        title: '2 - Alpha',
        date: '2024',
        type: 'audio-track',
        format: 'audio/mpeg',
        listing: [],
      },
      [zebraId]: {
        ...base,
        id: zebraId,
        title: '10 - Zebra',
        date: '2024',
        type: 'audio-track',
        format: 'audio/mpeg',
        listing: [],
      },
    };

    try {
      for (const [id, record] of Object.entries(records)) {
        await writeDb(`media/${id}`, record);
      }
      await login(page, 'admin');
      await page.goto('/media/audio');
      await showSongs(page);
      await expect(page.getByTestId('audio-song-row')).toHaveCount(4);

      const titles = page.getByTestId('audio-song-title');
      await expect(titles).toHaveText(['Alpha', 'E2E Track', 'E2E Track Two', 'Zebra']);

      const search = page.locator('input[name="media-explorer-filter"]');
      await search.fill('Zebra');
      await expect(page.getByTestId('audio-song-row')).toHaveCount(1);
      await expect(titles).toHaveText(['Zebra']);

      await search.fill('10 - Zebra');
      await expect(page.getByTestId('audio-song-row')).toHaveCount(0);
      await expect(page.getByText(/We couldn't find any songs matching "10 - Zebra"/)).toBeVisible();
    } finally {
      for (const id of [albumId, alphaId, zebraId]) {
        await deleteDb(`media/${id}`);
        await deleteDb(`publicMedia/${id}`);
      }
    }
  });

  test('toggle row sits below the toolbar with calendar margin parity and right alignment', async ({
    page,
  }) => {
    await login(page, 'admin');
    await page.goto('/media/audio');

    const navRow = page.locator('.audio-nav-row');
    const toolbar = page.locator('app-page-toolbar');
    const toggle = audioToggle(page);
    await expect(navRow).toBeVisible();
    await expect(toggle).toBeVisible();

    const toolbarBox = (await toolbar.boundingBox())!;
    const navBox = (await navRow.boundingBox())!;
    expect(navBox.y).toBeGreaterThanOrEqual(toolbarBox.y + toolbarBox.height);

    const toggleBox = (await toggle.boundingBox())!;
    expect(Math.abs(toggleBox.x + toggleBox.width - (navBox.x + navBox.width))).toBeLessThan(2);

    const marginsOf = (selector: string) =>
      page.locator(selector).evaluate((el) => {
        const styles = getComputedStyle(el);
        return {
          top: parseFloat(styles.marginTop),
          bottom: parseFloat(styles.marginBottom),
        };
      });

    const audioMargins = await marginsOf('.audio-nav-row');
    await page.goto('/calendar');
    const calendarMargins = await marginsOf('.calendar-nav-row');
    expect(audioMargins).toEqual(calendarMargins);
    expect(audioMargins.top).toBe(audioMargins.bottom);
  });

  test('page toolbar vertical edges align with the album cards and songs table below it', async ({
    page,
  }) => {
    await login(page, 'admin');
    await page.goto('/media/audio');

    const toolbar = page.locator('app-page-toolbar .page-toolbar');
    await expect(toolbar).toBeVisible();

    const expectEdgesAligned = async (selector: string) => {
      const content = page.locator(selector).first();
      await expect(content).toBeVisible();
      const toolbarBox = (await toolbar.boundingBox())!;
      const contentBox = (await content.boundingBox())!;
      expect(Math.abs(toolbarBox.x - contentBox.x)).toBeLessThan(1);
      expect(
        Math.abs(toolbarBox.x + toolbarBox.width - (contentBox.x + contentBox.width)),
      ).toBeLessThan(1);
    };

    await expectEdgesAligned('.media-list-item');
    await showSongs(page);
    await expectEdgesAligned('.audio-songs-scroll');
  });

});

test.describe('audio songs player', () => {
  test('queue is the filtered sorted snapshot and ignores later search and sort', async ({
    page,
  }) => {
    const stamp = Date.now();
    const ids = {
      alphaTrack: `e2e-snap-alpha-${stamp}`,
      mikeTrack: `e2e-snap-mike-${stamp}`,
      zuluTrack: `e2e-snap-zulu-${stamp}`,
      mikeAlbum: `e2e-snap-mike-album-${stamp}`,
      zuluAlbum: `e2e-snap-zulu-album-${stamp}`,
      alphaAlbum: `e2e-snap-alpha-album-${stamp}`,
    };
    const records = {
      [ids.mikeAlbum]: audioRecord(ids.mikeAlbum, 'audio-album', {
        title: 'Mike Album',
        date: '2020',
        listing: [ids.alphaTrack],
      }),
      [ids.zuluAlbum]: audioRecord(ids.zuluAlbum, 'audio-album', {
        title: 'Zulu Album',
        date: '2020',
        listing: [ids.mikeTrack],
      }),
      [ids.alphaAlbum]: audioRecord(ids.alphaAlbum, 'audio-album', {
        title: 'Alpha Album',
        date: '2020',
        listing: [ids.zuluTrack],
      }),
      [ids.alphaTrack]: audioRecord(ids.alphaTrack, 'audio-track', {
        title: 'Alpha Song',
        date: '2025',
      }),
      [ids.mikeTrack]: audioRecord(ids.mikeTrack, 'audio-track', {
        title: 'Mike Song',
        date: '2010',
      }),
      [ids.zuluTrack]: audioRecord(ids.zuluTrack, 'audio-track', {
        title: 'Zulu Song',
        date: '2020',
      }),
    };

    try {
      await writeMedia(records);
      await login(page, 'admin');
      await page.goto('/media/audio');
      await showSongs(page);

      const search = page.locator('input[name="media-explorer-filter"]');
      await search.fill('Song');
      await expect(page.getByTestId('audio-song-row')).toHaveCount(3);
      await page.locator('.audio-songs-table th.mat-sort-header').filter({ hasText: 'Year' }).click();
      await expect(page.getByTestId('audio-song-title')).toHaveText([
        'Mike Song',
        'Zulu Song',
        'Alpha Song',
      ]);

      await songRow(page, 'Mike Song').click();
      const player = audioPlayer(page);
      const title = player.locator('.audio-player-track-title');
      const trackNames = player.locator('.audio-player-track-name');
      await expect(title).toHaveText('Mike Song');
      await expect(trackNames).toHaveText(['Mike Song', 'Zulu Song', 'Alpha Song']);

      await player.locator('.audio-player-next').click();
      await expect(title).toHaveText('Zulu Song');
      await player.locator('.audio-player-prev').click();
      await expect(title).toHaveText('Mike Song');

      const railSearch = page.locator('input[name="media-explorer-filter"]');
      await railSearch.fill('Alpha');
      await expect(songRow(page, 'Mike Song')).toHaveCount(0);
      await expect(title).toHaveText('Mike Song');
      await railSearch.fill('');
      await expect(trackNames).toHaveText(['Mike Song', 'Zulu Song', 'Alpha Song']);
      await expect(title).toHaveText('Mike Song');
      const playingRow = songRow(page, 'Mike Song');
      await expect(playingRow).toHaveClass(/audio-song-row-selected/);
      await expect(playingRow).toHaveAttribute('aria-current', 'true');
      await railSearch.fill('Song');
      await expect(page.getByTestId('audio-song-row')).toHaveCount(3);

      await player.locator('.audio-player-next').click();
      await expect(title).toHaveText('Zulu Song');
      await player.locator('.audio-player-prev').click();
      await expect(title).toHaveText('Mike Song');

      await page.locator('.audio-songs-table th.mat-sort-header').filter({ hasText: 'Year' }).click();
      await expect(page.getByTestId('audio-song-title')).toHaveText([
        'Alpha Song',
        'Zulu Song',
        'Mike Song',
      ]);
      await expect(trackNames).toHaveText(['Mike Song', 'Zulu Song', 'Alpha Song']);
      await expect(title).toHaveText('Mike Song');
      await player.locator('.audio-player-next').click();
      await expect(title).toHaveText('Zulu Song');
      await player.locator('.audio-player-prev').click();
      await expect(title).toHaveText('Mike Song');

      await songRow(page, 'Alpha Song').click();
      await expect(title).toHaveText('Alpha Song');
      await expect(trackNames).toHaveText(['Alpha Song', 'Zulu Song', 'Mike Song']);
      await expect(player.locator('.audio-player-prev')).toBeDisabled();
      const queueRows = player.locator('.audio-player-track');
      await queueRows.nth(1).click();
      await expect(title).toHaveText('Zulu Song');
      await expect(queueRows.nth(1)).toHaveClass(/active/);
      await expect(queueRows.nth(1)).toHaveAttribute('aria-current', 'true');
      await expect(player.locator('.audio-player-next')).toBeEnabled();
      const zuluRow = songRow(page, 'Zulu Song');
      await expect(zuluRow).toHaveClass(/audio-song-row-selected/);
      await expect(zuluRow).toHaveAttribute('aria-current', 'true');
    } finally {
      await deleteMedia(Object.values(ids));
    }
  });

  test('rail filter label is not clipped when focused during playback', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await login(page, 'admin');
    await page.goto('/media/audio');
    await showSongs(page);
    await songRow(page, 'E2E Track').click();

    const rail = page.locator('.media-list-container.col-lg-5');
    await expect(rail).toBeVisible();
    const input = rail.locator('input[name="media-explorer-filter"]');
    await input.focus();
    const label = rail.locator('.media-list-filters-input .mdc-floating-label');
    await expect(label).toHaveClass(/mdc-floating-label--float-above/);

    const geometry = await page.evaluate(() => {
      const container = document.querySelector('.media-list-container')!;
      const labelEl = document.querySelector(
        '.media-list-container .media-list-filters-input .mdc-floating-label',
      )!;
      const labelRect = labelEl.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const style = getComputedStyle(labelEl);
      return {
        labelTop: labelRect.top,
        containerTop: containerRect.top,
        labelVisible:
          labelRect.width > 0 &&
          labelRect.height > 0 &&
          style.visibility !== 'hidden' &&
          style.opacity !== '0',
      };
    });
    expect(geometry.labelVisible).toBe(true);
    expect(geometry.labelTop).toBeGreaterThanOrEqual(geometry.containerTop - 0.5);
  });

  test('play results opens and replaces the playlist with the filtered sorted rows', async ({
    page,
  }) => {
    const stamp = Date.now();
    const ids = {
      alphaTrack: `e2e-play-alpha-${stamp}`,
      mikeTrack: `e2e-play-mike-${stamp}`,
      zuluTrack: `e2e-play-zulu-${stamp}`,
      mikeAlbum: `e2e-play-mike-album-${stamp}`,
      zuluAlbum: `e2e-play-zulu-album-${stamp}`,
      alphaAlbum: `e2e-play-alpha-album-${stamp}`,
    };
    const records = {
      [ids.mikeAlbum]: audioRecord(ids.mikeAlbum, 'audio-album', {
        title: 'Mike Album',
        date: '2020',
        listing: [ids.alphaTrack],
      }),
      [ids.zuluAlbum]: audioRecord(ids.zuluAlbum, 'audio-album', {
        title: 'Zulu Album',
        date: '2020',
        listing: [ids.mikeTrack],
      }),
      [ids.alphaAlbum]: audioRecord(ids.alphaAlbum, 'audio-album', {
        title: 'First Album',
        date: '2020',
        listing: [ids.zuluTrack],
      }),
      [ids.alphaTrack]: audioRecord(ids.alphaTrack, 'audio-track', {
        title: 'Alpha Song',
        date: '2025',
      }),
      [ids.mikeTrack]: audioRecord(ids.mikeTrack, 'audio-track', {
        title: 'Mike Song',
        date: '2010',
      }),
      [ids.zuluTrack]: audioRecord(ids.zuluTrack, 'audio-track', {
        title: 'Zulu Song',
        date: '2020',
      }),
    };

    try {
      await writeMedia(records);
      await login(page, 'admin');
      await page.goto('/media/audio');
      await showSongs(page);

      const search = page.locator('input[name="media-explorer-filter"]');
      await search.fill('Song');
      await expect(page.getByTestId('audio-song-row')).toHaveCount(3);
      await page.locator('.audio-songs-table th.mat-sort-header').filter({ hasText: 'Year' }).click();
      await expect(page.getByTestId('audio-song-title')).toHaveText([
        'Mike Song',
        'Zulu Song',
        'Alpha Song',
      ]);

      const playResults = page.getByTestId('audio-play-results');
      await expect(playResults).toBeVisible();
      await expect(playResults).toBeEnabled();
      await expect(playResults).toHaveText('Play');
      const fieldBox = (await page.locator('.media-filter-row .media-list-filters-input').boundingBox())!;
      const buttonBox = (await playResults.boundingBox())!;
      expect(buttonBox.x).toBeGreaterThanOrEqual(fieldBox.x + fieldBox.width - 1);
      expect(Math.abs(fieldBox.height - buttonBox.height)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(
          fieldBox.y + fieldBox.height / 2 - (buttonBox.y + buttonBox.height / 2),
        ),
      ).toBeLessThanOrEqual(1);

      await playResults.click();

      const railFilterRowBox = (await page
        .locator('.media-list-container .media-filter-row')
        .boundingBox())!;
      const railTableBox = (await page.getByTestId('audio-songs-table').boundingBox())!;
      expect(railTableBox.y - (railFilterRowBox.y + railFilterRowBox.height)).toBeGreaterThanOrEqual(8);

      const railFieldBox = (await page
        .locator('.media-filter-row .media-list-filters-input')
        .boundingBox())!;
      const railButtonBox = (await playResults.boundingBox())!;
      expect(Math.abs(railFieldBox.height - railButtonBox.height)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(
          railFieldBox.y + railFieldBox.height / 2 - (railButtonBox.y + railButtonBox.height / 2),
        ),
      ).toBeLessThanOrEqual(1);
      const railBorderLeft = await page
        .locator('.media-list-container.col-lg-5')
        .evaluate((el) => getComputedStyle(el).borderLeftWidth);
      expect(railBorderLeft).toBe('0px');

      const player = audioPlayer(page);
      const title = player.locator('.audio-player-track-title');
      const trackNames = player.locator('.audio-player-track-name');
      const prev = player.locator('.audio-player-prev');
      const next = player.locator('.audio-player-next');
      const audio = player.locator('.audio-player-element');
      await expect(title).toHaveText('Mike Song');
      await expect(trackNames).toHaveText(['Mike Song', 'Zulu Song', 'Alpha Song']);
      await expect(prev).toBeDisabled();
      const selected = songRow(page, 'Mike Song');
      await expect(selected).toHaveClass(/audio-song-row-selected/);
      await expect(selected).toHaveAttribute('aria-current', 'true');

      const railSearch = page.locator('.media-list-container input[name="media-explorer-filter"]');
      await railSearch.fill('Alpha');
      await expect(page.getByTestId('audio-song-row')).toHaveCount(1);
      await expect(title).toHaveText('Mike Song');
      await expect(trackNames).toHaveText(['Mike Song', 'Zulu Song', 'Alpha Song']);

      await playResults.click();
      await expect(title).toHaveText('Alpha Song');
      await expect(trackNames).toHaveText(['Alpha Song']);
      await expect(prev).toBeDisabled();
      await expect(next).toBeDisabled();
      await expect(audio).toHaveAttribute('src', /fixture\.wav$/);

      await railSearch.fill('No Such Song');
      await expect(page.getByTestId('audio-song-row')).toHaveCount(0);
      await expect(playResults).toBeDisabled();
      await railSearch.fill('');
      await expect(page.getByTestId('audio-song-row')).toHaveCount(5);
      await expect(playResults).toBeEnabled();
    } finally {
      await deleteMedia(Object.values(ids));
    }
  });

  test('previous next auto advance and end of queue follow the snapshot', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/audio');
    await showSongs(page);

    const player = audioPlayer(page);
    const title = player.locator('.audio-player-track-title');
    const audio = player.locator('.audio-player-element');
    const prev = player.locator('.audio-player-prev');
    const next = player.locator('.audio-player-next');
    const toggle = player.locator('.audio-player-toggle');

    await songRow(page, 'E2E Track').click();
    await expect(title).toHaveText('E2E Track');
    await expect(prev).toBeDisabled();
    await expect(next).toBeEnabled();

    await next.click();
    await expect(title).toHaveText('E2E Track Two');
    await expect(audio).toHaveAttribute('src', /fixture-2\.wav$/);
    await prev.click();
    await expect(title).toHaveText('E2E Track');
    await expect(audio).toHaveAttribute('src', /fixture\.wav$/);

    await audio.evaluate((el) => el.dispatchEvent(new Event('ended')));
    await expect(title).toHaveText('E2E Track Two');
    await expect(audio).toHaveAttribute('src', /fixture-2\.wav$/);

    await audio.evaluate((el) => el.dispatchEvent(new Event('ended')));
    await expect(title).toHaveText('E2E Track Two');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(next).toBeDisabled();
    await expect(player.locator('.audio-player-elapsed')).toHaveText('0:00');
    await expect.poll(() => audio.evaluate((el) => (el as HTMLAudioElement).paused)).toBe(true);
  });

  test('track actions target the current track and copy its share link', async ({ page }) => {
    await login(page, 'admin');
    const canReadClipboard = test.info().project.name === 'chromium';
    if (canReadClipboard) {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    }
    await page.goto('/media/audio');
    await showSongs(page);
    await songRow(page, 'E2E Track Two').click();

    const player = audioPlayer(page);
    const download = player.getByTestId('audio-player-download');
    const share = player.getByTestId('audio-player-share');
    await expect(download).toBeVisible();
    await expect(share).toBeVisible();

    const layout = await player.evaluate((root) => {
      const actions = root.querySelector('.audio-player-actions')!;
      const downloadEl = root.querySelector('[data-testid="audio-player-download"]')!;
      const shareEl = root.querySelector('[data-testid="audio-player-share"]')!;
      const actionsRect = actions.getBoundingClientRect();
      const downloadRect = downloadEl.getBoundingClientRect();
      const shareRect = shareEl.getBoundingClientRect();
      return {
        justifyContent: getComputedStyle(actions).justifyContent,
        downloadBeforeShare: downloadRect.left < shareRect.left,
        shareAtRight: Math.abs(shareRect.right - actionsRect.right) <= 1,
      };
    });
    expect(layout.justifyContent).toBe('flex-end');
    expect(layout.downloadBeforeShare).toBe(true);
    expect(layout.shareAtRight).toBe(true);

    await share.click();
    if (canReadClipboard) {
      const origin = await page.evaluate(() => location.origin);
      const expected = `${origin}/media/audio?id=media-track-2`;
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(expected);
    }
    const dialog = page.locator('app-prompt-modal');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.prompt-modal-message')).toHaveText(
      'A shareable link has been copied to your clipboard',
    );
    await expect(dialog.locator('.app-dialog-title')).toContainText('Thanks for Sharing!');
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog).toBeHidden();
    await expect(download).toBeEnabled();
  });

  test('track share link lands in Songs playback with an all-songs title ascending queue', async ({
    page,
  }) => {
    const stamp = Date.now();
    const albumId = `e2e-share-album-${stamp}`;
    const novaId = `e2e-share-nova-${stamp}`;
    const omegaId = `e2e-share-omega-${stamp}`;
    const records = {
      [albumId]: audioRecord(albumId, 'audio-album', {
        title: 'Queue Album',
        date: '2024',
        listing: [omegaId, novaId],
      }),
      [novaId]: audioRecord(novaId, 'audio-track', {
        title: 'Nova Song',
        date: '2024',
      }),
      [omegaId]: audioRecord(omegaId, 'audio-track', {
        title: 'Omega Song',
        date: '2024',
      }),
    };

    try {
      await writeMedia(records);
      await login(page, 'admin');
      await page.goto(`/media/audio?id=${novaId}`);

      const player = audioPlayer(page);
      const title = player.locator('.audio-player-track-title');
      await expect(player).toBeVisible();
      await expect(title).toHaveText('Nova Song');
      await expect(audioToggle(page)).toHaveCount(0);
      const trackNames = player.locator('.audio-player-track-name');
      await expect(trackNames.nth(0)).toHaveText('E2E Track');
      await expect(trackNames.nth(1)).toHaveText('E2E Track Two');
      const names = await trackNames.allTextContents();
      expect(names.indexOf('Nova Song')).toBeGreaterThan(-1);
      expect(names.indexOf('Nova Song')).toBeLessThan(names.indexOf('Omega Song'));

      const prev = player.locator('.audio-player-prev');
      const next = player.locator('.audio-player-next');
      await prev.click();
      await expect(title).toHaveText('E2E Track Two');
      await prev.click();
      await expect(title).toHaveText('E2E Track');
      await expect(prev).toBeDisabled();

      await next.click();
      await expect(title).toHaveText('E2E Track Two');
      await next.click();
      await expect(title).toHaveText('Nova Song');
      await next.click();
      await expect(title).toHaveText('Omega Song');
      await expect(next).toBeDisabled();

      const back = page.locator('.media-explorer-back');
      await expect(back).toHaveAccessibleName('All Songs');
      await back.click();
      await expect(player).toHaveCount(0);
      await expect(page.getByTestId('audio-songs-table')).toBeVisible();
      await expect(page.locator('.audio-view-toggle .mat-button-toggle-checked')).toContainText(
        'Songs',
      );
    } finally {
      await deleteMedia([albumId, novaId, omegaId]);
    }
  });

  test('unavailable track share targets show a generic alert and no hidden title', async ({
    page,
  }) => {
    const stamp = Date.now();
    const ids = {
      visibleAlbum: `e2e-unavail-album-${stamp}`,
      hiddenTrack: `e2e-unavail-hidden-track-${stamp}`,
      hiddenAlbum: `e2e-unavail-hidden-album-${stamp}`,
      visibleTrack: `e2e-unavail-visible-track-${stamp}`,
    };
    const hiddenTrackTitle = `Hidden Track ${stamp}`;
    const hiddenAlbumTitle = `Hidden Album ${stamp}`;
    const visibleTrackTitle = `Orphan Track ${stamp}`;
    const records = {
      [ids.visibleAlbum]: audioRecord(ids.visibleAlbum, 'audio-album', {
        title: `Visible Album ${stamp}`,
        date: '2024',
        listing: [ids.hiddenTrack],
      }),
      [ids.hiddenTrack]: audioRecord(ids.hiddenTrack, 'audio-track', {
        title: hiddenTrackTitle,
        date: '2024',
        isHidden: true,
      }),
      [ids.hiddenAlbum]: audioRecord(ids.hiddenAlbum, 'audio-album', {
        title: hiddenAlbumTitle,
        date: '2024',
        isHidden: true,
        listing: [ids.visibleTrack],
      }),
      [ids.visibleTrack]: audioRecord(ids.visibleTrack, 'audio-track', {
        title: visibleTrackTitle,
        date: '2024',
      }),
    };
    const alert = page.getByTestId('audio-songs-unavailable');

    try {
      await writeMedia(records);
      await login(page, 'admin');

      await page.goto('/media/audio?id=missing-id-and-timestamp');
      await expect(alert).toHaveText("This song isn't available.");
      await expect(audioPlayer(page)).toHaveCount(0);
      const back = page.locator('.media-explorer-back');
      await expect(back).toHaveAccessibleName('All Songs');
      await back.click();
      await expect(page.getByTestId('audio-songs-table')).toBeVisible();
      await expect(page.locator('.audio-view-toggle .mat-button-toggle-checked')).toContainText(
        'Songs',
      );

      await page.goto(`/media/audio?id=${ids.hiddenTrack}`);
      await expect(alert).toHaveText("This song isn't available.");
      await expect(audioPlayer(page)).toHaveCount(0);
      await expect(page.getByText(hiddenTrackTitle)).toHaveCount(0);

      await page.goto(`/media/audio?id=${ids.visibleTrack}`);
      await expect(alert).toHaveText("This song isn't available.");
      await expect(audioPlayer(page)).toHaveCount(0);
      await expect(page.getByText(hiddenAlbumTitle)).toHaveCount(0);
      await expect(page.getByText(visibleTrackTitle)).toHaveCount(0);
    } finally {
      await deleteMedia(Object.values(ids));
    }
  });

  test('missing audio URL shows an error and Next still plays the next track', async ({
    page,
  }) => {
    const stamp = Date.now();
    const albumId = `e2e-missing-url-album-${stamp}`;
    const missingId = `e2e-missing-url-track-${stamp}`;
    const playableId = `e2e-missing-url-playable-${stamp}`;
    const records = {
      [albumId]: audioRecord(albumId, 'audio-album', {
        title: 'Missing URL Album',
        date: '2024',
        listing: [missingId, playableId],
      }),
      [missingId]: audioRecord(missingId, 'audio-track', {
        title: 'Missing URL First',
        date: '2024',
        urls: { download: '', icon: '' },
      }),
      [playableId]: audioRecord(playableId, 'audio-track', {
        title: 'Missing URL Second',
        date: '2024',
      }),
    };

    try {
      await writeMedia(records);
      await login(page, 'admin');
      await page.goto('/media/audio');
      await showSongs(page);
      await page.locator('input[name="media-explorer-filter"]').fill('Missing URL');
      await expect(page.getByTestId('audio-song-row')).toHaveCount(2);
      await songRow(page, 'Missing URL First').click();

      const player = audioPlayer(page);
      const title = player.locator('.audio-player-track-title');
      await expect(title).toHaveText('Missing URL First');
      await expect(player.getByRole('alert')).toHaveText("Couldn't play this song.");
      await expect(player.locator('.audio-player-toggle')).toBeDisabled();
      await expect(player.locator('.audio-player-prev')).toBeDisabled();
      await expect(player.locator('.audio-player-next')).toBeEnabled();
      await expect(player.getByTestId('audio-player-download')).toHaveCount(0);
      await expect(player.getByTestId('audio-player-share')).toBeVisible();

      await player.locator('.audio-player-next').click();
      await expect(title).toHaveText('Missing URL Second');
      await expect(player.locator('.audio-player-element')).toHaveAttribute(
        'src',
        /fixture\.wav$/,
      );
      await expect(player.getByRole('alert')).toHaveCount(0);
      await expect(player.locator('.audio-player-toggle')).toBeEnabled();
      await expect(player.getByTestId('audio-player-download')).toBeVisible();
    } finally {
      await deleteMedia([albumId, missingId, playableId]);
    }
  });

  test('audio error event shows an alert and does not auto advance or disable next', async ({
    page,
  }) => {
    await login(page, 'admin');
    await page.goto('/media/audio');
    await showSongs(page);
    await songRow(page, 'E2E Track').click();

    const player = audioPlayer(page);
    const title = player.locator('.audio-player-track-title');
    const audio = player.locator('.audio-player-element');
    await expect(title).toHaveText('E2E Track');

    await audio.evaluate((el) => el.dispatchEvent(new Event('error')));
    await expect(player.getByRole('alert')).toHaveText("Couldn't play this song.");
    await expect(title).toHaveText('E2E Track');
    await expect(player.locator('.audio-player-toggle')).toBeEnabled();
    await expect(player.locator('.audio-player-next')).toBeEnabled();
    await expect(songRow(page, 'E2E Track')).toHaveClass(/audio-song-row-selected/);

    await player.locator('.audio-player-next').click();
    await expect(title).toHaveText('E2E Track Two');
    await expect(player.getByRole('alert')).toHaveCount(0);
    await expect(audio).toHaveAttribute('src', /fixture-2\.wav$/);
  });

  test('blocked autoplay stays paused without an error', async ({ page, collector }) => {
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = () => Promise.reject(new Error('NotAllowedError'));
    });
    await login(page, 'admin');
    await page.goto('/media/audio');
    await showSongs(page);
    await songRow(page, 'E2E Track Two').click();

    const player = audioPlayer(page);
    const toggle = player.locator('.audio-player-toggle');
    const audio = player.locator('.audio-player-element');
    await expect(player).toBeVisible();
    await expect(player.getByRole('alert')).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(filterAllowedErrors(collector.errors)).toEqual([]);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(player.getByRole('alert')).toHaveCount(0);
    await expect.poll(() => audio.evaluate((el) => (el as HTMLAudioElement).paused)).toBe(true);
    expect(filterAllowedErrors(collector.errors)).toEqual([]);
  });

  test('390px shows a compact player above the searchable table with no overflow', async ({
    page,
  }) => {
    const stamp = Date.now();
    const ids: Record<string, string> = {};
    const records: Record<string, unknown> = {};
    const letters = ['A', 'B', 'C', 'D'];
    letters.forEach((letter) => {
      const albumId = `e2e-mobile-album-${letter}-${stamp}`;
      ids[`album${letter}`] = albumId;
      const trackIds: string[] = [];
      for (let index = 1; index <= 4; index += 1) {
        const trackId = `e2e-mobile-track-${letter}${index}-${stamp}`;
        ids[`track${letter}${index}`] = trackId;
        trackIds.push(trackId);
        const isLast = letter === 'D' && index === 4;
        records[trackId] = audioRecord(trackId, 'audio-track', {
          title: isLast ? '9 - Mobile Track D4' : `Mobile Track ${letter}${index}`,
          date: '2024',
        });
      }
      records[albumId] = audioRecord(albumId, 'audio-album', {
        title: `Mobile Album ${letter}`,
        date: '2024',
        listing: trackIds,
      });
    });

    try {
      await writeMedia(records);
      await page.setViewportSize({ width: 390, height: 844 });
      await login(page, 'admin');
      await page.goto('/media/audio');
      await showSongs(page);

      const lastRow = songRow(page, 'Mobile Track D4');
      await expect(lastRow).toBeVisible();
      await lastRow.scrollIntoViewIfNeeded();
      await lastRow.click();

      const player = audioPlayer(page);
      await expect(player).toBeVisible();
      await expect(player.locator('.audio-player-track-title')).toHaveText('Mobile Track D4');
      await expect(lastRow).toHaveClass(/audio-song-row-selected/);
      await expect(lastRow).toHaveAttribute('aria-current', 'true');
      await expect(songRow(page, 'Mobile Track D3')).not.toHaveClass(/audio-song-row-selected/);

      const playResults = page.getByTestId('audio-play-results');
      await expect(playResults).toBeVisible();
      const filterRow = await page.evaluate(() => {
        const rowEl = document.querySelector('.media-filter-row')!;
        const buttonEl = document.querySelector('[data-testid="audio-play-results"]')!;
        const railEl = document.querySelector('.media-list-container')!;
        const buttonRect = buttonEl.getBoundingClientRect();
        const railRect = railEl.getBoundingClientRect();
        return {
          noRowOverflow: rowEl.scrollWidth <= rowEl.clientWidth,
          buttonRight: buttonRect.right,
          railRight: railRect.right,
          viewportWidth: window.innerWidth,
        };
      });
      expect(filterRow.noRowOverflow).toBe(true);
      expect(filterRow.buttonRight).toBeLessThanOrEqual(filterRow.railRight + 1);
      expect(filterRow.buttonRight).toBeLessThanOrEqual(filterRow.viewportWidth);

      const mobileFilter = await page.evaluate(() => {
        const fieldEl = document.querySelector(
          '.media-filter-row .media-list-filters-input',
        )!;
        const buttonEl = document.querySelector('[data-testid="audio-play-results"]')!;
        const railEl = document.querySelector('.media-list-container')!;
        const fieldRect = fieldEl.getBoundingClientRect();
        const buttonRect = buttonEl.getBoundingClientRect();
        return {
          railBorderLeft: getComputedStyle(railEl).borderLeftWidth,
          fieldHeight: fieldRect.height,
          buttonHeight: buttonRect.height,
          centerDelta: Math.abs(
            fieldRect.top + fieldRect.height / 2 - (buttonRect.top + buttonRect.height / 2),
          ),
        };
      });
      expect(mobileFilter.railBorderLeft).toBe('0px');
      expect(Math.abs(mobileFilter.fieldHeight - mobileFilter.buttonHeight)).toBeLessThanOrEqual(1);
      expect(mobileFilter.centerDelta).toBeLessThanOrEqual(1);

      const geometry = await page.evaluate(() => {
        const playerEl = document.querySelector('[data-testid="audio-player"]')!;
        const tracklistEl = document.querySelector('.audio-player-tracklist')!;
        const tableEl = document.querySelector('[data-testid="audio-songs-table"]')!;
        const searchEl = document.querySelector('input[name="media-explorer-filter"]')!;
        const playerRect = playerEl.getBoundingClientRect();
        const tableRect = tableEl.getBoundingClientRect();
        const searchRect = searchEl.getBoundingClientRect();
        return {
          viewportHeight: window.innerHeight,
          playerTop: playerRect.top,
          playerAboveTable: playerRect.bottom <= tableRect.top,
          searchAboveTable: searchRect.bottom <= tableRect.top,
          noDocumentOverflow: document.documentElement.scrollWidth <= window.innerWidth,
          noPlayerOverflow: playerEl.scrollWidth <= playerEl.clientWidth,
          noTracklistOverflow: tracklistEl.scrollWidth <= tracklistEl.clientWidth,
        };
      });
      expect(geometry.playerTop).toBeGreaterThanOrEqual(0);
      expect(geometry.playerTop).toBeLessThan(geometry.viewportHeight);
      expect(geometry.playerAboveTable).toBe(true);
      expect(geometry.searchAboveTable).toBe(true);
      expect(geometry.noDocumentOverflow).toBe(true);
      expect(geometry.noPlayerOverflow).toBe(true);
      expect(geometry.noTracklistOverflow).toBe(true);

      const railFilterRowBox = (await page
        .locator('.media-list-container .media-filter-row')
        .boundingBox())!;
      const railTableBox = (await page.getByTestId('audio-songs-table').boundingBox())!;
      expect(railTableBox.y - (railFilterRowBox.y + railFilterRowBox.height)).toBeGreaterThanOrEqual(8);
      await expect(player.locator('.audio-player-tracklist')).toBeVisible();
      expect(await page.evaluate(() => !!document.querySelector('[data-testid="audio-player"]'))).toBe(true);
      await expect(page.locator('input[name="media-explorer-filter"]')).toBeVisible();
      await expect(page.locator('input[name="media-explorer-filter"]')).toHaveCount(1);

      for (const selector of [
        '.audio-player-prev',
        '.audio-player-toggle',
        '.audio-player-next',
      ]) {
        const box = await player.locator(selector).boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
    } finally {
      await deleteMedia(Object.values(ids));
    }
  });

  test('keyboard transport is reachable with accessible state', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/media/audio');
    await showSongs(page);
    await songRow(page, 'E2E Track').click();

    const player = audioPlayer(page);
    const prev = player.locator('.audio-player-prev');
    const toggle = player.locator('.audio-player-toggle');
    const next = player.locator('.audio-player-next');
    const seek = player.locator('.audio-player-seek');
    const mute = player.locator('.audio-player-mute');
    const volume = player.locator('.audio-player-volume');

    const order = await player.evaluate((root) => {
      const selectors = [
        '.audio-player-prev',
        '.audio-player-toggle',
        '.audio-player-next',
        '.audio-player-seek',
        '.audio-player-mute',
        '.audio-player-volume',
      ];
      const nodes = Array.from(
        root.querySelectorAll(
          '.audio-player-prev, .audio-player-toggle, .audio-player-next, .audio-player-seek, .audio-player-mute, .audio-player-volume',
        ),
      );
      return nodes.map((node) => selectors.findIndex((selector) => node.matches(selector)));
    });
    expect(order).toEqual([0, 1, 2, 3, 4, 5]);

    await expect(prev).toHaveAccessibleName('Previous song');
    await expect(toggle).toHaveAccessibleName(/^(Play|Pause)$/);
    await expect(next).toHaveAccessibleName('Next song');
    await expect(seek).toHaveAccessibleName('Seek');
    await expect(mute).toHaveAccessibleName(/^(Mute|Unmute)$/);
    await expect(volume).toHaveAccessibleName('Volume');

    await expect(prev).toBeDisabled();
    await expect(next).toBeEnabled();
    await next.click();
    await expect(next).toBeDisabled();
    await expect(prev).toBeEnabled();

    if ((await toggle.getAttribute('aria-pressed')) === 'true') {
      await toggle.click();
    }
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await toggle.focus();
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await seek.focus();
    await expect(seek).toBeFocused();
    await expect(seek).toHaveAttribute('aria-valuetext', /^\d+:\d{2} of \d+:\d{2}$/);
  });
});
