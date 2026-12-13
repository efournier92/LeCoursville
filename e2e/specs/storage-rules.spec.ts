import { test, expect } from '../helpers/fixture';
import { pendingSignIn, signIn } from '../helpers/rules';

// storage.rules.prod locks userUploads down to the custom `admin` claim; even
// signed-in members cannot read or delete it, and no client may create there.
// Photos and videoScreenshots writes require the approved claim; pending
// members are read-only there.
const STORAGE_ORIGIN = 'http://127.0.0.1:9199';
const BUCKET = 'lecoursville-dev.appspot.com';
const OBJECTS = `${STORAGE_ORIGIN}/v0/b/${BUCKET}/o`;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function objectUrl(path: string): string {
  return `${OBJECTS}/${encodeURIComponent(path)}`;
}

function authHeader(token?: string): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function upload(path: string, token?: string): Promise<Response> {
  return fetch(`${OBJECTS}?uploadType=media&name=${encodeURIComponent(path)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png', ...authHeader(token) },
    body: PNG,
  });
}

async function getObject(path: string, token?: string): Promise<Response> {
  return fetch(objectUrl(path), { headers: authHeader(token) });
}

async function removeObject(path: string, token?: string): Promise<Response> {
  return fetch(objectUrl(path), { method: 'DELETE', headers: authHeader(token) });
}

test.describe('deployed storage rules', () => {
  test('anonymous get on a seeded photo succeeds', async () => {
    const res = await getObject('photos/album-1/photo1.png');
    expect(res.status).toBe(200);
  });

  test('anonymous write on photos is denied', async () => {
    const res = await upload(`photos/e2e-anon-${Date.now()}.png`);
    expect(res.status).toBe(403);
  });

  test('an approved member can create and delete photos', async () => {
    const token = await signIn('user');
    const path = `photos/e2e-member-${Date.now()}.png`;

    try {
      expect((await upload(path, token)).ok).toBe(true);
      expect((await getObject(path, token)).status).toBe(200);
      expect((await removeObject(path, token)).ok).toBe(true);
      expect((await getObject(path)).status).toBe(404);
    } finally {
      await removeObject(path, token).catch(() => undefined);
    }
  });

  test('a pending member can view but cannot create or delete photos', async () => {
    const { token, dispose } = await pendingSignIn();
    const path = `photos/e2e-pending-${Date.now()}.png`;

    try {
      expect((await getObject('photos/album-1/photo1.png', token)).status).toBe(200);
      expect((await fetch(`${OBJECTS}?prefix=${encodeURIComponent('photos/')}`, {
        headers: authHeader(token),
      })).status).toBe(200);
      expect((await upload(path, token)).status).toBe(403);
      expect((await removeObject('photos/album-1/photo1.png', token)).status).toBe(403);
    } finally {
      await dispose();
    }
  });

  test('a pending member cannot create or delete videoScreenshots', async () => {
    const { token, dispose } = await pendingSignIn();
    const path = `videoScreenshots/e2e-pending-${Date.now()}.png`;

    try {
      expect((await upload(path, token)).status).toBe(403);
      expect((await removeObject(path, token)).status).toBe(403);
    } finally {
      await dispose();
    }
  });

  async function listObjects(prefix: string, token?: string): Promise<Response> {
    return fetch(`${OBJECTS}?prefix=${encodeURIComponent(prefix)}`, {
      headers: authHeader(token),
    });
  }

  test('anonymous create on userUploads is denied', async () => {
    const path = `userUploads/e2e-anon-${Date.now()}/file.png`;
    expect((await upload(path)).status).toBe(403);
  });

  test('a pending member cannot create, get, list, or delete userUploads', async () => {
    const { token, dispose } = await pendingSignIn();
    const path = `userUploads/e2e-pending-${Date.now()}/file.png`;

    try {
      expect((await upload(path, token)).status).toBe(403);
      expect((await getObject('userUploads/e2e/recent.png', token)).status).toBe(403);
      expect((await listObjects('userUploads/', token)).status).toBe(403);
      expect((await removeObject('userUploads/e2e/missing.png', token)).status).toBe(403);
    } finally {
      await dispose();
    }
  });

  test('a signed-in non-admin member cannot get, list, or delete userUploads', async () => {
    const token = await signIn('user');

    expect((await getObject('userUploads/e2e/recent.png', token)).status).toBe(403);
    expect((await listObjects('userUploads/', token)).status).toBe(403);
    expect((await removeObject('userUploads/e2e/missing.png', token)).status).toBe(403);
  });

  test('an admin can get and delete userUploads', async () => {
    const token = await signIn('admin');
    const target = 'userUploads/e2e/delete-target.png';

    expect((await getObject('userUploads/e2e/recent.png', token)).status).toBe(200);
    expect((await removeObject(target, token)).ok).toBe(true);
    expect((await getObject(target, token)).status).toBe(404);
  });

  test('anonymous list on photos is denied', async () => {
    const res = await fetch(`${OBJECTS}?prefix=${encodeURIComponent('photos/')}`);
    expect(res.status).toBe(403);
  });

  test('a path outside the matched roots is denied', async () => {
    const token = await signIn('user');
    const path = `private/e2e-${Date.now()}.png`;

    expect((await upload(path)).status).toBe(403);
    expect((await upload(path, token)).status).toBe(403);
    expect((await getObject(path)).status).toBe(403);
  });
});
