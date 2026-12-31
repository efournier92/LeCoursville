import { test, expect, Page } from '../helpers/fixture';
import type { Locator } from '@playwright/test';
import { login, logout } from '../helpers/auth';
import { setFeatureFlag } from '../helpers/flags';
import { deleteDb, readDb, writeDb } from '../helpers/admin-db';
import { get, pendingSignIn, put, signIn } from '../helpers/rules';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const STORAGE_ORIGIN = 'http://127.0.0.1:9199';
const STORAGE_BUCKET = 'lecoursville-dev.appspot.com';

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

async function storageObjectStatus(path: string): Promise<number> {
  const res = await fetch(
    `${STORAGE_ORIGIN}/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}`,
  );
  return res.status;
}

/** Angular keeps sanitized markup, so prove no inline __xss handler survived the render tree. */
async function expectNoInjectedHandler(page: Page): Promise<void> {
  const handlers = await page.evaluate(() =>
    Array.from(document.querySelectorAll('*')).flatMap((el) =>
      Array.from(el.attributes)
        .filter(
          (attr) => attr.name.toLowerCase() === 'onerror' && attr.value.includes('__xss'),
        )
        .map((attr) => attr.value),
    ),
  );
  expect(handlers).toEqual([]);
}

// Security pass, emulator scope. Findings that are out of scope (console
// rules, password-reset email delivery) are listed in the morning report, not
// tested here.

test.afterEach(async ({ collector }) => collector.assertClean());

test.describe('security', () => {
  test('guard bypass: tampering localStorage roles must NOT open /admin', async ({ page }) => {
    await login(page, 'user');
    await expect(page).toHaveURL(/\/calendar/);
    // Attacker edits their own localStorage user record to claim admin.
    await page.evaluate(() => {
      const user = JSON.parse(localStorage.getItem('user') || '{}');
      user.roles = { user: true, admin: true, super: true };
      localStorage.setItem('user', JSON.stringify(user));
    });
    await page.goto('/admin');
    // Secure behavior: the guard verifies against the real auth/RTDB record and
    // redirects. Vulnerable behavior: it trusts localStorage and renders admin.
    await expect(page).not.toHaveURL(/\/admin/);
  });

  test('XSS: chat message bodies must not execute injected HTML', async ({ page }) => {
    await login(page, 'admin');
    await setFeatureFlag(page, 'chat', true);
    try {
      await page.goto('/chat');
      await page.getByRole('button', { name: 'New Message' }).first().click();
      await page.getByPlaceholder('Title').fill('XSS probe');
      await page.getByTestId('chat-message-input').fill('<img src=x onerror="window.__xss=1">');
      await page.getByTestId('chat-send').click();
      await page.getByRole('button', { name: 'Yes' }).click();
      // Confirm the write landed before leaving the page, otherwise the full
      // navigation can tear the app down mid-flush.
      await expect(page.getByText('XSS probe')).toBeVisible();
      // View as another user (the payload executes for ANY viewer).
      await page.goto('/account');
      await logout(page);
      await login(page, 'other');
      await page.goto('/chat');
      await expect(page.getByText('XSS probe')).toBeVisible();
      await expectNoInjectedHandler(page);
      const xss = await page.evaluate(() => (window as any).__xss ?? 0);
      expect(xss).toBe(0);
    } finally {
      // The page is signed out as a non-admin here, so restore the seeded
      // OFF state with the Admin SDK at the exact path the seed writes.
      await writeDb('features/chat', { enabled: false, updatedAt: Date.now() });
    }
  });

  test('XSS: expression bodies must not execute injected HTML', async ({ page }) => {
    await login(page, 'admin');
    // Read-only user side: expression creation lives on the admin route.
    await page.goto('/admin/expressions');
    await page.getByRole('button', { name: 'Create Expression' }).click();
    const dialog = page.getByRole('dialog', { name: 'Create Expression' });
    await dialog.getByLabel('Expression').fill('XSS expression');
    await dialog.getByLabel('Description').fill('<img src=x onerror="window.__xss=2">');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('XSS expression')).toBeVisible();
    await expectNoInjectedHandler(page);
    const xss = await page.evaluate(() => (window as any).__xss ?? 0);
    expect(xss).toBe(0);
  });

  test('XSS: seeded expression body renders safe for members', async ({ page }) => {
    // C-20261031-20: creation moved behind /admin, but members still RENDER
    // expression bodies ([innerHTML]); seed the payload directly so the
    // member-visible surface stays exercised by the gate.
    const id = 'xss-e2e-seeded-expression';
    try {
      await writeDb(`messages/${id}`, {
        id,
        title: 'XSS seeded expression',
        body: '<img src=x onerror="window.__xss=2">',
        attachmentId: '', attachmentType: '', attachmentUrl: '',
        authorName: 'Admin User', authorId: 'admin-uid-seed',
        isReply: false, replyLevel: 0, likes: [], replies: [],
        dateSent: Date.now(), isEditable: false, isSaved: false,
        isDeleted: false, isSticky: false, messageType: 'expression',
      });
      await login(page, 'user');
      await page.goto('/expressions');
      await expect(page.getByText('XSS seeded expression')).toBeVisible();
      await expectNoInjectedHandler(page);
      const xss = await page.evaluate(() => (window as any).__xss ?? 0);
      expect(xss).toBe(0);
    } finally {
      await deleteDb(`messages/${id}`);
    }
  });

  test('XSS: song fields and leader names must render as literal text', async ({ page }) => {
    const stamp = Date.now();
    const songId = `e2e-xss-song-${stamp}`;
    const leaderId = `e2e-xss-leader-${stamp}`;
    const title = '<img src=x onerror=alert(1)>';
    const body = '<script>window.__xss="song"</script>\nplain lyric line';
    const source = '"><img src=x onerror=alert(1)>';
    const musicalKey = '<img src=x onerror=alert(1)>';
    const leader = '<script>window.__xss="leader"</script>';

    await writeDb(`people/${leaderId}`, {
      id: leaderId,
      name: { firstGiven: leader, firstPreferred: leader, maiden: null, last: null, suffix: null },
    });
    await writeDb(`songs/${songId}`, {
      id: songId,
      title,
      body,
      source,
      musicalKey,
      leaderIds: [leaderId],
      createdAt: stamp,
      updatedAt: stamp,
    });

    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });

    try {
      await login(page, 'user');

      // List card: every hostile field renders as text, never as markup.
      await page.goto('/songs');
      const card = page.getByTestId('song-card').filter({ hasText: title });
      await expect(card).toBeVisible();
      await expect(card.getByTestId('song-title')).toHaveText(title);
      await expect(card.getByTestId('song-source')).toHaveText(`Source: ${source}`);
      await expect(card.getByTestId('leader-chip')).toHaveText(leader);

      // Detail: the same fields, plus the key and leader chip.
      await page.goto(`/songs/${songId}`);
      await expect(page.getByTestId('song-title')).toHaveText(title);
      await expect(page.getByTestId('song-source')).toHaveText(`Source: ${source}`);
      await expect(page.getByTestId('song-key')).toHaveText(`Key: ${musicalKey}`);
      await expect(page.getByTestId('song-body')).toContainText(body);
      await expect(page.getByTestId('leader-chip')).toHaveText(leader);

      // No element was created from any payload, and no handler fired.
      await expect(page.locator('img[src="x"]')).toHaveCount(0);
      await expect(page.locator('.song-detail script')).toHaveCount(0);
      await expectNoInjectedHandler(page);
      expect(await page.evaluate(() => (window as any).__xss ?? 0)).toBe(0);
      expect(dialogs).toEqual([]);
    } finally {
      await deleteDb(`songs/${songId}`);
      await deleteDb(`people/${leaderId}`);
    }
  });

  test('outbound requests: a feature walk must not hit external hosts', async ({ page }) => {
    const external: string[] = [];
    await page.route('**/*', (route) => {
      const u = route.request().url();
      const local =
        u.startsWith('http://localhost:5000') ||
        u.startsWith('http://localhost:9099') ||
        u.startsWith('http://localhost:9000') ||
        u.startsWith('http://localhost:9199') ||
        u.startsWith('http://127.0.0.1:9199') ||
        u.startsWith('http://127.0.0.1:5001') ||
        u.startsWith('http://localhost:5001') ||
        u.startsWith('ws://localhost:9000') ||
        u.startsWith('ws://127.0.0.1');
      if (local) {
        return route.continue();
      }
      external.push(u);
      return route.abort().catch(() => {});
    });

    await login(page, 'admin');
    const walks: { route: string; content: (p: Page) => Locator }[] = [
      { route: '/contacts', content: (p) => p.locator('.contacts-grid') },
      { route: '/calendar', content: (p) => p.locator('app-calendar-view.calendar-view-component') },
      { route: '/expressions', content: (p) => p.locator('.expression-card-wrapper').first() },
      { route: '/photos', content: (p) => p.locator('.album-tile-title', { hasText: 'E2E Album One' }) },
      { route: '/people', content: (p) => p.locator('.family-group').first() },
      { route: '/media/explorer', content: (p) => p.locator('.media-list-item', { hasText: 'E2E Doc' }) },
      { route: '/upload', content: (p) => p.getByRole('heading', { name: 'Upload Files' }) },
      { route: '/songs', content: (p) => p.locator('.songs-page') },
      { route: '/songs/song-a', content: (p) => p.getByTestId('song-body') },
    ];
    for (const { route, content } of walks) {
      await page.goto(route);
      await expect(content(page)).toBeVisible();
      await page.waitForLoadState('networkidle');
    }
    // Only the seeded Drive video iframe and its Google API loader are known
    // external URLs (aborted, not loaded). The Drive player iframe itself
    // requests apis.google.com/js/api.js from inside the iframe.
    const unexpected = external.filter(
      (u) => !u.includes('drive.google.com') && !u.includes('apis.google.com'),
    );
    expect(unexpected).toEqual([]);
  });

  test('non-admin cannot open /admin/support', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/admin/support');
    await expect(page).not.toHaveURL(/\/admin/);
    await expect(page.getByTestId('admin-recovery-list')).toHaveCount(0);
    await expect(page).toHaveURL(/\/calendar/);
  });

  test('content admin reaches every content admin route by URL', async ({ page }) => {
    await login(page, 'staff');
    const routes = [
      '/admin/families',
      '/admin/people',
      '/admin/calendars',
      '/admin/photos',
      '/admin/video',
      '/admin/audio',
      '/admin/songs',
    ];
    for (const route of routes) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/admin/);
      await expect(page.getByTestId('admin-nav')).toBeVisible();
    }
  });

  test('content admin is redirected from every system admin route by URL', async ({ page }) => {
    await login(page, 'staff');
    const routes = [
      '/admin/users',
      '/admin/features',
      '/admin/support',
      '/admin/analytics',
      '/admin/family-trees',
      '/admin/user-uploads',
    ];
    for (const route of routes) {
      await page.goto(route);
      await expect(page).not.toHaveURL(/\/admin/);
      await expect(page.locator('app-admin')).toHaveCount(0);
      await expect(page.getByTestId('admin-nav')).toHaveCount(0);
    }
  });

  test('upload trust: rejecting an upload touches its path, never an attacker-authored url', async ({ page }) => {
    const key = `security-trust-${Date.now()}`;
    const uploadPath = `userUploads/${key}/attack.png`;
    const victimPath = 'photos/album-1/photo1.png';
    await putStorageObject(uploadPath);
    await writeDb(`userUploads/${key}`, {
      id: key,
      url: storageUrl(victimPath),
      path: uploadPath,
      dateAdded: Date.now(),
      eventName: 'Security probe',
      status: 'pending',
      uploader: { name: 'Probe', email: 'probe@e2e.local' },
      fileName: 'attack.png',
      fileType: 'image/png',
      fileSize: TINY_PNG.length,
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/user-uploads');
      const row = page.locator('tr', { hasText: 'attack.png' }).first();
      await expect(row).toBeVisible();
      await row.click();
      const preview = page.locator('.upload-preview-dialog');
      await expect(preview).toBeVisible();
      await preview.getByRole('button', { name: 'Reject', exact: true }).click();
      await page.getByRole('button', { name: 'Reject upload' }).click();

      await expect.poll(() => storageObjectStatus(uploadPath)).toBe(404);
      expect(await storageObjectStatus(victimPath)).toBe(200);
      await expect.poll(() => readDb(`userUploads/${key}`)).toBeNull();
    } finally {
      if ((await storageObjectStatus(victimPath)) !== 200) {
        await putStorageObject(victimPath);
      }
      await deleteDb(`userUploads/${key}`);
      await deleteStorageObject(uploadPath);
    }
  });

  test('upload trust: rejecting a record whose object is gone still removes it', async ({ page }) => {
    const key = `security-orphan-${Date.now()}`;
    const fileName = `orphan-${Date.now()}.png`;
    await writeDb(`userUploads/${key}`, {
      id: key,
      url: '',
      path: `userUploads/${key}/${fileName}`,
      dateAdded: Date.now(),
      eventName: 'Security orphan probe',
      status: 'pending',
      uploader: { name: 'Probe', email: 'probe@e2e.local' },
      fileName,
      fileType: 'image/png',
      fileSize: TINY_PNG.length,
    });

    try {
      await login(page, 'admin');
      await page.goto('/admin/user-uploads');
      const row = page.locator('tr', { hasText: fileName }).first();
      await expect(row).toBeVisible();
      await row.click();
      const preview = page.locator('.upload-preview-dialog');
      await expect(preview).toBeVisible();
      await preview.getByRole('button', { name: 'Reject', exact: true }).click();
      await page.getByRole('button', { name: 'Reject upload' }).click();
      await expect.poll(() => readDb(`userUploads/${key}`)).toBeNull();
    } finally {
      await deleteDb(`userUploads/${key}`);
    }
  });

  test('upload approval: same file name in one album keeps both objects', async ({ page }) => {
    const stamp = Date.now();
    const fileName = `collision-${stamp}.png`;
    const uploads = [`collision-a-${stamp}`, `collision-b-${stamp}`].map((key) => ({
      key,
      path: `userUploads/${key}/${fileName}`,
    }));
    const createdPhotos: string[] = [];
    const paths: string[] = [];

    for (const upload of uploads) {
      await putStorageObject(upload.path);
      await writeDb(`userUploads/${upload.key}`, {
        id: upload.key,
        url: storageUrl(upload.path),
        path: upload.path,
        dateAdded: Date.now(),
        eventName: 'Security collision probe',
        status: 'pending',
        uploader: { name: 'Probe', email: 'probe@e2e.local' },
        fileName,
        fileType: 'image/png',
        fileSize: TINY_PNG.length,
      });
    }

    try {
      await login(page, 'admin');
      await page.goto('/admin/user-uploads');
      for (let i = 0; i < uploads.length; i++) {
        const row = page.locator('tr', { hasText: fileName }).first();
        await expect(row).toBeVisible();
        await row.click();
        const preview = page.locator('.upload-preview-dialog');
        await expect(preview).toBeVisible();
        await preview.locator('mat-button-toggle', { hasText: 'Use Existing' }).click();
        await expect(preview.getByRole('combobox')).toBeVisible();
        await preview.getByRole('combobox').click();
        await page.getByRole('option', { name: 'E2E Album One' }).click();
        await preview.getByRole('button', { name: 'Approve', exact: true }).click();
        await expect(preview).toBeHidden();
        await expect
          .poll(async () => {
            const records = (await readDb<Record<string, any>>('userUploads')) ?? {};
            return uploads.filter((upload) => records[upload.key]?.status === 'approved')
              .length;
          })
          .toBe(i + 1);
      }

      const allPhotos = (await readDb<Record<string, any>>('photos')) ?? {};
      const mine = Object.entries(allPhotos).filter(
        ([, photo]) =>
          photo?.albumId === 'album-1' && String(photo?.path).endsWith(`_${fileName}`),
      );
      expect(mine).toHaveLength(2);
      for (const [id, photo] of mine) {
        createdPhotos.push(id);
        paths.push(photo.path);
        expect(await storageObjectStatus(photo.path)).toBe(200);
      }
      expect(new Set(paths).size).toBe(2);
      // The suffix keeps the second approval from overwriting the first.
      expect(await storageObjectStatus(`photos/album-1/${fileName}`)).toBe(404);
    } finally {
      for (const id of createdPhotos) {
        await deleteDb(`photos/${id}`);
      }
      for (const path of paths) {
        await deleteStorageObject(path);
      }
      await deleteStorageObject(`photos/album-1/${fileName}`);
      for (const upload of uploads) {
        await deleteDb(`userUploads/${upload.key}`);
        await deleteStorageObject(upload.path);
      }
    }
  });

  test('userActivity: non-super cannot read the activity log', async () => {
    const staffToken = await signIn('staff');
    const superToken = await signIn('admin');
    expect((await get('userActivity', staffToken)).status).not.toBe(200);
    expect((await get('userActivity', superToken)).status).toBe(200);
  });

  test('family trees: reads require an approved member even for published families; pending and anonymous fail', async () => {
    // A sibling admin spec can publish wolf; pin the fixture before probing.
    await writeDb('familyTrees/wolf/published', false);
    const published = await get('familyTrees/archive-1');
    expect([401, 403]).toContain(published.status);

    const unpublished = await get('familyTrees/wolf');
    expect([401, 403]).toContain(unpublished.status);

    const write = await put('familyTrees/archive-1', { title: 'Anonymous overwrite' });
    expect([401, 403]).toContain(write.status);
    expect((await readDb<{ title?: string }>('familyTrees/archive-1'))?.title).toBe('Example Family');

    // Anonymous callers cannot LIST archives either.
    const anonList = await get('familyTrees');
    expect([401, 403]).toContain(anonList.status);

    const anonIndex = await get('familyTreeIndex');
    expect([401, 403]).toContain(anonIndex.status);

    // Pending accounts cannot read any family.
    const pending = await pendingSignIn();
    try {
      const pendingRead = await get('familyTrees/archive-1', pending.token);
      expect([401, 403]).toContain(pendingRead.status);
      const pendingList = await get('familyTrees', pending.token);
      expect([401, 403]).toContain(pendingList.status);
      const pendingIndex = await get('familyTreeIndex', pending.token);
      expect([401, 403]).toContain(pendingIndex.status);
    } finally {
      await pending.dispose();
    }

    // Approved members cannot LIST archives but may read any single family.
    const token = await signIn('user');
    const list = await get('familyTrees', token);
    expect([401, 403]).toContain(list.status);
    const memberRead = await get('familyTrees/wolf', token);
    expect(memberRead.status).toBe(200);
    expect((await memberRead.json())?.title).toBe('Wolf Family');
    const publishedRead = await get('familyTrees/archive-1', token);
    expect(publishedRead.status).toBe(200);

    const indexRead = await get('familyTreeIndex', token);
    expect(indexRead.status).toBe(200);
    const indexBefore = await readDb('familyTreeIndex/archive-1');
    const indexWrite = await put('familyTreeIndex/archive-1', { title: 'Member overwrite' }, token);
    expect([401, 403]).toContain(indexWrite.status);
    expect(await readDb('familyTreeIndex/archive-1')).toEqual(indexBefore);

    const memberWrite = await put('familyTrees/wolf', { title: 'Member overwrite' }, token);
    expect([401, 403]).toContain(memberWrite.status);
    expect((await readDb<{ title?: string }>('familyTrees/wolf'))?.title).toBe('Wolf Family');
  });

  test('photo albums: public albums read anonymously; non-public albums need an approved member', async () => {
    const callable = (fn: string, data: unknown, token?: string) =>
      fetch(`http://localhost:5001/lecoursville-dev/us-central1/${fn}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ data }),
      });

    // Anonymous callers reach the public album but not the non-public draft.
    const anonPublic = await callable('getPublicAlbum', { albumId: 'album-1' });
    expect(anonPublic.status).toBe(200);
    const anonPublicBody = await anonPublic.json();
    expect(anonPublicBody.result.album.id).toBe('album-1');
    expect(anonPublicBody.result.photos).toHaveLength(2);

    const anonDraft = await callable('getPublicAlbum', { albumId: 'album-5' });
    expect(anonDraft.status).toBe(404);
    expect((await anonDraft.json()).error.status).toBe('NOT_FOUND');

    // The public list requires sign-in and never leaks non-public albums.
    const anonList = await callable('getPublicAlbums', {});
    expect(anonList.status).toBe(401);
    expect((await anonList.json()).error.status).toBe('UNAUTHENTICATED');

    const pending = await pendingSignIn();
    try {
      const pendingPublic = await callable('getPublicAlbum', { albumId: 'album-1' }, pending.token);
      expect(pendingPublic.status).toBe(200);

      const pendingDraft = await callable('getPublicAlbum', { albumId: 'album-5' }, pending.token);
      expect(pendingDraft.status).toBe(404);
      expect((await pendingDraft.json()).error.status).toBe('NOT_FOUND');

      const pendingList = await callable('getPublicAlbums', {}, pending.token);
      expect(pendingList.status).toBe(200);
      const ids = (await pendingList.json()).result.albums.map(
        (entry: { album: { id: string } }) => entry.album.id,
      );
      expect(ids).toContain('album-1');
      expect(ids).not.toContain('album-4');
      expect(ids).not.toContain('album-5');

      // Direct RTDB reads stay closed to pending accounts.
      expect([401, 403]).toContain((await get('photos', pending.token)).status);
      expect([401, 403]).toContain((await get('photoAlbums', pending.token)).status);
    } finally {
      await pending.dispose();
    }

    // Anonymous direct reads stay closed too.
    expect([401, 403]).toContain((await get('photos')).status);
    expect([401, 403]).toContain((await get('photoAlbums')).status);

    const token = await signIn('user');
    expect((await get('photos', token)).status).toBe(200);
    expect((await get('photoAlbums', token)).status).toBe(200);
  });

});

test.describe('read-only boundary (theme+input standardization)', () => {
  test('member is blocked from admin expressions and the retired contacts routes', async ({ page }) => {
    await login(page, 'user');
    await page.goto('/admin/expressions');
    await expect(page).not.toHaveURL(/\/admin/);
    await expect(page.locator('app-admin')).toHaveCount(0);
    await expect(page.getByTestId('admin-nav')).toHaveCount(0);

    for (const route of ['/admin/contacts', '/admin/contacts/contact-1']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
      await expect(page.locator('app-admin')).toHaveCount(0);
      await expect(page.getByTestId('admin-nav')).toHaveCount(0);
    }
  });

  test('rules probe: the retired contacts node denies client writes', async () => {
    const token = await signIn('user');
    const res = await put('contacts/retired-probe', { name: 'tampered' }, token);
    expect(res.status).toBe(401);
    const record = await readDb<Record<string, any>>('contacts/retired-probe');
    expect(record).toBeNull();
  });

  test('/upload stays reachable without auth', async ({ page }) => {
    await page.goto('/upload');
    await expect(page).toHaveURL(/\/upload/);
    await expect(page.locator('app-public-upload')).toBeVisible();
  });
});
